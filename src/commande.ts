import { EMPLOYES } from './equipe'
import { boite, outilOffert } from './filtrage'

export const MAX_APPELS = 3
export const REFUS_NON_IDENTIFIE = 'Sous-agent non identifié pendant un appel à demander_a : refusé par prudence (il ne reçoit pas la liberté du titulaire).'
export const REFUS_LIMITE = `demander_a : ${MAX_APPELS} appels par message atteints, finalise toi-même.`

// Refus (texte pour le modèle) d'un appel à demander_a, ou null s'il est permis ; la limite par message se contrôle ailleurs, en même temps qu'elle se consomme.
export function verifierAppel(o: { appelant: string | null; employe: unknown; demande: unknown; enSousAgent: boolean }): string | null {
  if (o.enSousAgent) return 'demander_a est refusé dans un sous-agent : un seul niveau de commande interne.'
  if (o.appelant === null) return 'demander_a : aucun employé en place pour faire la demande.'
  if (typeof o.employe !== 'string' || !EMPLOYES.some((e) => e.cle === o.employe)) return `demander_a : employé inconnu (clés permises : ${EMPLOYES.map((e) => e.cle).join(', ')}).`
  if (o.employe === o.appelant) return "demander_a : tu ne peux pas t'appeler toi-même."
  if (typeof o.demande !== 'string' || o.demande.trim() === '') return 'demander_a : la demande est vide.'
  return null
}

export const ligneRendu = (o: { date: string; projet: string; demandeur: string; demande: string; livrables: string[] }): string =>
  `- ${o.date} · ${o.projet} · rendu pour ${o.demandeur} : ${o.demande}${o.livrables.length > 0 ? ' · ' + o.livrables.join(', ') : ''}`

// Outils natifs de l'appelé ; ni Agent (un seul niveau) ni demander_a.
export const NATIFS_APPELE = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch', 'WebFetch', 'Skill']

// Natifs + outils MCP de sa boîte (socle compris) parmi `noms`, ceux que le moteur liste maintenant.
export const outilsAppele = (outilsFiche: readonly string[], noms: readonly string[]): string[] => [
  ...NATIFS_APPELE,
  ...noms.filter((n) => n.startsWith('mcp__') && !n.startsWith('mcp__equipe-ia__') && outilOffert(n, boite(outilsFiche, []))),
]

// Invite système du type d'agent : la section de réveil, puis les consignes (CLAUDE.md n'est pas chargé : la langue et le ton sont rappelés ici).
export const promptSysteme = (section: string): string =>
  `${section}\n\n---\nTu es appelé par un collègue pour un rendu : produis-le, puis réponds avec son texte final (liens et chemins des livrables inclus). N'appelle pas demander_a. Réponds en français, tutoie Antoine, sans emoji.`

export const promptAppele = (o: { demandeur: string; demande: string; contexte: string }): string =>
  `${o.demandeur} te demande un rendu${o.contexte !== '' ? ` (contexte : ${o.contexte})` : ''} :\n${o.demande}`
