import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import type { Boite, Combo, Demande } from '../types'
import { REFUS_ENFANT_APPELE, REFUS_NON_IDENTIFIE } from '../src/commande'
import type { Fin } from '../src/commande'
import { COMBINAISONS, EMPLOYES } from '../src/equipe'
import { VIDE } from '../src/etat'
import { ligneSession } from '../src/journal'
import type { Liberte } from '../src/fiche'
import { boite, empruntsValides, memeBoite, unir } from '../src/filtrage'
import { estEnvoi, plusStricte } from '../src/liberte'
import { construireSection } from '../src/reveil'
import { lireAnnuaire, lireFiche } from '../src/vault'
import { borner, ecrireLigne, rejouerFile } from '../src/vault'
import type { EnAttente, Fs } from '../src/vault'

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const combo = atom({ plugin: 'equipe-ia', key: 'combo' } as const, null as Combo | null, { shape: 'combo-1' })
// Accord ciblé : un refus de publication, d'envoi ou de dépense (ou d'achat, déploiement, partage, commande fourre-tout hors boîte) est noté (employé, outil) ; « ok envoie » en tête de message convertit un refus d'envoi en accord, « ok publie » les autres, valable pour ce couple et pour le tour.
const refusPublication = atom({ plugin: 'equipe-ia', key: 'refusPublication' } as const, [] as Demande[], { shape: 'refus-publication-1' })
const accordsPublication = atom({ plugin: 'equipe-ia', key: 'accordsPublication' } as const, [] as Demande[], { shape: 'accords-publication-1' })
const suggestion = atom({ plugin: 'equipe-ia', key: 'suggestion' } as const, null)
const passage = atom({ plugin: 'equipe-ia', key: 'passage' } as const, false)
const depuisReveil = atom({ plugin: 'equipe-ia', key: 'depuisReveil' } as const, VIDE, { shape: 'depuis-reveil-1' })
// Ce que chaque employé avait en cours quand on lui a pris la main, par clé : relu dans sa section à son retour, écrasé à son départ suivant.
const memos = atom({ plugin: 'equipe-ia', key: 'memos' } as const, {} as Record<string, string>, { shape: 'memos-1' })
const contextePending = atom({ plugin: 'equipe-ia', key: 'contextePending' } as const, false)
const sectionFigee = atom({ plugin: 'equipe-ia', key: 'section' } as const, null)
const libertePosee = atom({ plugin: 'equipe-ia', key: 'liberte' } as const, null)
// Liste de la session principale : socle ∪ boîte du titulaire, figée tant qu'une compaction ne la recalcule pas (null : pas de filtre).
const filtre = atom({ plugin: 'equipe-ia', key: 'filtre' } as const, null as Boite | null, { shape: 'filtre-1' })
const filtreStrict = atom({ plugin: 'equipe-ia', key: 'filtreStrict' } as const, false)
const rev = atom({ plugin: 'equipe-ia', key: 'rev' } as const, 0)

export type Dollar = EngineInterface

export const PANNEAU = 'equipe'
const JOURS_30 = 30 * 24 * 3600 * 1000

// État du processus (une session par processus) : où est le vault, quel projet, a-t-on déjà prévenu.
export const proc = {
  vault: '',
  projet: '',
  // Racine du dépôt principal de la session (null : hors dépôt), commune à ses worktrees.
  depot: null as string | null,
  aPrevenu: false,
  // Commande interne : description unique d'un appel en cours -> employé appelé et liberté de l'appelant au lancement (plancher de la sienne).
  appeles: new Map<string, { cle: string; plancher: Liberte }>(),
  // Id de sous-agent -> liberté de l'appelant.
  planchers: new Map<string, Liberte>(),
  // Id de sous-agent -> clé : un sous-agent appelé le reste tant qu'il vit (même après un délai dépassé).
  agents: new Map<string, string>(),
  // Sous-agents dont le rendu n'est plus attendu : tout leur est refusé.
  expires: new Set<string>(),
  numero: 0,
  // EQUIPE_RELEVE_AGENTS=1 : la liste des agents va dans le journal debug à chaque appel d'outil et fin de tour (essai réel de la garde de liberté).
  releve: false,
  // Option `vault` du mod, posée par register (relue par l'initialisation, y compris après un rechargement).
  vaultOption: '~/Documents/Obsidian Vault',
  // Fins attendues par demander_a (par id de sous-agent ; null : attente purgée), et fins arrivées avant l'attente.
  attentes: new Map<string, (fin: Fin | null) => void>(),
  arrivees: new Map<string, Fin>(),
}

