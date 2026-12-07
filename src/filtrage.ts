// Filtrage de la session principale : socle commun ∪ boîte du titulaire (note « attribution des outils v2 », règle : un outil, un propriétaire).
// Un outil natif (nom sans `mcp__`) n'est jamais filtré ; les skills et agents du socle viennent de la même note.
import { estDepense, estPublication } from './liberte'

export interface Boite {
  outils: string[]
  agents: string[]
}

export const SOCLE: Boite = {
  outils: ['superpowers:brainstorming', 'superpowers:writing-plans', 'superpowers:verification-before-completion', 'claude-mem:mem-search', 'cap', 'mcp__plugin_claude-mem_mcp-search__*', 'mcp__equipe-ia__*'],
  agents: ['general-purpose'],
}

// Libellés de la note qui ne sont ni un nom de skill ni un nom de serveur : motifs exacts (la note précise entre parenthèses les outils, que le parseur retire).
const LIBELLES: Record<string, string[]> = {
  'Gmail en lecture': ['mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Gmail__get_thread'],
  'HubSpot CRM': ['mcp__claude_ai_HubSpot__search_crm_objects', 'mcp__claude_ai_HubSpot__manage_crm_objects', 'mcp__claude_ai_HubSpot__manage_campaign_objects', 'mcp__claude_ai_HubSpot__manage_marketing_email'],
  'HubSpot social': ['mcp__claude_ai_HubSpot__manage_social_posts', 'mcp__claude_ai_HubSpot__read_social_posts'],
  'HubSpot conversations': ['mcp__claude_ai_HubSpot__search_conversations'],
  'Notion pages': ['mcp__notion__notion-create-pages', 'mcp__notion__notion-update-page', 'mcp__notion__notion-fetch', 'mcp__notion__notion-search'],
  'publication Arcads': ['mcp__claude_ai_Arcads__arcads_publish_*', 'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post'],
  'Google Calendar': ['mcp__claude_ai_Google_Calendar__*'],
  'Intercom en lecture': ['mcp__plugin_product-management_intercom__*'],
  Mailchimp: ['mcp__plugin_small-business_intuit-mailchimp__*'],
  Apollo: ['mcp__plugin_small-business_apollo-io__*'],
  Monday: ['mcp__plugin_small-business_monday-com__*'],
  PostHog: ['mcp__claude_ai_Posthog__*'],
}

const bas = (s: string) => s.toLowerCase()
const motif = (m: string, nom: string): boolean => (m.endsWith('*') ? bas(nom).startsWith(bas(m).slice(0, -1)) : bas(nom) === bas(m))
const slug = (s: string) => bas(s).replace(/[\s_]+/g, '-')
// `claude_ai_Gmail` -> gmail ; `plugin_small-business_zoho-desk` -> zoho-desk.
const serveur = (outil: string) => slug((outil.split('__')[1] ?? '').replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, ''))

export const boite = (outils: readonly string[], agents: readonly string[], emprunts: readonly string[] = []): Boite => ({ outils: [...SOCLE.outils, ...outils, ...emprunts], agents: [...SOCLE.agents, ...agents] })

const ECRITURE = /graphql|sql|create|update|delete|send|publish|edit|manage|write|remove|move|generate|submit|exec/i

// Un emprunt (outil d'un autre employé, utilisé sans demander_a) n'est admis qu'en lecture : un motif d'écriture, de publication, de dépense, un `*` seul en queue (il couvrirait de l'écriture) ou un libellé de connecteur est ignoré.
export function empruntsValides(emprunts: readonly string[]): { valides: string[]; ignores: string[] } {
  const valides: string[] = []
  const ignores: string[] = []
  for (const e of emprunts) {
    const queue = e.split('__').slice(2).join('__')
    const lecture = e.startsWith('mcp__') ? queue !== '' && !queue.startsWith('*') && !ECRITURE.test(queue) && !estPublication(e) && !estDepense(e) : /^[a-z0-9][a-z0-9:_*-]*$/.test(e)
    ;(lecture ? valides : ignores).push(e)
  }
  return { valides, ignores }
}

// Un nom sans `:` ni `*` désigne aussi `<plugin>:<nom>` (la note écrit `architect` pour `everything-claude-code:architect`).
const nomOuPlugin = (entree: string, nom: string): boolean => motif(entree, nom) || (!/[:*]/.test(entree) && bas(nom).endsWith(':' + bas(entree)))

export function outilOffert(outil: string, b: Boite): boolean {
  if (!outil.startsWith('mcp__')) return true
  return b.outils.some((e) => (e.startsWith('mcp__') ? motif(e, outil) : (LIBELLES[e] ?? []).some((m) => motif(m, outil)) || slug(e) === serveur(outil)))
}

export const agentOffert = (agent: string, b: Boite): boolean => !agent.startsWith('equipe-ia:') && b.agents.some((e) => nomOuPlugin(e, agent))

const skillOffert = (nom: string, b: Boite): boolean => b.outils.some((e) => !e.startsWith('mcp__') && nomOuPlugin(e, nom))

// Lignes `- nom: description` (la suite d'une description reste avec sa ligne) ; null si plus rien n'est offert.
export function filtrerListeSkills(texte: string, b: Boite): string | null {
  const blocs: { nom: string | null; lignes: string[] }[] = [{ nom: null, lignes: [] }]
  for (const l of texte.split('\n')) {
    const m = /^- (.+?)(?:: |$)/.exec(l)
    if (m) blocs.push({ nom: m[1]!, lignes: [l] })
    else blocs.at(-1)!.lignes.push(l)
  }
  const gardes = blocs.filter((x) => x.nom === null || skillOffert(x.nom, b))
  if (!gardes.some((x) => x.nom !== null)) return null
  return gardes.flatMap((x) => x.lignes).join('\n')
}
