import { normaliser } from './equipe'
import type { Liberte } from './fiche'

const RANG: Record<Liberte, number> = { autonome: 0, 'demande-d-abord': 1, 'lecture-seule': 2 }
export const plusStricte = (a: Liberte, b: Liberte): Liberte => (RANG[b] > RANG[a] ? b : a)

export type Decision = { refuser?: string; avertir?: string }

export const REFUS_PUBLICATION = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou écris « ok publie »'

// Dans le sous-agent d'un employé appelé : le message nomme le cas exact et dit comment autoriser (le bouton du panneau n'y est pas toujours visible, « ok publie » marche toujours).
export const REFUS_PUBLICATION_SOUS_AGENT = 'Publication à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'
export const REFUS_DEPENSE_SOUS_AGENT = 'Dépense de crédits (ElevenLabs/Arcads) à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

const PUBLICATION = ['mcp__buffer__create_post', 'mcp__buffer__edit_post', 'mcp__claude_ai_HubSpot__manage_social_posts', 'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post']
const PUBLICATION_PREFIXES = ['mcp__plugin_small-business_tiktok__', 'mcp__claude_ai_Arcads__arcads_publish_']

const LECTURE_SEULE = [
  ...['send_message', 'reply', 'forward', 'create_draft'].map((n) => `mcp__claude_ai_Gmail__${n}`),
  ...['create_post', 'edit_post', 'delete_post'].map((n) => `mcp__buffer__${n}`),
]
const LECTURE_SEULE_PREFIXES = ['mcp__claude_ai_HubSpot__manage_']

// `git` suivi d'options éventuelles (`-C dir`, `-c k=v`, `--no-pager`) puis de la sous-commande.
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`
const PUSH = new RegExp(GIT + String.raw`push\b`)
const DESTRUCTIF = new RegExp(String.raw`\brm\s+-rf\b|` + GIT + String.raw`reset\s+--hard\b|` + GIT + String.raw`push\s+(?:.*\s)?(?:--force\b|-f\b)|\blaunchctl\s+(?:unload|bootout)\b|\bsudo\s`)

const parNom = (outil: string, noms: string[], prefixes: string[]) => noms.includes(outil) || prefixes.some((p) => outil.startsWith(p))

export const estPublication = (outil: string): boolean => parNom(outil, PUBLICATION, PUBLICATION_PREFIXES)

// Serveurs payants : dans un sous-agent appelé, tout outil qui n'est pas en lecture (nom contenant get_, list_, search, view_, probe, show_ ou read_) demande l'accord d'Antoine comme une publication.
const DEPENSE_SERVEURS = ['mcp__claude_ai_ElevenLabs__', 'mcp__claude_ai_Arcads__', 'mcp__claude_ai_Raylight__']
const LECTURE = /get_|list_|search|view_|probe|show_|read_/
export const estDepense = (outil: string): boolean => DEPENSE_SERVEURS.some((p) => outil.startsWith(p) && !LECTURE.test(outil.slice(p.length)))

export const REFUS_AGENT_SOUS_AGENT = 'Un seul niveau : un employé appelé ne lance pas de sous-agent (outil Agent refusé).'

export function decider(o: { liberte: Liberte | null; cle: string | null; outil: string; commande?: string; autorisationPublication: boolean; enSousAgent?: boolean }): Decision {
  if (o.enSousAgent && o.outil === 'Agent') return { refuser: REFUS_AGENT_SOUS_AGENT }
  if (o.enSousAgent && !o.autorisationPublication) {
    if (estPublication(o.outil)) return { refuser: REFUS_PUBLICATION_SOUS_AGENT }
    if (estDepense(o.outil)) return { refuser: REFUS_DEPENSE_SOUS_AGENT }
  }
  if (o.liberte === 'demande-d-abord' && estPublication(o.outil) && !o.autorisationPublication) return { refuser: REFUS_PUBLICATION }
  if (o.liberte === 'lecture-seule') {
    if (parNom(o.outil, LECTURE_SEULE, LECTURE_SEULE_PREFIXES) || (o.outil === 'Bash' && PUSH.test(o.commande ?? '')))
      return { refuser: `Lecture seule : ${o.outil === 'Bash' ? 'git push' : o.outil} est refusé pour le Veilleur.` }
  }
  if (o.cle === 'maintenance' && o.outil === 'Bash' && DESTRUCTIF.test(o.commande ?? '')) return { avertir: 'Maintenance : commande destructrice, vérifie avant de continuer.' }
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

export const estAccordPublication = (message: string): boolean => /\bok\s+publie\b/.test(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, ' '))