export function attendreRendu(agentId: string): Promise<Fin | null> {
  const deja = proc.arrivees.get(agentId)
  if (deja !== undefined) return Promise.resolve(deja)
  return new Promise((ok) => proc.attentes.set(agentId, ok))
}

export async function noterRefus($: Dollar, cle: string, outil: string): Promise<void> {
  await update($, refusPublication, (l) => (l.some((x) => x.cle === cle && x.outil === outil) ? l : [...l.slice(-19), { cle, outil }]))
}

// Message d'Antoine : un accord convertit les refus en attente, tout autre message les périme (les accords déjà donnés, eux, tombent en fin de tour).
// `envoi` : l'accord est un « ok envoie » (ou le bouton d'envoi) : il ne convertit que les refus d'envoi, « ok publie » que les autres.
export async function majAccords($: Dollar, accord: boolean, envoi = false): Promise<void> {
  const attente = await read($, refusPublication)
  await update($, refusPublication, () => [])
  if (accord) await update($, accordsPublication, () => attente.filter((d) => estEnvoi(d.outil) === envoi))
}

// Consomme l'accord de (cle, outil) dans le callback d'update : deux appels parallèles, un seul passe.
export async function consommerAccord($: Dollar, cle: string, outil: string): Promise<boolean> {
  let trouve = false
  await update($, accordsPublication, (l) => {
    const i = l.findIndex((x) => x.cle === cle && x.outil === outil)
    trouve = i >= 0
    return trouve ? l.filter((_, j) => j !== i) : l
  })
  return trouve
}

export async function perimerAccords($: Dollar): Promise<void> {
  await update($, accordsPublication, () => [])
}

export async function viderAccords($: Dollar): Promise<void> {
  await perimerAccords($)
  await update($, refusPublication, () => [])
}

// Fin ou interruption du tour principal : plus rien n'est attendu.
export function purgerAttentes(): void {
  for (const attente of [...proc.attentes.values()]) attente(null)
  proc.arrivees.clear()
}

// Ce que la garde de liberté sait de `agentId`, en une seule lecture de la liste des agents : la clé de l'employé appelé qu'il est (null : pas un des nôtres), ou le refus qui le vise.
// Le moteur ne donne l'id qu'à la fin, la liste des agents le relie à la description unique de l'appel. Lève si la liste est illisible : l'appelant refuse alors, il ne laisse pas passer.
export async function identifierSousAgent($: Dollar, agentId: string | undefined): Promise<{ cle: string | null; refus?: string }> {
  if (agentId === undefined) return { cle: null }
  const connu = proc.agents.get(agentId)
  if (connu !== undefined) return { cle: connu }
  if (proc.appeles.size === 0 && proc.agents.size === 0) return { cle: null }
  const info = (await $.agent.list()).find((a) => a.id === agentId)
  // Un seul niveau : l'enfant d'un appelé (skill en fork) n'agit pas, que l'appel soit en cours, fini ou expiré (un appelé expiré reste dans proc.agents).
  // Contrôlé avant la description : un fork qui reprend celle de son parent serait sinon pris pour l'appelé.
  if (info?.parentId !== undefined && proc.agents.has(info.parentId)) return { cle: null, refus: REFUS_ENFANT_APPELE }
  const appel = info && proc.appeles.get(info.description)
  if (appel !== undefined) {
    proc.agents.set(agentId, appel.cle)
    proc.planchers.set(agentId, appel.plancher)
    return { cle: appel.cle }
  }
  // Pendant un appel, un sous-agent qui n'est pas lancé par l'outil Agent (`spawnedBy` absent : le modèle ou Antoine ; demander_a passe par $.agent.spawn)
  // peut être un appelé pas encore identifié : refusé, il n'hérite pas de la liberté de l'appelant.
  if (proc.appeles.size > 0 && (info === undefined || info.spawnedBy !== undefined)) return { cle: null, refus: REFUS_NON_IDENTIFIE }
  return { cle: null }
}

