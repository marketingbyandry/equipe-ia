import { EMPLOYES, employePourAgent } from '../src/equipe'
import { JOURS_14, MIN_30, chercherCollision, composerBloc, debutDe, demandeSeule, depotPrincipal, deposer, etapesSelection, idPresence, lireSession, marquerVus, nettoyer, presenceDe, refusCollision, retirer, sansSujet, vide } from '../src/carrefours'
import type { FichierSession, Moi, Trace } from '../src/carrefours'
import { employe, force, proc } from './actions'
import type { Dollar } from './actions'

// Carrefours, lot 1 : le disque, l'horloge et les événements autour de src/carrefours.ts.
// Les fonctions exportées ne lèvent jamais : une panne des carrefours ne doit bloquer ni un message ni un outil.

const BUDGET_MS = 300
// Sessions calculées entre deux lectures de l'heure (0,1 à 0,4 ms chacune).
const PAS = 10
// Avant une écriture, manquer une collision coûte plus cher qu'un peu d'attente.
const BUDGET_COLLISION_MS = 1000
// Deux essais plus rapprochés viennent de la même réponse du modèle : il n'a pas encore lu le refus.
const MEME_REPONSE_MS = 1000
const JOUR = 24 * 3600 * 1000

// Alertes données, par auteur, chemin et session signalée. `attend` : refusé, le prochain essai passera (pendant 30 minutes) ; `vuA` : ce qui a été modifié avant est connu de l'auteur.
const alertes = new Map<string, { attend: boolean; vuA: number }>()
// Fichiers des autres sessions déjà lus, valables tant que leur date et leur taille ne bougent pas.
const lus = new Map<string, { mtimeMs: number; size: number; f: FichierSession }>()
// Dossier -> copie de travail et dépôt principal (seulement les dossiers où l'on en a trouvé un).
const depots = new Map<string, { copie: string; depot: string }>()

function noter($: Dollar, ou: string, err: unknown): void {
  try {
    $.ui.log(`equipe-ia: carrefours ${ou} ${String(err)}`, { to: 'debug' })
  } catch {
    // moteur déjà arrêté : rien à faire
  }
}

// EQUIPE_CARREFOURS (« 1 » ou « 0 ») force le réglage pour ce processus ; sinon l'interrupteur de /equipe, oui par défaut.
export async function carrefoursActifs($: Dollar): Promise<boolean> {
  return force(await $.env.get('EQUIPE_CARREFOURS')) ?? (await $.store.get('carrefours')) !== false
}

export async function basculerCarrefours($: Dollar): Promise<void> {
  await $.store.set('carrefours', !(await carrefoursActifs($)))
}

// Dossier des traces ; EQUIPE_CARREFOURS_DIR le remplace pour ce processus (bancs d'essai).
async function dossier($: Dollar): Promise<string> {
  const impose = await $.env.get('EQUIPE_CARREFOURS_DIR')
  if (impose) return impose.replace(/\/+$/, '')
  const home = await $.env.get('HOME')
  if (!home) throw new Error('HOME absent')
  return `${home}/.claude/equipe-ia/carrefours`
}

// Attend `tache` au plus `ms` ; null si elle n'a pas fini (elle continue alors sans être attendue, et le dépassement est noté).
async function borner<T>($: Dollar, ou: string, ms: number, tache: Promise<T>): Promise<T | null> {
  let minuteur: { cancel: () => void } | undefined
  const limite = new Promise<null>((ok) => {
    minuteur = $.clock.after(ms, () => {
      noter($, ou, `limite de ${ms} ms dépassée`)
      ok(null)
    })
  })
  try {
    return await Promise.race([tache, limite])
  } finally {
    minuteur?.cancel()
    tache.catch(() => undefined)
  }
}

async function lireFichier($: Dollar, chemin: string): Promise<FichierSession | null> {
  // Un lecteur peut tomber sur un fichier à moitié écrit ou occupé : second essai.
  const premier = await $.fs.read(chemin).then(lireSession, () => null)
  return premier ?? lireSession(await $.fs.read(chemin))
}

