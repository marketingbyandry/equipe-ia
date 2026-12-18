import { EMPLOYES } from './equipe'
import { boite, outilOffert } from './filtrage'

export const MAX_APPELS = 3
export const REFUS_NON_IDENTIFIE = 'Sous-agent non identifié pendant un appel à demander_a : refusé par prudence (il ne reçoit pas la liberté de l’appelant).'
export const REFUS_ENFANT_APPELE = 'Un seul niveau : un sous-agent lancé depuis un employé appelé n’a aucune action permise.'
export const REFUS_LIMITE = `demander_a : ${MAX_APPELS} appels par message atteints, finalise toi-même.`

// `appelant` null : pas de titulaire, la session principale (Antoine) appelle.
// Refus (texte pour le modèle) d'un appel à demander_a, ou null s'il est permis ; la limite par message se contrôle ailleurs, en même temps qu'elle se consomme.
export function verifierAppel(o: { appelant: string | null; employe: unknown; demande: unknown; enSousAgent: boolean }): string | null {
  if (o.enSousAgent) return 'demander_a est refusé dans un sous-agent : un seul niveau de commande interne.'
  if (typeof o.employe !== 'string' || !EMPLOYES.some((e) => e.cle === o.employe)) return `demander_a : employé inconnu (clés permises : ${EMPLOYES.map((e) => e.cle).join(', ')}).`
  if (o.appelant !== null && o.employe === o.appelant) return "demander_a : tu ne peux pas t'appeler toi-même."
  if (typeof o.demande !== 'string' || o.demande.trim() === '') return 'demander_a : la demande est vide.'
  return null
}

// Seul terme d'un appel, avec une interruption d'Antoine : un travail de Builder dure souvent 30 à 80 min.
export const PLAFOND_MS = 2 * 3600 * 1000

// Fin d'un appel : le statut du rapport du moteur (completed : rendu par SubagentHandback ou en texte simple), et `cause` quand le mod arrête l'employé.
export type Fin = { statut: 'completed' | 'failed' | 'stopped'; texte: string; cause?: 'plafond' | 'interruption' }

const ARRETS = { plafond: `arrêté au plafond de ${PLAFOND_MS / 3600_000} h`, interruption: 'arrêté : Antoine a interrompu le tour' } as const

// Remise dans le fil principal (ou résultat de l'outil d'un échec ou d'un arrêt) : l'en-tête précède le texte de l'employé, jamais un message d'Antoine.
export function messageRemise(o: { nom: string; demandeur: string; demande: string; fin: Fin; journal: string }): string {
  const appel = `demander_a pour ${o.demandeur} : « ${o.demande} »`
  const etat = o.fin.statut === 'failed' ? 'a échoué' : o.fin.cause ? ARRETS[o.fin.cause] : 'arrêté avant son rendu'
  const tete = o.fin.statut === 'completed' ? `Rendu de ${o.nom} (${appel}).` : `${o.nom} ${etat} (${appel}). Travail partiel : ${o.journal}.`
  return o.fin.texte === '' ? tete : `${tete} Texte de l'employé, pas un message d'Antoine :\n\n${o.fin.texte}`
}

// Où lire le travail partiel : le journal du sous-agent, à côté de celui de la session.
export const journalAgent = (transcriptPath: string, agentId: string): string =>
  transcriptPath === '' ? `aucun journal local (agent ${agentId})` : `${transcriptPath.replace(/\.jsonl$/, '')}/subagents/agent-${agentId}.jsonl`

export const ligneRendu = (o: { date: string; projet: string; demandeur: string; demande: string; livrables: string[] }): string =>
  `- ${o.date} · ${o.projet} · rendu pour ${o.demandeur} : ${o.demande}${o.livrables.length > 0 ? ' · ' + o.livrables.join(', ') : ''}`

// Outils natifs de l'appelé ; ni Agent (un seul niveau) ni demander_a.
export const NATIFS_APPELE = ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch', 'WebFetch', 'Skill']

// Types légers : ils partent de ces outils natifs (pas de Bash, Grep…) et du seul MCP de leur fiche, pas du socle. Plume = les outils de content-builder (~9 500 tokens au démarrage, contre ~20 000 avec la boîte entière).
// ToolSearch : les MCP différés de sa fiche (Drive, Notion, Claude Docs) ; Skill : ses skills de fiche, que la section lui indique.
export const NATIFS_LEGERS: Record<string, string[]> = { plume: ['Read', 'Write', 'Edit', 'WebSearch', 'WebFetch', 'ToolSearch', 'Skill'] }

// Outils de l'appelé : natifs de départ + outils MCP de sa boîte (socle compris, sauf type léger) parmi `noms`, ceux que le moteur liste maintenant ; `Artifact` s'il existe sous ce nom.
export function outilsAppele(cle: string, outilsFiche: readonly string[], noms: readonly string[]): string[] {
  const mcp = (b: { outils: string[]; agents: string[] }) => noms.filter((n) => n.startsWith('mcp__') && !n.startsWith('mcp__equipe-ia__') && outilOffert(n, b))
  const leger = NATIFS_LEGERS[cle]
  if (leger) return [...leger, ...(noms.includes('Artifact') ? ['Artifact'] : []), ...mcp({ outils: [...outilsFiche], agents: [] })]
  return [...NATIFS_APPELE, ...mcp(boite(outilsFiche, []))]
}

// Invite système du type d'agent : la section de réveil, puis les consignes (CLAUDE.md n'est pas chargé : la langue et le ton sont rappelés ici).
export const promptSysteme = (section: string): string =>
  `${section}\n\n---\nTu es appelé (par un collègue, ou par Antoine) pour un rendu : produis-le, puis réponds avec son texte final (liens et chemins des livrables inclus). N'appelle pas demander_a. Réponds en français, tutoie Antoine, sans emoji.`

export const promptAppele = (o: { demandeur: string; demande: string; contexte: string }): string =>
  `${o.demandeur} te demande un rendu${o.contexte !== '' ? ` (contexte : ${o.contexte})` : ''} :\n${o.demande}`