export async function releverAgents($: Dollar, ou: string): Promise<void> {
  if (!proc.releve) return
  const liste = (await $.agent.list()).map((a) => ({ id: a.id, type: a.type, spawnedBy: a.spawnedBy, parentId: a.parentId }))
  $.ui.log(`equipe-ia: relevé ${ou} ${JSON.stringify(liste)}`, { to: 'debug' })
}

export const aujourdhui = () => new Intl.DateTimeFormat('sv-SE').format(new Date())
export const tronquer = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n - 1) + '…')
export const employe = (cle: string | null) => EMPLOYES.find((e) => e.cle === cle)

export function fsDe($: Dollar): Fs {
  return {
  read: async (p) => {
    try {
      const r = await $.fs.read(p)
      return typeof r === 'string' ? r : null
    } catch {
      return null
    }
  },
  write: async (p, s) => {
    try {
      await $.fs.write(p, s)
      return true
    } catch {
      return false
    }
  },
  version: async (p) => {
      try {
        return (await $.fs.stat(p)).version ?? null
      } catch {
        return 0
      }
    },
    writeIf: async (p, s, version) => {
      try {
        if (version === null) await $.fs.write(p, s)
        else if (!(await $.fs.write(p, s, { ifVersion: version })).isSet) return false
        return true
      } catch {
        return false
      }
    },
    list: async (d) => {
    try {
      return (await $.fs.list(d)).map((e) => e.name)
    } catch {
      return []
    }
  },
  }
}

// Une écriture à la fois : deux lignes du même tour ne doivent pas se relire en parallèle.
let chaine: Promise<unknown> = Promise.resolve()
const enSerie = <T>(tache: () => Promise<T>): Promise<T> => {
  const suite = chaine.then(tache, tache)
  chaine = suite.catch(() => undefined)
  return suite
}

type EnAttentes = EnAttente[]
type Titulaires = Record<string, { cle: string; t: number }>

// Lecture-modification-écriture conditionnelle d'une clé du store (une autre session peut passer entre les deux) ; rend l'ancienne valeur.
async function modifierCle<T>($: Dollar, cle: string, defaut: T, changer: (v: T) => T): Promise<T> {
  for (let essai = 0; essai < 5; essai++) {
    const lu = await $.store.get(cle, { isVersioned: true })
    const avant = (lu.value as T | undefined) ?? defaut
    if ((await $.store.set(cle, changer(avant), { ifVersion: lu.version })).isSet) return avant
  }
  throw new Error(`${cle} : conflits répétés`)
}

function modifierFile($: Dollar, changer: (file: EnAttentes) => EnAttentes): Promise<EnAttentes> {
  return modifierCle($, 'file', [], changer)
}

// Écrit la ligne ; sinon la garde dans le store pour la prochaine session, et prévient une fois.
export function ecrireOuFile($: Dollar, cle: string, ligne: string): Promise<void> {
  return enSerie(async () => {
    const date = aujourdhui()
    if (await ecrireLigne(fsDe($), proc.vault, cle, ligne, date)) return
    await modifierFile($, (f) => borner([...f, { cle, ligne, date }]))
    if (!proc.aPrevenu) {
      proc.aPrevenu = true
      $.ui.toast('Journal Équipe : écriture impossible, nouvel essai à la prochaine session')
    }
  })
}

// On prend la file (on la vide) avant de la rejouer : deux sessions qui démarrent ensemble ne rejouent pas deux fois.
export function rejouer($: Dollar): Promise<void> {
  return enSerie(async () => {
    const prises = await modifierFile($, () => [])
    if (prises.length === 0) return
    const reste = await rejouerFile(fsDe($), proc.vault, prises)
    if (reste.length > 0) await modifierFile($, (f) => borner([...f, ...reste]))
  })
}