// Sessions des autres, modifiées depuis `depuis` ; un fichier illisible est ignoré.
async function lireAutres($: Dollar, sid: string, depuis: number): Promise<FichierSession[]> {
  const d = await dossier($)
  const entrees = (await $.fs.list(d).catch(() => [])).filter((e) => e.kind === 'file' && e.name.endsWith('.json') && e.name !== `${sid}.json` && e.mtimeMs >= depuis)
  const fichiers = await Promise.all(
    entrees.map(async (e) => {
      const connu = lus.get(e.name)
      if (connu !== undefined && connu.mtimeMs === e.mtimeMs && connu.size === e.size) return connu.f
      const f = await lireFichier($, `${d}/${e.name}`).catch(() => null)
      if (f !== null) lus.set(e.name, { mtimeMs: e.mtimeMs, size: e.size, f })
      return f
    }),
  )
  return fichiers.filter((f): f is FichierSession => f !== null)
}

// Vide seulement si le fichier n'existe pas. Illisible, il lève : repartir de vide effacerait les traces et `vus` à l'écriture suivante.
async function lireMien($: Dollar, sid: string): Promise<FichierSession> {
  const chemin = `${await dossier($)}/${sid}.json`
  if (!(await $.fs.exists(chemin))) return vide(sid)
  const f = await lireFichier($, chemin)
  if (f === null) throw new Error(`fichier de traces illisible, laissé tel quel : ${chemin}`)
  return f
}

// Une écriture à la fois : deux outils ou deux sous-agents du même processus ne se perdent pas une trace.
let chaine: Promise<unknown> = Promise.resolve()
function modifierMien($: Dollar, sid: string, changer: (f: FichierSession) => FichierSession): Promise<void> {
  const tache = async () => {
    const avant = await lireMien($, sid)
    const apres = changer(avant)
    if (apres !== avant) await $.fs.write(`${await dossier($)}/${sid}.json`, JSON.stringify(apres))
  }
  const suite = chaine.then(tache, tache)
  chaine = suite.catch(() => undefined)
  return suite
}

// Sujet masqué par le moteur d'abord ($.session.redact), par le filtre local ensuite ; par le filtre local seul si le moteur refuse.
async function masquer($: Dollar, texte: string): Promise<string> {
  const debut = debutDe(texte)
  const vu = await $.session.redact(debut).catch((err) => {
    noter($, 'masquage du moteur', err)
    return debut
  })
  return nettoyer(vu)
}

// Texte nettoyé avant d'aller sur le disque, pas seulement à l'affichage.
const propre = (t: Trace): Trace => ({ ...t, employe: nettoyer(t.employe, 40), projet: nettoyer(t.projet, 40), ...(t.sujet === undefined ? {} : { sujet: nettoyer(t.sujet) }), ...(t.lien === undefined ? {} : { lien: nettoyer(t.lien, 200) }) })

const nomTitulaire = (cle: string | null): string => employe(cle)?.nom ?? 'Session sans titulaire'

// « equipe-ia:plume-lecture-seule » → Plume ; « dev-builder » → Builder ; sinon le type lui-même.
function nomSousAgent(type: string): string {
  const propreAuMod = /^equipe-ia:(.+)$/.exec(type)?.[1]
  const cle = propreAuMod === undefined ? employePourAgent(type) : (EMPLOYES.find((e) => propreAuMod === e.cle || propreAuMod.startsWith(e.cle + '-'))?.cle ?? null)
  return employe(cle)?.nom ?? `Sous-agent ${type}`
}

const base = (chemin: string) => chemin.split('/').filter(Boolean).at(-1) ?? chemin
const parent = (chemin: string) => chemin.slice(0, Math.max(0, chemin.lastIndexOf('/')))

// Chemin absolu, liens suivis (/tmp et /private/tmp sont le même fichier) ; pour un fichier à créer, c'est son dossier qu'on suit.
async function cheminReel($: Dollar, chemin: string): Promise<string> {
  const absolu = chemin.startsWith('/') ? chemin : `${await $.session.cwd()}/${chemin}`
  const reel = (await $.fs.stat(absolu, { resolve: true }).catch(() => null))?.realPath
  if (reel !== undefined) return reel
  const dir = (await $.fs.stat(parent(absolu) || '/', { resolve: true }).catch(() => null))?.realPath
  return dir === undefined ? absolu : `${dir.replace(/\/$/, '')}/${base(absolu)}`
}

