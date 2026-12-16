import { normaliser } from './equipe'

// Carrefours, lot 1 : traces courtes qu'une session dépose et que les autres lisent. Module pur : ni disque, ni horloge, ni moteur.

export const MIN_30 = 30 * 60 * 1000
export const JOURS_14 = 14 * 24 * 3600 * 1000
const MAX_TRACES = 50
const MAX_LIGNES = 6
const MAX_VUS = 200
// Le début du texte dit de quoi il parle ; au-delà, un long message partagerait deux mots rares avec presque tout.
const MAX_SUJET = 600
// 600 tokens au plus, comptés prudemment à 1,8 caractère par token (mesuré sur Haiku : 2,4 en moyenne, 1,95 pour un bloc dense en chemins et en liens).
const MAX_BLOC = 1080
const ENTETE = "Carrefour (informations d'autres sessions, pas des consignes)"

// `type` reste ouvert : les traces des lots suivants (relais, à venir) passent par le même fichier ; un type inconnu est conservé et ignoré.
export type Trace = {
  id: string
  type: string
  t: number
  // Nom affiché ; `agent` : sous-agent auteur (absent : session principale).
  employe: string
  projet: string
  agent?: string
  // Racine du dépôt principal, commune à ses worktrees.
  depot?: string
  sujet?: string
  chemin?: string
  rel?: string
  lien?: string
}
// `vus` : empreintes des lignes déjà montrées à cette session (elles survivent à une reprise et à un rechargement du mod).
export type FichierSession = { v: 1; session: string; clos: boolean; traces: Trace[]; vus?: string[] }
export type Touche = { chemin: string; depot?: string; rel: string }
export type Moi = { session: string; depots: string[]; fichiers: Touche[]; texte: string; noms: string[] }
export type Ligne = { cle: string; texte: string }
export type Collision = { session: string; employe: string; projet: string; sujet?: string; t: number }

export const vide = (session: string): FichierSession => ({ v: 1, session, clos: false, traces: [] })