// Ligne de session de `cle` s'il s'est passé quelque chose depuis le réveil (au moins un message).
export async function journaliserSession($: Dollar, cle: string, passationVers?: string): Promise<void> {
  const d = await read($, depuisReveil)
  if (d.premierMessage === null) return
  const ligne = ligneSession({ date: aujourdhui(), projet: proc.projet, fait: d.fait ?? tronquer(d.premierMessage, 100), livrables: d.prs, passationVers })
  await ecrireOuFile($, cle, ligne)
}

// Fige la section de réveil et la liberté du titulaire (note relue ici seulement) : le prompt système reste stable entre deux requêtes.
export async function figerSection($: Dollar): Promise<void> {
  const cle = await read($, titulaire)
  const emp = employe(cle)
  if (cle === null || !emp) {
    await update($, sectionFigee, () => null)
    await update($, libertePosee, () => null)
    return
  }
  const f = await lireFiche(fsDe($), proc.vault, cle)
  const effective = plusStricte(emp.liberte, f.liberte)
  const texte = construireSection({ ...f, liberte: effective }, (await read($, combo)) ?? undefined, await lireAnnuaire(fsDe($), proc.vault), (await read($, memos))[cle] ?? null)
  await update($, sectionFigee, () => texte)
  await update($, libertePosee, () => effective)
}

export async function majStatut($: Dollar): Promise<void> {
  const cle = await read($, titulaire)
  const c = await read($, combo)
  const nomCombo = c ? COMBINAISONS.find((x) => x.id === c.id)?.nom : undefined
  const nom = cle !== null ? employe(cle)?.nom : c ? 'À toi' : undefined
  $.ui.status(nom === undefined ? undefined : `◆ ${nom}${nomCombo ? ` · ${nomCombo}` : ''}${(await autoActif($)) ? ((await lireAutoSession($)).suspendu ? ' · auto (pause)' : ' · auto') : ''}`)
}

// Mode Auto : réglage de la personne, gardé dans le store pour toutes les sessions (défaut : non).
// Variable EQUIPE_AUTO (« 1 » ou « 0 ») : force le réglage pour ce processus (bancs d'essai), sans toucher au store ; EQUIPE_FILTRAGE : voir modeFiltrage.
export const force = (v: string | undefined | null): boolean | null => (v === '1' ? true : v === '0' ? false : null)

export async function autoActif($: Dollar): Promise<boolean> {
  return force(await $.env.get('EQUIPE_AUTO')) ?? (await $.store.get('auto')) === true
}

type AutoSession = { suspendu: boolean; compteur: number; precedent: string | null; retourInterdit: string | null; t: number }

// État Auto par session, dans le store comme `titulaires` : il survit à un /resume. Compteur à 3 au départ : la première bascule n'attend pas.
export async function lireAutoSession($: Dollar): Promise<AutoSession> {
  const tout = ((await $.store.get('autoSession')) as Record<string, AutoSession> | undefined) ?? {}
  return tout[await $.session.id()] ?? autoDefaut()
}

function autoDefaut(): AutoSession {
  return { suspendu: false, compteur: 3, precedent: null, retourInterdit: null, t: Date.now() }
}

export async function ecrireAutoSession($: Dollar, patch: Partial<AutoSession>): Promise<void> {
  const sid = await $.session.id()
  await modifierCle<Record<string, AutoSession>>($, 'autoSession', {}, (tout) => {
    const valides = Object.fromEntries(Object.entries(tout).filter(([, v]) => Date.now() - v.t < JOURS_30))
    valides[sid] = { ...(tout[sid] ?? autoDefaut()), ...patch, t: Date.now() }
    return valides
  })
}

// Un choix manuel qui remplace un titulaire déjà présent suspend l'Auto ; le premier choix de la session en est le point de départ.
export async function suspendreSiRemplace($: Dollar): Promise<void> {
  if ((await read($, titulaire)) !== null) {
    await ecrireAutoSession($, { suspendu: true })
  }
}

