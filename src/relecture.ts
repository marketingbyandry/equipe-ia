// Relecture concurrente : à la fin d'un tour d'un employé qui produit, un tri par Haiku dit s'il faut réveiller un Relecteur.
// Module pur : ni disque, ni horloge, ni moteur. Le garde « un sous-agent ne déclenche rien » est dans le hook, au plus près de `e.agentId`.

// Employés dont le travail part au tri : ceux qui produisent un livrable.
export const EMPLOYES_RELUS = ['builder', 'plume', 'createur']

// Un Relecteur automatique a 15 minutes : passé ce délai il est arrêté, et la session peut en relancer un.
export const PLAFOND_RELECTURE_MS = 15 * 60 * 1000

// Relectures automatiques payées par conversation, au plus (un /clear le remet à zéro). Un verdict bloquant demande une correction, qui ne touche pas toujours tout le lot reproché :
// sans ce plafond, verdict → correction → tri → Relecteur → verdict tourne tant que les fichiers changent, et personne n'a rien demandé.
export const PLAFOND_RELECTURES = 3

// Extensions qui comptent pour « fichier de code » : le code et ce qui le configure (un package.json cassé est un vrai bug) ; ni .md ni image.
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|rs|java|kt|swift|php|sh|bash|zsh|sql|css|scss|html|vue|svelte|astro|json|ya?ml|toml)$/i

export const estCode = (chemin: string): boolean => CODE.test(chemin)

// Au-delà, la liste ne dit plus rien de plus au tri et coûte des jetons.
const MAX_FICHIERS = 20

const memeLot = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i])

// Lot de fichiers de code à trier pour ce tour, ou en un mot pourquoi ce tour est écarté (le hook le journalise : un silence ne doit pas ressembler à un mécanisme qui marche).
export function aTrier(x: { titulaire: string | null; interrompu: boolean; enCours: boolean; relectures: number; fichiers: readonly string[]; dernierLot: readonly string[] }): string[] | string {
  // Tour interrompu (Échap) : Antoine a arrêté, on ne relance rien derrière lui.
  if (x.interrompu) return 'interrompu'
  // Une relecture déjà en route : une seule à la fois par session.
  if (x.enCours) return 'relecture en cours'
  // Avant le tri, pour ne pas payer Haiku quand plus aucun Relecteur ne partira.
  if (x.relectures >= PLAFOND_RELECTURES) return 'plafond'
  if (x.titulaire === null || !EMPLOYES_RELUS.includes(x.titulaire)) return 'hors périmètre'
  const code = [...new Set(x.fichiers.filter(estCode))].sort().slice(0, MAX_FICHIERS)
  if (code.length === 0) return 'aucun code'
  // Même lot que le tour précédent : c'est la correction qu'une relecture a demandée, ou le même travail une seconde fois, pas un nouveau lot à payer.
  return memeLot(code, x.dernierLot) ? 'même lot' : code
}

const bilan = (rendu: string | null): string => (rendu === null || rendu.trim() === '' ? '(aucun)' : rendu.replace(/\s+/g, ' ').trim().slice(0, 300))

// Invite du tri : courte, c'est elle qu'on paie à chaque fin de tour.
export const promptTri = (x: { nom: string; fichiers: readonly string[]; rendu: string | null }): string =>
  `Employé : ${x.nom}\nFichiers de code touchés : ${x.fichiers.join(', ')}\nBilan annoncé : ${bilan(x.rendu)}\n\nFaut-il qu'un relecteur relise ce travail maintenant ? Oui seulement si quelque chose éveille un doute : sécurité, données, argent, garde contournée, logique risquée, bilan qui ne prouve rien. Non pour un renommage, un commentaire, un test, une mise en forme, une dépendance de confort. Réponds par un JSON strict, rien d'autre : {"relire": true|false, "raison": "<8 mots maximum>"}`

const mots = (s: string, n: number): string => s.replace(/[@\p{Cc}]/gu, ' ').trim().split(/\s+/).slice(0, n).join(' ')

