import { normaliser } from './equipe'
import type { Liberte } from './fiche'

const RANG: Record<Liberte, number> = { autonome: 0, 'demande-d-abord': 1, 'lecture-seule': 2 }
export const plusStricte = (a: Liberte, b: Liberte): Liberte => (RANG[b] > RANG[a] ? b : a)

export type Decision = { refuser?: string; avertir?: string }

export const REFUS_PUBLICATION = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou réponds en commençant par « ok publie »'

// Dans le sous-agent d'un employé appelé : le message nomme le cas exact et dit comment autoriser (le bouton du panneau n'y est pas toujours visible, « ok publie » marche toujours).
export const REFUS_PUBLICATION_SOUS_AGENT = 'Publication à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'
export const REFUS_DEPENSE_SOUS_AGENT = 'Dépense de crédits (ElevenLabs/Arcads) à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

const PUBLICATION = ['mcp__buffer__create_post', 'mcp__buffer__edit_post', 'mcp__claude_ai_HubSpot__manage_social_posts', 'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post']
const PUBLICATION_PREFIXES = ['mcp__plugin_small-business_tiktok__', 'mcp__claude_ai_Arcads__arcads_publish_']

// Lecture seule : liste blanche (tout ce qui n'y est pas est refusé).
const OUTILS_LECTURE = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'ToolSearch', 'Skill', 'mcp__equipe-ia__demander_a']
// Testé sur le nom de l'outil seul (après le dernier `__`) : le nom du serveur ne blanchit rien.
const MCP_LECTURE = /(^|[_-])(get|list|read|view)[_-]|search|fetch|query/
// graphql et sql peuvent porter une mutation ou une écriture : jamais en lecture seule.
export const MCP_ECRITURE = /graphql|sql|create|update|delete|send|publish|edit|manage|write|remove|move|generate|submit|exec/
const BASH_LECTURE = ['ls', 'cat', 'head', 'tail', 'grep', 'wc', 'pwd', 'echo', 'which', 'stat', 'du', 'df', 'diff', 'find', 'basename', 'dirname', 'realpath']
const GIT_LECTURE = ['log', 'status', 'diff', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'grep', 'ls-tree', 'cat-file', 'rev-list']

function segmentLecture(mots: string[]): boolean {
  const [cmd, ...args] = mots
  if (cmd === 'find') return !args.some((a) => /^-(exec|ok|delete|fprint|fls)/.test(a))
  if (cmd !== 'git') return cmd !== undefined && BASH_LECTURE.includes(cmd)
  let i = 0
  while (args[i] === '--no-pager' || args[i] === '-C') i += args[i] === '-C' ? 2 : 1
  // --output écrit un fichier ; -O (git grep) et --ext-diff/--textconv lancent un programme.
  return GIT_LECTURE.includes(args[i] ?? '') && !args.some((a) => /^(--output|-O|--open-files-in-pager|--ext-diff|--textconv)/.test(a))
}