// Copie de travail qui contient ce fichier, et dépôt principal dont elle est un worktree (elle-même sinon).
async function depotDe($: Dollar, chemin: string): Promise<{ copie: string; depot: string } | null> {
  for (let d = parent(chemin); d !== ''; d = parent(d)) {
    const connu = depots.get(d)
    if (connu !== undefined) return connu
    const git = await $.fs.stat(`${d}/.git`).catch(() => null)
    if (git === null) continue
    const principal = git.kind === 'file' ? depotPrincipal(await $.fs.read(`${d}/.git`).catch(() => '')) : null
    const trouve = { copie: d, depot: principal ?? d }
    depots.set(d, trouve)
    return trouve
  }
  return null
}

// Noms de carrefour connus (un par ligne), dans un fichier local facultatif : rien de personnel n'est livré avec le mod.
async function nomsConnus($: Dollar): Promise<string[]> {
  const texte = await $.fs.read(`${await dossier($)}/noms.txt`).catch(() => '')
  return texte.split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))
}

// Bloc calculé par étapes, abandonné à l'échéance `fin` : le minuteur de `borner` ne peut pas interrompre un calcul synchrone.
async function composerAvant($: Dollar, ou: string, fin: number, etapes: ReturnType<typeof etapesSelection>): Promise<ReturnType<typeof composerBloc>> {
  for (let i = 0; ; i++) {
    const e = etapes.next()
    if (e.done) return composerBloc(e.value)
    if (i % PAS === 0 && (await $.clock.now()) >= fin) {
      noter($, ou, `calcul arrêté à ${BUDGET_MS} ms, après ${i + 1} étapes`)
      return null
    }
  }
}

async function moiPour($: Dollar, sid: string, mien: FichierSession, texte: string, now: number, principal: boolean): Promise<Moi> {
  const touches = mien.traces.filter((t) => t.type === 'fichier' && t.chemin !== undefined && now - t.t < JOUR)
  const depotsMiens = [proc.depot, ...touches.map((t) => t.depot)].filter((d): d is string => typeof d === 'string')
  // Un sous-agent part d'un contexte neuf : les fichiers déjà touchés par la session ne sont pas les siens.
  const fichiers = principal ? touches.map((t) => ({ chemin: t.chemin!, depot: t.depot, rel: t.rel ?? t.chemin! })) : []
  return { session: sid, depots: [...new Set(depotsMiens)], fichiers, texte, noms: await nomsConnus($) }
}

// Message d'Antoine : dépose la présence et rend le bloc à joindre (null : rien de pertinent, trop lent, éteint ou en panne).
export async function carrefourMessage($: Dollar, texte: string, titulaire: string | null): Promise<string | null> {
  try {
    if (!(await carrefoursActifs($))) return null
    const debut = await $.clock.now()
    const sid = await $.session.id()
    const propreSujet = masquer($, texte)
    const presence = (sujetNeuf: string) => (f: FichierSession): FichierSession => {
      const avant = presenceDe(f)?.sujet
      const sujet = sansSujet(texte) && avant !== undefined ? avant : sujetNeuf
      return deposer(f, propre({ id: idPresence(), type: 'presence', t: debut, employe: nomTitulaire(titulaire), projet: proc.projet, depot: proc.depot ?? undefined, sujet }), debut)
    }
    const preparer = async () => {
      const [mien, autres] = await Promise.all([lireMien($, sid), lireAutres($, sid, debut - JOURS_14)])
      // « continue » : le sujet en cours compte autant que ces mots.
      const complet = sansSujet(texte) ? `${texte}\n${presenceDe(mien)?.sujet ?? ''}` : texte
      return composerAvant($, 'bloc', debut + BUDGET_MS, etapesSelection(autres, await moiPour($, sid, mien, complet, debut, true), debut, mien.vus))
    }
    const bloc = await borner($, 'bloc', BUDGET_MS, preparer()).catch((err) => {
      noter($, 'bloc', err)
      return null
    })
    // Les lignes ne comptent comme vues que si le bloc part vraiment.
    const deposerPresence = async () => {
      const poser = presence(await propreSujet)
      await modifierMien($, sid, (f) => (bloc === null ? poser(f) : marquerVus(poser(f), bloc.cles)))
    }
    const reste = debut + BUDGET_MS - (await $.clock.now())
    const depot = deposerPresence()
    const fini = (reste > 0 ? borner($, 'présence', reste, depot) : depot).catch((err) => noter($, 'présence', err))
    if (reste > 0) await fini
    else noter($, 'présence écrite sans attendre :', `budget de ${BUDGET_MS} ms épuisé`)
    // Mesures du banc : attente ajoutée et taille du bloc.
    noter($, 'mesure', `attente=${(await $.clock.now()) - debut}ms bloc=${bloc?.texte.length ?? 0}c lignes=${bloc?.cles.length ?? 0}`)
    return bloc?.texte ?? null
  } catch (err) {
    noter($, 'message', err)
    return null
  }
}

