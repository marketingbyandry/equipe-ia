import { normaliser } from './equipe'
import type { Liberte } from './fiche'

const RANG: Record<Liberte, number> = { autonome: 0, 'demande-d-abord': 1, 'lecture-seule': 2 }
export const plusStricte = (a: Liberte, b: Liberte): Liberte => (RANG[b] > RANG[a] ? b : a)

export type Decision = { refuser?: string; avertir?: string }

export const REFUS_PUBLICATION = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou écris « ok publie »'

const PUBLICATION = ['mcp__buffer__create_post', 'mcp__buffer__edit_post', 'mcp__claude_ai_HubSpot__manage_social_posts', 'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post']
const PUBLICATION_PREFIXES = ['mcp__plugin_small-business_tiktok__', 'mcp__claude_ai_Arcads__arcads_publish_']

const LECTURE_SEULE = [
  ...['send_message', 'reply', 'forward', 'create_draft'].map((n) => `mcp__claude_ai_Gmail__${n}`),
  ...['create_post', 'edit_post', 'delete_post'].map((n) => `mcp__buffer__${n}`),
]
const LECTURE_SEULE_PREFIXES = ['mcp__claude_ai_HubSpot__manage_']

const DESTRUCTIF = /\brm\s+-rf\b|\bgit\s+reset\s+--hard\b|\bgit\s+push\s+(?:.*\s)?(?:--force\b|-f\b)|\blaunchctl\s+(?:unload|bootout)\b|\bsudo\s/

const parNom = (outil: string, noms: string[], prefixes: string[]) => noms.includes(outil) || prefixes.some((p) => outil.startsWith(p))

export const estPublication = (outil: string): boolean => parNom(outil, PUBLICATION, PUBLICATION_PREFIXES)

export function decider(o: { liberte: Liberte | null; cle: string | null; outil: string; commande?: string; autorisationPublication: boolean }): Decision {
  if (o.liberte === 'demande-d-abord' && estPublication(o.outil) && !o.autorisationPublication) return { refuser: REFUS_PUBLICATION }
  if (o.liberte === 'lecture-seule') {
    if (parNom(o.outil, LECTURE_SEULE, LECTURE_SEULE_PREFIXES) || (o.outil === 'Bash' && /\bgit\s+push\b/.test(o.commande ?? '')))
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