// Plusieurs commandes liées par && || ; | : chacune doit être une lecture. Ni redirection, ni substitution, ni arrière-plan, ni retour à la ligne.
function bashLecture(commande: string): boolean {
  if (/[<>`$\n\r]/.test(commande) || /&/.test(commande.replace(/&&/g, ''))) return false
  return commande.split(/&&|\|\||;|\|/).every((seg) => segmentLecture(seg.trim().split(/\s+/)))
}

function lectureAutorisee(o: { outil: string; commande?: string; sousType?: string }): boolean {
  if (OUTILS_LECTURE.includes(o.outil)) return true
  if (o.outil === 'Agent') return true
  if (o.outil === 'Bash') return bashLecture(o.commande ?? '')
  const nom = o.outil.split('__').pop() ?? ''
  return o.outil.startsWith('mcp__') && MCP_LECTURE.test(nom) && !MCP_ECRITURE.test(nom)
}

// `git` suivi d'options éventuelles (`-C dir`, `-c k=v`, `--no-pager`) puis de la sous-commande.
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`
const DESTRUCTIF = new RegExp(String.raw`\brm\s+-rf\b|` + GIT + String.raw`reset\s+--hard\b|` + GIT + String.raw`push\s+(?:.*\s)?(?:--force\b|-f\b)|\blaunchctl\s+(?:unload|bootout)\b|\bsudo\s`)

const parNom = (outil: string, noms: string[], prefixes: string[]) => noms.includes(outil) || prefixes.some((p) => outil.startsWith(p))
// S'authentifier à un serveur (authenticate, complete_authentication) n'est ni publier ni dépenser.
const estAuth = (outil: string): boolean => /__(authenticate|complete_authentication)$/.test(outil)

export const estPublication = (outil: string): boolean => !estAuth(outil) && parNom(outil, PUBLICATION, PUBLICATION_PREFIXES)

// Serveurs payants : dans un sous-agent appelé, tout outil qui n'est pas en lecture (nom contenant get_, list_, search, view_, probe, show_ ou read_) demande l'accord d'Antoine comme une publication.
const DEPENSE_SERVEURS = ['mcp__claude_ai_ElevenLabs__', 'mcp__claude_ai_Arcads__', 'mcp__claude_ai_Raylight__']
const LECTURE = /get_|list_|search|view_|probe|show_|read_/
export const estDepense = (outil: string): boolean => !estAuth(outil) && DEPENSE_SERVEURS.some((p) => outil.startsWith(p) && !LECTURE.test(outil.slice(p.length)))

export const REFUS_ENVOI = 'Envoi à valider : clique « Autoriser un envoi » dans /equipe ou réponds en commençant par « ok envoie »'
export const REFUS_ENVOI_SOUS_AGENT = 'Envoi à valider : écris « ok envoie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

// Envoi : mail (le brouillon `create_draft` reste permis), e-mailing HubSpot, puis tout outil MCP qui envoie ou programme (send, survey, reply, respond, schedule_campaign ; hors lecture) : `manage_campaign_objects` reste une écriture de CRM, pas un envoi.
const ENVOI = ['mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_HubSpot__manage_marketing_email']
export const estEnvoi = (outil: string): boolean => {
  if (ENVOI.some((x) => x.toLowerCase() === outil.toLowerCase())) return true
  const nom = (outil.split('__').pop() ?? '').toLowerCase()
  return outil.startsWith('mcp__') && /send|survey|reply|respond|schedule_campaign/.test(nom) && !/(^|[_-])(get|list|read|view)[_-]|search/.test(nom)
}

export const REFUS_AGENT_SOUS_AGENT = 'Un seul niveau : un employé appelé ne lance pas de sous-agent (outil Agent refusé).'

// Nom d'un outil MCP après son serveur, en minuscules (même découpe que les emprunts).
const nomMcp = (outil: string): string => outil.split('__').slice(2).join('__').toLowerCase()
const DESTRUCTION_MCP = /delete|remove|trash|destroy|purge/

// Outil MCP qui agit (publier, envoyer, dépenser, détruire, écrire selon MCP_ECRITURE) : hors de la boîte de référence, il passe par la garde `horsBoite`.
export const agitMcp = (outil: string): boolean =>
  outil.startsWith('mcp__') && (estPublication(outil) || estEnvoi(outil) || estDepense(outil) || DESTRUCTION_MCP.test(nomMcp(outil)) || MCP_ECRITURE.test(nomMcp(outil)))

// `horsBoite` : l'outil n'est pas dans la boîte de référence (titulaire, ou Chef sans titulaire : socle, fiche, emprunts) ; calculé sans le mode de filtrage.
export function decider(o: { liberte: Liberte | null; cle: string | null; outil: string; commande?: string; sousType?: string; autorisationPublication: boolean; enSousAgent?: boolean; horsBoite?: boolean }): Decision {
  if (o.enSousAgent && o.outil === 'Agent') return { refuser: REFUS_AGENT_SOUS_AGENT }
  if (o.liberte === 'lecture-seule' && !lectureAutorisee(o))
    return { refuser: o.outil === 'Bash' ? "Lecture seule : cette commande Bash n'est pas une lecture évidente (ls, cat, grep, git log/status/diff…), elle est refusée." : `Lecture seule : ${o.outil} est refusé (seuls les outils de lecture sont permis).` }
  if (o.enSousAgent && !o.autorisationPublication) {
    if (estPublication(o.outil)) return { refuser: REFUS_PUBLICATION_SOUS_AGENT }
    // Avant la dépense : un outil qui envoie et dépense (Raylight send_feedback) ne s'ouvre que par « ok envoie » (majAccords trie par estEnvoi).
    if (estEnvoi(o.outil)) return { refuser: REFUS_ENVOI_SOUS_AGENT }
    if (estDepense(o.outil)) return { refuser: REFUS_DEPENSE_SOUS_AGENT }
  }
  if (o.liberte === 'demande-d-abord' && estPublication(o.outil) && !o.autorisationPublication) return { refuser: REFUS_PUBLICATION }
  if (o.liberte === 'demande-d-abord' && estEnvoi(o.outil) && !o.autorisationPublication) return { refuser: o.enSousAgent ? REFUS_ENVOI_SOUS_AGENT : REFUS_ENVOI }
  // Outil MCP d'un autre employé, quel que soit le filtrage (en strict il était caché, en priorité il est offert) :
  // publier, envoyer ou dépenser attend l'accord (« ok publie », « ok envoie » pour un envoi) ; détruire ou écrire avertit sans bloquer.
  if (o.horsBoite) {
    const refus = estPublication(o.outil) ? REFUS_PUBLICATION_SOUS_AGENT : estEnvoi(o.outil) ? REFUS_ENVOI_SOUS_AGENT : estDepense(o.outil) ? REFUS_DEPENSE_SOUS_AGENT : null
    if (refus !== null) return o.autorisationPublication ? {} : { refuser: refus }
    if (DESTRUCTION_MCP.test(nomMcp(o.outil))) return { avertir: `Destruction avec l'outil d'un autre employé (${o.outil}) : vérifie avant de continuer.` }
    if (MCP_ECRITURE.test(nomMcp(o.outil))) return { avertir: `Écriture avec l'outil d'un autre employé (${o.outil}).` }
  }
  // Troisième garde-fou, pour tous les employés (décision d'Antoine du 09/12) : publier, envoyer/dépenser, détruire.
  if (o.outil === 'Bash' && DESTRUCTIF.test(o.commande ?? '')) return { avertir: 'Commande destructrice : vérifie avant de continuer.' }
  return {}
}

// Seulement les commits simples : un message entre guillemets peut contenir n'importe quoi, on n'y touche pas.
export function ajouterTrailer(commande: string, nom: string): string | null {
  if (/&&|\|\||;|\||\$\(|`|<<|\n/.test(commande)) return null
  if (!/^\s*git\s+commit\b/.test(commande)) return null
  if (!/(^|\s)(-[a-zA-Z]*[mF]|--message|--file)(\s|=|$)/.test(commande)) return null
  if (/\s--(\s|$)/.test(commande) || /--trailer\s+["']?Employé:/.test(commande)) return null
  return `${commande.trimEnd()} --trailer "Employé: ${nom}"`
}

// « ok publie » en tête seulement : citée ou au milieu d'une phrase, l'expression n'accorde rien.
export const estAccordPublication = (message: string): boolean => /^\s*ok\s+publie\b(?!\s+(pas|plus|jamais)\b)/.test(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, ' '))

// « ok envoie » en tête seulement, comme « ok publie » ; l'un n'accorde pas l'autre.
export const estAccordEnvoi = (message: string): boolean => /^\s*ok\s+envoie\b(?!\s+(pas|plus|jamais)\b)/.test(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, ' '))