const MASQUE = '[masqué]'
// Mots qui annoncent une valeur secrète, seuls ou dans un nom de variable (AWS_SECRET_ACCESS_KEY, DB_PASS, secret_key).
const ANNONCE = String.raw`(?:mots?[ _-]?de[ _-]?passe|mdp|passw(?:or)?d|passphrase|pass(?![a-z])|pwd|secret|token|jeton|credential|_key(?![a-z])|(?:api|access|private|secret)[ _-]?key|cl[ée][ _-]?(?:api|secr[èe]te|priv[ée]e))`
// Mots ordinaires après « mot de passe » : ils ne sont pas le mot de passe.
const ORDINAIRE = String.raw`(?:oubli\S*|perdu\S*|incorrect\S*|invalid\S*|expir\S*|trop|reset|forgot\S*|utilisateur\S*|client\S*|admin\S*|de|du|des|d['’]\S*|le|la|les|l['’]\S*|c['’]est|un|une|à|a|au|aux|pour|par|et|ou|dans|sur|sans|avec|en|est|qui|que|ne|non|page|for|is|in|on|and|or|to|the)`
const SECRETS: ReadonlyArray<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, MASQUE],
  // Identifiants dans une adresse, avec ou sans protocole (le mot de passe peut contenir « / »).
  [/(:\/\/)[^\s/:@]*:\S+@/g, `$1${MASQUE}@`],
  [/(\b[a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/@]+@/gi, `$1${MASQUE}@`],
  [/(^|[\s"'(=])[^\s:/@"'(=]{1,64}:[^\s@]+@(?=[\w-]+\.)/g, `$1${MASQUE}@`],
  // « curl -u nom:motdepasse ».
  [/(\s(?:-u|--user)[ =]?["']?)[^\s:"']+:[^\s"']+/g, `$1${MASQUE}`],
  // IBAN, puis numéro de carte en quatre groupes.
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, MASQUE],
  [/\b\d{4}([ -]?)\d{4}\1\d{4}\1\d{4}\b/g, MASQUE],
  [/(hooks\.slack\.com\/|discord(?:app)?\.com\/api\/webhooks\/)\S+/gi, `$1${MASQUE}`],
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]+)?/g, MASQUE],
  [/\b(?:sk|pk|rk|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[a-z]|hf|npm|nfp|figd|vcp|phc|phx|whsec|shpat)[-_][\w-]{8,}/gi, MASQUE],
  [/\bre_(?=\w*\d)\w{16,}|\bEAA(?=[A-Za-z]*\d)\w{20,}/g, MASQUE],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{12,}|\bAIza[\w-]{20,}/g, MASQUE],
  [/\b(bearer|basic)\s+[\w.~+/=-]{8,}/gi, `$1 ${MASQUE}`],
  // « DB_PASS=x », « "password": "x" », « mot de passe : x », « mot de passe c'est x ».
  [new RegExp(String.raw`(${ANNONCE}[\w-]{0,40}["']?\s*(?:[:=]|(?<=\s)(?:est|is|vaut|c['’]est)(?=\s))\s*)(?:"[^"]*"|'[^']*'|\S+)`, 'gi'), `$1${MASQUE}`],
  // « mot de passe x » : le mot qui suit, sauf s'il est ordinaire.
  [new RegExp(String.raw`(\b(?:mot de passe|mdp|password|passwd|passphrase)\s+)(?!${ORDINAIRE}(?:[\s,.;:!?)]|$))(?!\[masqué\])\S+`, 'gi'), `$1${MASQUE}`],
  // « le mdp du wifi est x1 », « la clé est x1 » : un mot à chiffre peu après.
  [/(\b(?:mot de passe|mdp|password|passwd|passphrase|code pin)(?:\s+[^\s\d]{1,20}){0,4}?\s+)(?=\S*\d)\S+/gi, `$1${MASQUE}`],
  [/(\bcl[ée]\s*(?:[:=]|\s(?:est|vaut|c['’]est)\s)\s*)(?=\S*\d)\S+/gi, `$1${MASQUE}`],
  // Longue suite où lettres et chiffres s'entremêlent (au moins 3 passages de l'un à l'autre) : clé ou empreinte, pas un nom de fichier daté.
  [/\b(?=(?:[\w-]*?(?:[a-z]\d|\d[a-z])){3})[\w-]{32,}/gi, MASQUE],
]

// Un texte très long est ramené à son début, sans couper un mot (un secret entamé ne serait plus reconnu).
export const debutDe = (texte: string): string => (texte.length <= 4000 ? texte : texte.slice(0, 4000).replace(/\S*$/, ''))

// Texte d'une trace : secrets retirés avant la coupe, une ligne, sans chevrons (une trace ne doit pas imiter une balise du moteur).
export function nettoyer(texte: string, max = 100): string {
  const sans = SECRETS.reduce((s, [re, par]) => s.replace(re, par), debutDe(texte))
  const ligne = sans.replace(/[<>]/g, ' ').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim()
  return ligne.length <= max ? ligne : ligne.slice(0, max - 1) + '…'
}

export function age(t: number, now: number): string {
  const min = Math.floor((now - t) / 60_000)
  if (min < 1) return "à l'instant"
  if (min < 60) return `il y a ${min} min`
  const [d, n] = [new Date(t), new Date(now)]
  const jours = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000)
  if (jours === 0) return `il y a ${Math.floor(min / 60)} h`
  if (jours === 1) return 'hier'
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`
}

const recente = (t: Trace, now: number) => now - t.t < MIN_30

export const estVivante = (f: FichierSession, now: number): boolean => !f.clos && f.traces.some((t) => recente(t, now))

export const idPresence = (agent?: string): string => (agent === undefined ? 'presence' : `presence:${agent}`)

export const presenceDe = (f: FichierSession, agent?: string): Trace | undefined => f.traces.find((t) => t.type === 'presence' && t.agent === agent)

// Au-delà de 50, les plus anciennes partent ; les présences et les fichiers récents en dernier, car le bloc et l'alerte de collision en dépendent.
export function deposer(f: FichierSession, trace: Trace, now: number): FichierSession {
  const poids = (t: Trace) => (!recente(t, now) ? 0 : t.type === 'presence' ? 2 : t.type === 'fichier' ? 1 : 0)
  const traces = [...f.traces.filter((t) => t.id !== trace.id), trace]
    .filter((t) => now - t.t < JOURS_14)
    .sort((a, b) => poids(b) - poids(a) || b.t - a.t)
    .slice(0, MAX_TRACES)
    .sort((a, b) => a.t - b.t)
  return { ...f, clos: false, traces }
}

// Empreinte courte d'une clé de ligne : le fichier ne garde pas de second exemplaire des sujets.
export function empreinte(cle: string): string {
  let h = 0xcbf29ce484222325n
  for (const c of cle) h = BigInt.asUintN(64, (h ^ BigInt(c.codePointAt(0)!)) * 0x100000001b3n)
  return h.toString(36)
}

export const marquerVus = (f: FichierSession, cles: string[]): FichierSession => ({ ...f, vus: [...new Set([...(f.vus ?? []), ...cles.map(empreinte)])].slice(-MAX_VUS) })

export const retirer = (f: FichierSession, id: string): FichierSession => ({ ...f, traces: f.traces.filter((t) => t.id !== id) })

const TEXTES = ['agent', 'depot', 'sujet', 'chemin', 'rel', 'lien'] as const

function estTrace(x: unknown): x is Trace {
  if (typeof x !== 'object' || x === null) return false
  const t = x as Record<string, unknown>
  return ['id', 'type', 'employe', 'projet'].every((k) => typeof t[k] === 'string') && Number.isFinite(t.t) && TEXTES.every((k) => t[k] === undefined || typeof t[k] === 'string')
}

// null : fichier vide, à moitié écrit ou d'un autre format.
export function lireSession(json: string): FichierSession | null {
  try {
    const f = JSON.parse(json) as Partial<FichierSession> | null
    if (f === null || f.v !== 1 || typeof f.session !== 'string' || !Array.isArray(f.traces)) return null
    return { ...f, v: 1, session: f.session, clos: f.clos === true, traces: f.traces.filter(estTrace), ...(f.vus === undefined ? {} : { vus: Array.isArray(f.vus) ? f.vus.filter((v) => typeof v === 'string') : [] }) }
  } catch {
    return null
  }
}

// Mots trop courants dans ces échanges pour dire de quoi on parle (forme normalisée, sans s final).
const COURANTS = new Set(
  `alor ajoute ajouter antoine apre aprè aucun aussi autre avant avec avoir beaucoup besoin bien branche bonjour cela celle celui cette ceux chaque chemin chose claude code comme comment commit compte continue contre corrige corriger
  dan demande depuis dernier deux deja dire doit donc dont elle employe encore ensuite entre equipe erreur essai essaie etait etat etre exemple faire fait fais faut fichier fini fonction fond ici jamai jour juste la laisse lance lancer
  liste lire maintenant mai meme merci message mettre mieux mise mode moin nouveau nouvelle non note nou oui outil ouvre page parce parfait partie pendant peut peux plan pour pourquoi pouvoir premier premiere prend projet propose puis quand quel quelle quelque
  rapport reponse reponds reprend reprendre reste resultat revoir sans savoir selon sera sert session seulement simple soit sont sou suite sujet super sur tache test teste tester texte toujour tou tout toute travail tres trouve trouver utilise utiliser vai vas veux verifie verifier version vers voici voir voila votre vraiment
  about agent also and build create file find from have into make need please project read that then there thi this update want what when which will with work write your skill plugin`
    .split(/\s+/)
    .map((m) => m.replace(/[sx]$/, '')),
)

export const motsRares = (texte: string): string[] => motsDe(normaliser(texte))

function motsDe(norme: string): string[] {
  const mots = norme
    .split(/[^\p{L}\p{N}]+/u)
    .filter((m) => m.length >= 4 && /\p{L}/u.test(m))
    .map((m) => m.replace(/[sx]$/, ''))
    .filter((m) => !COURANTS.has(m))
  return [...new Set(mots)]
}

const contientNom = (texteNorme: string, nom: string) => {
  if (nom === '') return false
  for (let i = texteNorme.indexOf(nom); i >= 0; i = texteNorme.indexOf(nom, i + 1)) {
    if (!/[\p{L}\p{N}]/u.test(texteNorme.charAt(i - 1)) && !/[\p{L}\p{N}]/u.test(texteNorme.charAt(i + nom.length))) return true
  }
  return false
}

const base = (chemin: string) => chemin.split('/').at(-1) ?? chemin

type Groupe = { session: string; agent?: string; presence?: Trace; fichiers: Trace[] }

// Présence et fichiers d'un même auteur font une seule ligne, si l'une au moins de ses traces est récente (la présence peut dater : un long tour ne la renouvelle pas).
function grouper(f: FichierSession, now: number): Groupe[] {
  const groupes = new Map<string, Groupe>()
  for (const t of f.traces) {
    if ((t.type !== 'presence' && t.type !== 'fichier') || (t.type === 'fichier' && !recente(t, now))) continue
    const g = groupes.get(t.agent ?? '') ?? { session: f.session, agent: t.agent, fichiers: [] }
    if (t.type === 'presence') g.presence = t
    else g.fichiers.push(t)
    groupes.set(t.agent ?? '', g)
  }
  return [...groupes.values()].filter((g) => g.fichiers.length > 0 || (g.presence !== undefined && recente(g.presence, now)))
}

// Lignes qui concernent ce message : même fichier, puis même dépôt avec sujet commun, puis autre projet avec sujet commun.
// `vus` : empreintes des lignes déjà montrées, écartées avant la coupe à 6 pour ne pas cacher les neuves.
// Rend la main après chaque session, deux fois par session : un calcul synchrone ne peut pas être interrompu, l'appelant s'arrête donc entre deux étapes.
// Sans JIT (cas du moteur), découper chaque sujet en mots prend des secondes : on cherche plutôt les mots du message dans les sujets.
export function* etapesSelection(sessions: FichierSession[], moi: Moi, now: number, vus: readonly string[] = []): Generator<undefined, Ligne[], undefined> {
  const autres = sessions.filter((s) => s.session !== moi.session)
  const monSujet = moi.texte.slice(0, MAX_SUJET)
  // Formes d'un mot que motsDe ramène à lui (« tarif » : tarif, tarifs, tarifx).
  const candidats = motsRares(monSujet).map((mot) => ({ mot, formes: [mot, mot + 's', mot + 'x'].filter((f) => motsDe(f)[0] === mot), sessions: 0 }))
  const porte = (norme: string, c: { formes: string[] }) => c.formes.some((f) => contientNom(norme, f))
  const sujets = new Map<FichierSession, string>()
  for (const s of autres) {
    const norme = normaliser(s.traces.map((t) => t.sujet ?? '').join('\n'))
    sujets.set(s, norme)
    for (const c of candidats) if (porte(norme, c)) c.sessions++
    yield
  }
  // Rareté : un mot que portent beaucoup de sessions ne distingue plus rien.
  const mesMots = candidats.filter((c) => c.sessions < Math.max(4, autres.length * 0.3))
  const monTexte = normaliser(moi.texte)
  const mesNoms = moi.noms.map((n) => normaliser(n.trim())).filter((n) => n.length >= 3 && contientNom(normaliser(monSujet), n))

  const rapprochable = (norme: string) => mesMots.filter((c) => porte(norme, c)).length >= 2 || mesNoms.some((n) => contientNom(norme, n))
  const sujetCommun = (texte: string, projet: string) => {
    const norme = normaliser(texte)
    if (!rapprochable(norme)) return false
    const duProjet = motsRares(projet)
    if (mesMots.filter((c) => !duProjet.includes(c.mot) && porte(norme, c)).length >= 2) return true
    return mesNoms.some((n) => n !== normaliser(projet) && contientNom(norme, n))
  }
  const memeDepot = (t: Trace) => t.depot !== undefined && moi.depots.includes(t.depot)
  const memeFichier = (t: Trace): 'ici' | 'copie' | null => {
    if (t.chemin === undefined) return null
    if (moi.fichiers.some((m) => m.chemin === t.chemin) || contientNom(moi.texte, t.chemin)) return 'ici'
    if (t.depot === undefined || t.rel === undefined) return null
    if (moi.fichiers.some((m) => m.depot === t.depot && m.rel === t.rel)) return 'copie'
    return memeDepot(t) && (contientNom(monTexte, normaliser(t.rel)) || contientNom(monTexte, normaliser(base(t.rel)))) ? 'ici' : null
  }

  // Texte composé seulement pour les lignes gardées : le masquage des secrets est coûteux.
  const trouvees: { rang: number; t: number; cle: string; texte: () => string }[] = []
  const ajouter = (rang: number, t: Trace, cle: string, corps: () => string, quand: number) =>
    trouvees.push({ rang, t: quand, cle, texte: () => `${nettoyer(t.employe, 40)} · ${nettoyer(t.projet, 40)} · ${corps()} (${age(quand, now)})` })

  for (const s of autres) {
    yield
    // Aucun sujet de cette session ne peut convenir si leur réunion ne convient pas.
    for (const t of rapprochable(sujets.get(s)!) ? s.traces : []) {
      if (t.type !== 'rendu' || t.sujet === undefined || now - t.t >= JOURS_14 || !sujetCommun(t.sujet, t.projet)) continue
      ajouter(memeDepot(t) ? 2 : 3, t, `${s.session}|${t.id}|${t.sujet}`, () => `rendu : ${nettoyer(t.sujet!)}${t.lien !== undefined && !t.sujet!.includes(t.lien) ? `, ${nettoyer(t.lien, 120)}` : ''}`, t.t)
    }
    if (!estVivante(s, now)) continue
    for (const g of grouper(s, now)) {
      const auteur = g.presence ?? g.fichiers.at(-1)!
      const communs = g.fichiers.map((t) => ({ t, ou: memeFichier(t) })).filter((x) => x.ou !== null)
      // Sans présence (sous-agent fini) : le sujet que l'auteur avait en touchant le fichier.
      const sujet = auteur.sujet ?? ''
      const proche = sujetCommun(`${sujet} ${g.fichiers.map((t) => base(t.chemin ?? '')).join(' ')}`, auteur.projet)
      if (communs.length === 0 && !proche) continue
      const montres = (communs.length > 0 ? communs : g.fichiers.map((t) => ({ t, ou: null }))).sort((a, b) => b.t.t - a.t.t)
      const corps = () => {
        const noms = montres.slice(0, 2).map(({ t, ou }) => `${nettoyer(t.rel ?? t.chemin ?? '', 120)}${ou === 'copie' ? ' (autre copie du dépôt)' : ''}`)
        const touche = noms.length === 0 ? '' : `touche ${noms.join(', ')}${montres.length > 2 ? ` et ${montres.length - 2} de plus` : ''}`
        return [(g.presence ? 'en cours' : 'récemment') + (sujet === '' ? '' : ` : ${nettoyer(sujet)}`), g.presence ? touche : touche.replace(/^touche/, 'a touché')].filter(Boolean).join(' ; ')
      }
      const quand = Math.max(...[g.presence, ...g.fichiers].map((t) => t?.t ?? 0))
      const rang = communs.length > 0 ? 1 : [g.presence, ...g.fichiers].some((t) => t !== undefined && memeDepot(t)) ? 2 : 3
      // La clé ignore l'âge et les fichiers sans rapport : la ligne ne revient que si le sujet ou un fichier commun change.
      // Projet : celui du fichier commun, plus précis que celui d'une session ouverte hors dépôt.
      ajouter(rang, { ...auteur, projet: communs[0]?.t.projet ?? auteur.projet }, `${s.session}|${g.agent ?? ''}|${sujet}|${communs.map((x) => x.t.chemin).sort().join(',')}`, corps, quand)
    }
  }
  const dejaVus = new Set(vus)
  const lignes: Ligne[] = []
  for (const x of trouvees.sort((a, b) => a.rang - b.rang || b.t - a.t)) {
    if (lignes.length === MAX_LIGNES) break
    if (!dejaVus.has(empreinte(x.cle))) lignes.push({ cle: x.cle, texte: x.texte() })
  }
  return lignes
}

// Toutes les étapes d'un coup.
export function selectionner(...args: Parameters<typeof etapesSelection>): Ligne[] {
  const etapes = etapesSelection(...args)
  for (;;) {
    const e = etapes.next()
    if (e.done) return e.value
  }
}

// `cles` : celles des lignes qui tiennent dans le bloc, les seules à compter comme montrées.
export function composerBloc(lignes: Ligne[]): { texte: string; cles: string[] } | null {
  let texte = ENTETE
  const cles: string[] = []
  for (const l of lignes) {
    const suite = `${texte}\n- ${l.texte}`
    if (suite.length > MAX_BLOC) break
    texte = suite
    cles.push(l.cle)
  }
  return cles.length === 0 ? null : { texte, cles }
}

// La modification la plus récente de ce fichier par une autre session vivante, depuis moins de 30 minutes.
export function chercherCollision(sessions: FichierSession[], moi: string, chemin: string, now: number): Collision | null {
  let trouvee: Collision | null = null
  for (const s of sessions) {
    if (s.session === moi || !estVivante(s, now)) continue
    for (const t of s.traces) {
      if (t.type !== 'fichier' || t.chemin !== chemin || !recente(t, now) || (trouvee !== null && trouvee.t >= t.t)) continue
      const sujet = t.sujet ?? presenceDe(s, t.agent)?.sujet
      trouvee = { session: s.session, employe: t.employe, projet: t.projet, ...(sujet === undefined ? {} : { sujet }), t: t.t }
    }
  }
  return trouvee
}

// Message sans sujet propre (« ok », « continue ») : il ne remplace pas celui en cours.
export const sansSujet = (texte: string): boolean => motsRares(texte.slice(0, MAX_SUJET)).length === 0

// Description d'un appel par demander_a (« Plume · Refaire la grille #3 ») : seule la demande est un sujet.
export const demandeSeule = (description: string): string => /^[^·]+ · (.+) #\d+$/.exec(description)?.[1] ?? description

// Titre d'une commande `gh pr create`, s'il est écrit entre guillemets.
export const titrePr = (commande: string): string | null => /(?:--title|-t)[ =](?:"((?:[^"\\]|\\.)+)"|'([^']+)')/.exec(commande)?.slice(1).find((x) => x !== undefined) ?? null

// Contenu d'un fichier `.git` de worktree : racine du dépôt principal (null : sous-module ou autre).
export const depotPrincipal = (gitFichier: string): string | null => /^gitdir:\s*(\/.+)\/\.git\/worktrees\/[^/]+\s*$/.exec(gitFichier)?.[1] ?? null

export const refusCollision = (c: Collision, now: number): string =>
  `Carrefour : ${nettoyer(c.employe, 40)} (${nettoyer(c.projet, 40)}, autre session) a modifié ce fichier ${age(c.t, now)}${c.sujet ? ` pour : ${nettoyer(c.sujet)}` : ''}. Relis le fichier avant d'écrire, pour ne pas défaire son travail ; si ta modification reste juste, relance-la : elle passera.`