// Filtrage, réglage de la personne gardé dans le store. priorité (défaut) : la boîte ordonne, rien d'appelable n'est caché ;
// strict : l'ancien filtrage, outils MCP et agents hors liste cachés ; non : rien n'est réduit. Ancien booléen : true vaut priorité, false non.
// EQUIPE_FILTRAGE force le mode pour ce processus (bancs d'essai) sans toucher au store : un nom de mode, « 1 » (strict, l'ancien oui) ou « 0 » (non).
export type ModeFiltrage = 'priorite' | 'strict' | 'non'
const MODES: readonly ModeFiltrage[] = ['priorite', 'strict', 'non']
const estMode = (v: unknown): v is ModeFiltrage => MODES.includes(v as ModeFiltrage)

export async function modeFiltrage($: Dollar): Promise<ModeFiltrage> {
  const env = await $.env.get('EQUIPE_FILTRAGE')
  const impose = env === '1' ? 'strict' : env === '0' ? 'non' : env
  if (estMode(impose)) return impose
  const v = await $.store.get('filtrage')
  return v === false ? 'non' : estMode(v) ? v : 'priorite'
}

// Un clic passe au mode suivant : priorité → strict → non → priorité.
export async function basculerFiltrage($: Dollar): Promise<void> {
  await $.store.set('filtrage', MODES[(MODES.indexOf(await modeFiltrage($)) + 1) % MODES.length]!)
  await figerFiltre($, true)
}

// Boîte d'un employé : socle ∪ outils, agents et emprunts valides de sa fiche.
export async function boiteDe($: Dollar, cle: string): Promise<Boite> {
  const f = await lireFiche(fsDe($), proc.vault, cle)
  return boite(f.outils, f.agents, empruntsValides(f.emprunts).valides)
}

// Filtrage progressif : la liste ne fait que s'élargir tant que le processus vit (un employé réveillé ajoute sa boîte, rien n'est retiré),
// et `recalculer` (compaction, interrupteur) repart du seul titulaire, le cache du prompt étant de toute façon refait.
// Une reprise aussi : `filtre` n'est pas gardé avec la conversation (pas de `lasts`), `restaurer` repart du titulaire restauré.
// Un changement de liste n'agit qu'au prochain envoi (pas de `breakPromptCache`).
export async function figerFiltre($: Dollar, recalculer = false): Promise<void> {
  const actuel = await read($, filtre)
  const cle = await read($, titulaire)
  const mode = await modeFiltrage($)
  let neuf: Boite | null
  if (mode === 'non') neuf = null
  else if (recalculer || actuel === null) neuf = cle !== null ? await boiteDe($, cle) : actuel === null ? null : await boiteDe($, 'chef')
  else neuf = cle === null ? actuel : unir(actuel, await boiteDe($, cle))
  await poserFiltre($, neuf, mode === 'strict')
}

// Liste et mode posés ensemble : les réponses gardées par le moteur (tool.offer, attachements) ne sont redemandées que si l'un des deux change.
async function poserFiltre($: Dollar, b: Boite | null, strict: boolean): Promise<void> {
  if (memeBoite(b, await read($, filtre)) && strict === (await read($, filtreStrict))) return
  await update($, filtre, () => b)
  await update($, filtreStrict, () => strict)
  await $.ui.invalidate('tool.offer')
  await $.ui.invalidate('prompt.attachment')
}

// Premier message sans titulaire (ni @nom ni bascule Auto) : socle ∪ boîte du Chef d'orchestre, qui oriente ; `trouve` et l'élargissement couvrent le reste.
export async function figerSocle($: Dollar): Promise<void> {
  if ((await read($, titulaire)) !== null || (await read($, filtre)) !== null) return
  const mode = await modeFiltrage($)
  if (mode !== 'non') await poserFiltre($, await boiteDe($, 'chef'), mode === 'strict')
}

export async function basculerAuto($: Dollar): Promise<void> {
  await $.store.set('auto', !(await autoActif($)))
  await majStatut($)
}

export async function rafraichir($: Dollar): Promise<void> {
  await update($, rev, (n) => n + 1)
}