// Sous-agent sur le point de partir : le bloc à ajouter à sa consigne. Son contexte est neuf, les lignes déjà vues par la session lui sont donc montrées ; un fork hérite de la conversation, pas lui.
export async function carrefourSousAgent($: Dollar, e: { prompt: string; description: string; fork: boolean }): Promise<string | null> {
  try {
    if (!(await carrefoursActifs($))) return null
    const now = await $.clock.now()
    const sid = await $.session.id()
    const preparer = async () => {
      // Sa propre session illisible n'ôte que des dépôts à comparer : le bloc part quand même.
      const [mien, autres] = await Promise.all([lireMien($, sid).catch(() => vide(sid)), lireAutres($, sid, now - JOURS_14)])
      return composerAvant($, 'sous-agent', now + BUDGET_MS, etapesSelection(autres, await moiPour($, sid, mien, `${e.description}\n${e.prompt}`, now, false), now, e.fork ? mien.vus : []))
    }
    return (await borner($, 'sous-agent', BUDGET_MS, preparer()))?.texte ?? null
  } catch (err) {
    noter($, 'sous-agent', err)
    return null
  }
}

export async function presenceSousAgent($: Dollar, agent: string, e: { description: string; prompt: string; subagentType: string }): Promise<void> {
  await ecrire($, 'présence du sous-agent', async (sid, now) => {
    const sujet = await masquer($, e.description.trim() === '' ? e.prompt : e.subagentType.startsWith('equipe-ia:') ? demandeSeule(e.description) : e.description)
    await modifierMien($, sid, (f) => deposer(f, propre({ id: idPresence(agent), type: 'presence', t: now, agent, employe: nomSousAgent(e.subagentType), projet: proc.projet, depot: proc.depot ?? undefined, sujet }), now))
  })
}

// Sous-agent fini : il n'est plus « en cours » ; ses fichiers touchés restent.
export async function finSousAgent($: Dollar, agent: string): Promise<void> {
  await ecrire($, 'fin du sous-agent', (sid) => modifierMien($, sid, (f) => (presenceDe(f, agent) === undefined ? f : retirer(f, idPresence(agent)))))
}

// Avant Edit ou Write : texte du refus au premier essai, null ensuite (ou sans collision, ou en cas de panne).
export async function alerteCollision($: Dollar, chemin: string, agent: string | undefined): Promise<string | null> {
  try {
    if (!(await carrefoursActifs($))) return null
    const now = await $.clock.now()
    const sid = await $.session.id()
    const chercher = async () => {
      const reel = await cheminReel($, chemin)
      const collision = chercherCollision(await lireAutres($, sid, now - MIN_30), sid, reel, now)
      return collision === null ? null : { reel, collision }
    }
    const trouve = await borner($, 'collision', BUDGET_COLLISION_MS, chercher())
    if (trouve === null) return null
    const cle = `${sid}|${agent ?? ''}|${trouve.reel}|${trouve.collision.session}`
    const a = alertes.get(cle)
    if (a?.attend === true && now - a.vuA >= MEME_REPONSE_MS && now - a.vuA < MIN_30) {
      alertes.set(cle, { attend: false, vuA: now })
      return null
    }
    if (a?.attend === false && trouve.collision.t <= a.vuA) return null
    alertes.set(cle, { attend: true, vuA: now })
    return refusCollision(trouve.collision, now)
  } catch (err) {
    noter($, 'collision', err)
    return null
  }
}