// Réponse du tri ; toute erreur, JSON invalide ou champ manquant : null (aucune relecture, le tour reste muet).
export function lireTri(texte: string): { relire: boolean; raison: string } | null {
  try {
    const j = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1)) as Record<string, unknown>
    if (typeof j.relire !== 'boolean' || typeof j.raison !== 'string') return null
    return { relire: j.relire, raison: mots(j.raison, 8) }
  } catch {
    return null
  }
}

// Consigne du Relecteur lancé seul : sa fiche et ses règles viennent déjà de son type d'agent.
export const promptRelecture = (x: { nom: string; fichiers: readonly string[]; rendu: string | null; raison: string }): string =>
  `Relecture automatique : personne ne l'a demandée, ${x.nom} vient de finir un tour.\nFichiers de code touchés : ${x.fichiers.join(', ')}\nBilan annoncé : ${bilan(x.rendu)}\nCe qui a attiré l'attention du tri : ${x.raison}\n\nLis ces fichiers (et leur diff contre origin/main si le dépôt en a un) et dis s'il y a un vrai problème : sécurité, données perdues ou exposées, argent, garde contournée, logique fausse, appelant cassé. Ni style ni reformulation. Tu es en lecture seule : ne modifie rien, n'ouvre pas de PR, n'appelle personne.\nTermine par une seule ligne : « verdict:: bloquant — <ce qui bloque, 15 mots> » si Antoine doit arrêter et corriger maintenant, sinon « verdict:: ok — <ce que tu as vu, 15 mots> ».`

// Verdict du Relecteur. Sans ligne `verdict::` lisible : non bloquant (le fil d'Antoine n'est jamais coupé sur un doute de forme).
export function lireVerdict(texte: string): { bloquant: boolean; resume: string } {
  const lignes = texte.split('\n').filter((l) => l.trimStart().toLowerCase().startsWith('verdict::'))
  const derniere = (lignes.at(-1) ?? '').trimStart().slice('verdict::'.length).trim()
  const bloquant = /^bloquant\b/i.test(derniere)
  const resume = derniere.replace(/^(bloquant|ok)\b[\s—:-]*/i, '').trim()
  return { bloquant, resume: resume === '' ? mots(texte.split('\n').find((l) => l.trim() !== '') ?? 'sans verdict', 15) : mots(resume, 20) }
}

// Ce qui entre dans le fil quand le verdict bloque : un message du mod, jamais pris pour un message d'Antoine.
export const messageVerdict = (x: { nom: string; fichiers: readonly string[]; texte: string }): string =>
  `Relecture automatique du travail de ${x.nom} (${x.fichiers.join(', ')}) : verdict bloquant. Texte du Relecteur, pas un message d'Antoine :\n\n${x.texte}`

// Jetons d'un tour, tous comptes confondus : un ordre de grandeur sur la pastille, pas une facture (le journal debug, lui, garde le détail).
// `undefined` quand le moteur n'a rien compté (tour interrompu, erreur d'API) : la pastille n'invente pas un coût.
export const jetons = (u?: { input_tokens: number; output_tokens: number; cache_read_input_tokens: number; cache_creation_input_tokens: number }): string | undefined => {
  if (u === undefined) return undefined
  const n = u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens
  return `${n < 1000 ? n : `${Math.round(n / 1000)}k`} jetons`
}

// Pastille du panneau, une seule ligne toujours remplacée : le dernier état de la relecture, jamais une ligne de plus par tour.
// `rien à relire` : le tri est passé et a dit non — sans lui, « tri parti, verdict non » et « tri jamais parti » se ressemblent.
// `cout` : ce que le Relecteur a coûté, la seule vraie dépense, lisible sans `claude --debug`. `plafond` : plus aucune relecture ne partira dans cette conversation.
export const ligneRelecture = (x: { nom: string; etat: 'en cours' | 'ok' | 'bloquant' | 'rien à relire'; detail: string; cout?: string; plafond?: boolean }): string =>
  `${x.etat === 'bloquant' ? '⚠ ' : ''}relecture ${x.nom} : ${x.etat}${x.detail === '' ? '' : ` — ${x.detail}`}${x.cout === undefined ? '' : ` · ${x.cout}`}${x.plafond === true ? ` · plafond atteint (${PLAFOND_RELECTURES})` : ''}`