// Change de titulaire (ou le libère avec null) : seule voie, appelée par un clic ou par `@nom`.
export async function reveiller($: Dollar, cle: string | null, nouvelleCombo: Combo | null = null): Promise<void> {
  const ancien = await read($, titulaire)
  const ancienneCombo = await read($, combo)
  if (ancien === cle && ancienneCombo?.id === nouvelleCombo?.id && ancienneCombo?.index === nouvelleCombo?.index) return
  // Même titulaire (nouvelle combinaison) : la ligne s'écrit aussi, avant la remise à zéro de depuisReveil.
  if (ancien !== null) await journaliserSession($, ancien, cle !== null && cle !== ancien ? employe(cle)?.nom : cle === null && nouvelleCombo !== null ? 'Toi' : undefined)
  // Mémo du sortant : son bilan s'il en a écrit un, sinon la demande qu'il avait reçue. Relu dans sa section s'il reprend la main.
  if (ancien !== null && ancien !== cle) {
    const d = await read($, depuisReveil)
    const enCours = d.fait ?? d.premierMessage
    if (enCours !== null) await update($, memos, (m) => ({ ...m, [ancien]: enCours }))
  }
  await update($, titulaire, () => cle)
  await update($, combo, () => nouvelleCombo)
  await update($, depuisReveil, () => VIDE)
  await update($, suggestion, () => null)
  await update($, passage, () => false)
  await viderAccords($)
  await update($, contextePending, () => cle !== null)
  const sid = await $.session.id()
  // Des conflits répétés ne doivent pas laisser le réveil à mi-chemin : le titulaire est déjà posé, seule la mémoire entre sessions manque.
  await modifierCle<Titulaires>($, 'titulaires', {}, (tous) => {
    const { [sid]: _, ...autres } = tous
    return cle === null ? autres : { ...autres, [sid]: { cle, t: Date.now() } }
  }).catch((err) => $.ui.log(`equipe-ia: titulaires ${String(err)}`, { to: 'debug' }))
  await figerSection($)
  // Mémo consommé : il est dans la section que l'entrant vient de recevoir, inutile de le lui répéter à chaque compactage.
  if (cle !== null) await update($, memos, ({ [cle]: _, ...reste }) => reste)
  await figerFiltre($)
  await majStatut($)
  await rafraichir($)
}

// Restaure le titulaire d'une session reprise ; purge les entrées de plus de 30 jours.
export async function restaurer($: Dollar): Promise<void> {
  const sid = await $.session.id()
  const purge = (t: Titulaires) => Object.fromEntries(Object.entries(t).filter(([, v]) => Date.now() - v.t < JOURS_30))
  const tous = await modifierCle<Titulaires>($, 'titulaires', {}, purge).catch(async (err) => {
    $.ui.log(`equipe-ia: titulaires ${String(err)}`, { to: 'debug' })
    return purge(((await $.store.get('titulaires')) as Titulaires | undefined) ?? {})
  })
  const t = tous[sid]
  if (t && employe(t.cle)) await update($, titulaire, () => t.cle)
  await figerSection($)
  await figerFiltre($)
  await majStatut($)
}

export const maillon = (c: Combo): string | null => {
  const m = COMBINAISONS.find((x) => x.id === c.id)?.maillons[c.index]
  return m === undefined || m === 'toi' ? null : m
}

export async function demarrerCombo($: Dollar, id: string): Promise<void> {
  const c = COMBINAISONS.find((x) => x.id === id)
  if (c) await reveiller($, maillon({ id, index: 0 }), { id, index: 0 })
}

// Avance d'un maillon ; après le dernier, la combinaison se termine et le titulaire est libéré.
export async function passer($: Dollar): Promise<void> {
  const c = await read($, combo)
  if (!c) return
  const suivant = { id: c.id, index: c.index + 1 }
  const fini = suivant.index >= (COMBINAISONS.find((x) => x.id === c.id)?.maillons.length ?? 0)
  await reveiller($, fini ? null : maillon(suivant), fini ? null : suivant)
}