// Edit ou Write réussi.
export async function traceFichier($: Dollar, chemin: string, agent: string | undefined, titulaire: string | null): Promise<void> {
  await ecrire($, 'fichier', async (sid, now) => {
    const reel = await cheminReel($, chemin)
    const d = await depotDe($, reel)
    const projet = d === null || d.depot === proc.depot ? proc.projet : base(d.depot)
    await modifierMien($, sid, (f) => {
      const auteur = presenceDe(f, agent)
      const nom = agent === undefined ? nomTitulaire(titulaire) : (auteur?.employe ?? 'Sous-agent')
      return deposer(f, propre({ id: `fichier:${agent ?? ''}:${reel}`, type: 'fichier', t: now, agent, employe: nom, projet, depot: d?.depot, chemin: reel, rel: d === null ? reel : reel.slice(d.copie.length + 1), sujet: auteur?.sujet }), now)
    })
  })
}

// Fichiers que cette session a touchés depuis `depuis` (chemin relatif au dépôt quand il y en a un) : les traces de traceFichier relues, pas un second relevé.
// shortcut: ne voit que les Edit et Write (une écriture par Bash n'y est pas), et rien si les carrefours sont éteints ; à revoir si un employé écrit surtout par Bash.
export async function fichiersTouches($: Dollar, depuis: number): Promise<string[]> {
  try {
    if (!(await carrefoursActifs($))) return []
    const f = await lireMien($, await $.session.id())
    return f.traces.filter((t) => t.type === 'fichier' && t.t >= depuis).map((t) => t.rel ?? t.chemin ?? '').filter((c) => c !== '')
  } catch (err) {
    noter($, 'fichiers touchés', err)
    return []
  }
}

// Rendu : fin de tour, PR créée ou réponse d'un employé appelé. Sans lien, `cle` dit lequel il remplace ; un même lien ne fait qu'une trace.
export async function traceRendu($: Dollar, r: { cle: string; employe: string | null; sujet: string | null; lien: string | null; agent?: string }): Promise<void> {
  await ecrire($, 'rendu', async (sid, now) => {
    const annonce = r.sujet === null ? null : await masquer($, r.sujet)
    await modifierMien($, sid, (f) => {
      const auteur = presenceDe(f, r.agent)
      const sujet = annonce ?? auteur?.sujet
      if (sujet === undefined) return f
      const nom = r.agent === undefined ? nomTitulaire(r.employe) : (auteur?.employe ?? 'Sous-agent')
      return deposer(f, propre({ id: `rendu:${r.lien ?? r.cle}`, type: 'rendu', t: now, employe: nom, projet: proc.projet, depot: proc.depot ?? undefined, sujet, ...(r.lien === null ? {} : { lien: r.lien }) }), now)
    })
  })
}

export async function fermerSession($: Dollar, sid: string): Promise<void> {
  await ecrire($, 'fin de session', () => modifierMien($, sid, (f) => (f.traces.length === 0 ? f : { ...f, clos: true })))
}

// Au démarrage : les fichiers de traces de plus de 14 jours partent.
export async function purgerTraces($: Dollar): Promise<void> {
  await ecrire($, 'purge', async (sid, now) => {
    const d = await dossier($)
    const vieux = (await $.fs.list(d).catch(() => [])).filter((e) => e.kind === 'file' && e.name.endsWith('.json') && e.name !== `${sid}.json` && now - e.mtimeMs > JOURS_14)
    await Promise.all(vieux.map((e) => $.fs.remove(`${d}/${e.name}`).catch(() => undefined)))
  })
}

// Dépôt d'une trace : rien si les carrefours sont éteints, jamais d'erreur, jamais plus d'une seconde d'attente.
async function ecrire($: Dollar, ou: string, tache: (sid: string, now: number) => Promise<void>): Promise<void> {
  try {
    if (!(await carrefoursActifs($))) return
    await borner($, ou, BUDGET_COLLISION_MS, tache(await $.session.id(), await $.clock.now()))
  } catch (err) {
    noter($, ou, err)
  }
}
