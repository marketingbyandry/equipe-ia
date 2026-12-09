// Filtrage de la session principale : socle commun ∪ boîte du titulaire (note « attribution des outils v2 », règle : un outil, un propriétaire).
// Un outil natif (nom sans `mcp__`) n'est jamais filtré ; les skills et agents du socle viennent de la même note.
import { MCP_ECRITURE, estDepense, estEnvoi, estPublication } from './liberte'

export interface Boite {
  outils: string[]
  agents: string[]
}

export const SOCLE: Boite = {
  outils: ['superpowers:brainstorming', 'superpowers:writing-plans', 'superpowers:verification-before-completion', 'superpowers:systematic-debugging', 'superpowers:requesting-code-review', 'claude-mem:mem-search', 'cap', 'equipe-ia:trouve', 'mcp__plugin_claude-mem_mcp-search__*', 'mcp__equipe-ia__*'],
  agents: ['general-purpose', 'Explore', 'Plan', 'quality-reviewer'],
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
// Un nom d'outil MCP est sensible à la casse (`SEND_MESSAGE` n'est pas `send_message`) ; skills et agents non.
const motif = (m: string, nom: string): boolean => {
  const [a, b] = m.startsWith('mcp__') ? [nom, m] : [bas(nom), bas(m)]
  return b.endsWith('*') ? a.startsWith(b.slice(0, -1)) : a === b
}
const slug = (s: string) => bas(s).replace(/[\s_]+/g, '-')
// `claude_ai_Gmail` -> gmail ; `plugin_small-business_zoho-desk` -> zoho-desk.
const serveur = (outil: string) => slug((outil.split('__')[1] ?? '').replace(/^claude_ai_/, '').replace(/^plugin_[^_]+_/, ''))

// Union de deux boîtes (élargissement en cours de session : rien n'est retiré, aucun doublon).
export const unir = (a: Boite, b: Boite): Boite => ({ outils: [...new Set([...a.outils, ...b.outils])], agents: [...new Set([...a.agents, ...b.agents])] })
export const memeBoite = (a: Boite | null, b: Boite | null): boolean => JSON.stringify(a) === JSON.stringify(b)

export const boite = (outils: readonly string[], agents: readonly string[], emprunts: readonly string[] = []): Boite => ({ outils: [...SOCLE.outils, ...outils, ...emprunts], agents: [...SOCLE.agents, ...agents] })

// Un emprunt (outil d'un autre employé, utilisé sans demander_a) n'est admis qu'en lecture : un motif d'écriture, de publication, de dépense, un `*` qui ne suit pas un préfixe de lecture, un libellé de connecteur ou un skill (il agirait avec la liberté de l'emprunteur) est ignoré : seuls les outils MCP de lecture s'empruntent.
export function empruntsValides(emprunts: readonly string[]): { valides: string[]; ignores: string[] } {
  const valides: string[] = []
  const ignores: string[] = []
  for (const e of emprunts) {
    const queue = e.split('__').slice(2).join('__').toLowerCase()
    // Une étoile n'est admise qu'en fin de nom, après un préfixe de lecture complet (`get_*`, `list_pages*`).
    const etoileSure = !queue.includes('*') || /^(get|list|read|view|search)_[^*]*\*?$/.test(queue)
    const lecture = e.startsWith('mcp__') ? queue !== '' && etoileSure && !MCP_ECRITURE.test(queue) && !estEnvoi(e.toLowerCase()) && !estPublication(e) && !estDepense(e) : false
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
// Banc du 09/12 : sans ce pied, le modèle prenait la liste réduite pour la liste complète et refusait d'appeler un skill absent, même cité par CLAUDE.md.
export const PIED_LISTE =
  "\n\n(Liste réduite à la boîte de l'employé actif : plus de 370 autres skills existent en réserve. Pour une tâche de métier précise (animation, design, SEO, contenu, données, stratégie, finance…), charge d'abord le skill equipe-ia:trouve pour vérifier s'il existe un skill plus spécialisé que ceux d'ici : un skill générique (patterns, brainstorming, TDD) ne suffit pas. Idem si un skill cité ailleurs manque ici. Tout skill se charge par son nom exact avec l'outil Skill, même absent de cette liste.)"

export function filtrerListeSkills(texte: string, b: Boite): string | null {
  const blocs: { nom: string | null; lignes: string[] }[] = [{ nom: null, lignes: [] }]
  for (const l of texte.split('\n')) {
    const m = /^- (.+?)(?:: |$)/.exec(l)
    if (m) blocs.push({ nom: m[1]!, lignes: [l] })
    else blocs.at(-1)!.lignes.push(l)
  }
  const gardes = blocs.filter((x) => x.nom === null || skillOffert(x.nom, b))
  if (!gardes.some((x) => x.nom !== null)) return null
  const texteGarde = gardes.flatMap((x) => x.lignes).join('\n')
  return gardes.length < blocs.length ? texteGarde + PIED_LISTE : texteGarde
}

// Un serveur reste si une entrée de la boîte vise l'un de ses outils (motif, libellé ou nom de serveur) ; son nom d'outil MCP est le nom d'affichage sans caractère hors [a-zA-Z0-9_-].
const serveurOffert = (nom: string, b: Boite): boolean => {
  const prefixe = `mcp__${nom.replace(/[^a-zA-Z0-9_-]/g, '_')}__`.toLowerCase()
  return b.outils.some((e) => (e.startsWith('mcp__') ? [e] : (LIBELLES[e] ?? [])).some((m) => m.toLowerCase().startsWith(prefixe)) || (!e.startsWith('mcp__') && slug(e) === serveur(prefixe + 'x')))
}

// Blocs `## serveur` des instructions MCP (les sous-titres `## Mot Mot` restent avec leur serveur) ; null si plus rien n'est offert.
// shortcut: un sous-titre en minuscules sans espace (`## usage`) serait pris pour un serveur, à revoir si une instruction en porte un.
export function filtrerInstructionsMcp(texte: string, b: Boite): string | null {
  const blocs: { nom: string | null; lignes: string[] }[] = [{ nom: null, lignes: [] }]
  for (const l of texte.split('\n')) {
    const m = /^## (claude\.ai .+|plugin:\S+|[a-z][a-z0-9_.-]*)$/.exec(l)
    if (m) blocs.push({ nom: m[1]!, lignes: [l] })
    else blocs.at(-1)!.lignes.push(l)
  }
  if (blocs.length === 1) return texte
  const gardes = blocs.filter((x) => x.nom === null || serveurOffert(x.nom, b))
  if (!gardes.some((x) => x.nom !== null)) return null
  return gardes.length === blocs.length ? texte : gardes.flatMap((x) => x.lignes).join('\n').trimEnd()
}
