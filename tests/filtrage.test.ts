import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { PIED_LISTE, agentOffert, boite, empruntsValides, filtrerInstructionsMcp, filtrerListeSkills, outilOffert } from '../src/filtrage'

const b = boite(['superpowers:*', 'firecrawl', 'mcp__scrapling__*', 'Fireflies', 'Zoho Desk', 'Gmail en lecture', 'subagent-driven-development'], ['dev-builder', 'architect', 'Plan'])

test('outil natif : toujours offert, même hors boîte', () => {
  for (const n of ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch', 'Skill', 'Agent']) expect(outilOffert(n, b)).toBe(true)
})

test('MCP : motif mcp__x__*, nom exact, socle (demander_a et claude-mem)', () => {
  expect(outilOffert('mcp__scrapling__fetch', b)).toBe(true)
  expect(outilOffert('mcp__scraplingx__fetch', b)).toBe(false)
  expect(outilOffert('mcp__equipe-ia__demander_a', b)).toBe(true)
  expect(outilOffert('mcp__plugin_claude-mem_mcp-search__search', b)).toBe(true)
  expect(outilOffert('mcp__buffer__create_post', b)).toBe(false)
  expect(outilOffert('mcp__buffer__create_post', boite(['mcp__buffer__create_post'], []))).toBe(true)
})

test('libellé de connecteur : nom du serveur (Fireflies, Zoho Desk), table pour les libellés longs (Gmail en lecture)', () => {
  expect(outilOffert('mcp__plugin_product-management_fireflies__get_transcript', b)).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_zoho-desk__list_tickets', b)).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_zoho-crm__list', b)).toBe(false)
  expect(outilOffert('mcp__claude_ai_Gmail__search_threads', b)).toBe(true)
  expect(outilOffert('mcp__claude_ai_Gmail__reply', b)).toBe(false)
})

test('une boîte vide n offre que le socle et les natifs', () => {
  expect(outilOffert('mcp__scrapling__fetch', boite([], []))).toBe(false)
  expect(outilOffert('Bash', boite([], []))).toBe(true)
})

test('agents : nom exact (insensible à la casse), préfixe de plugin facultatif, general-purpose du socle', () => {
  expect(agentOffert('dev-builder', b)).toBe(true)
  expect(agentOffert('everything-claude-code:architect', b)).toBe(true)
  expect(agentOffert('plan', b)).toBe(true)
  expect(agentOffert('general-purpose', b)).toBe(true)
  expect(agentOffert('Reality Checker', b)).toBe(false)
  expect(agentOffert('equipe-ia:builder', b)).toBe(false)
})

const LISTE = [
  '- agent-desktop: Opère le bureau.\nSuite de la description.',
  '- firecrawl: Scrape le web.',
  '- superpowers:brainstorming: Idées.',
  '- cap: Cap du jour.',
  '- subagent: pas offert.',
  '- init',
  '- superpowers:subagent-driven-development: Sous-agents.',
].join('\n')

test('skill_listing : garde les lignes offertes (et leur suite), retire les autres', () => {
  expect(filtrerListeSkills(LISTE, b)).toBe('- firecrawl: Scrape le web.\n- superpowers:brainstorming: Idées.\n- cap: Cap du jour.\n- superpowers:subagent-driven-development: Sous-agents.' + PIED_LISTE)
})

test('skill_listing : rien d offert -> null ; entête avant la première ligne conservé', () => {
  expect(filtrerListeSkills('- zzz: x', boite([], []))).toBeNull()
  expect(filtrerListeSkills('Skills :\n- cap: Cap.\n- zzz: x', boite([], []))).toBe('Skills :\n- cap: Cap.' + PIED_LISTE)
})

test('skill_listing : pied de liste seulement quand des skills sont retirés ; il pointe vers trouve et le nom exact', () => {
  expect(filtrerListeSkills('- cap: Cap.', boite([], []))).toBe('- cap: Cap.')
  expect(PIED_LISTE).toContain('equipe-ia:trouve')
  expect(PIED_LISTE).toContain('nom exact')
})

test('libellés de la table : Mailchimp, Apollo, Monday, Intercom en lecture', () => {
  expect(outilOffert('mcp__plugin_small-business_intuit-mailchimp__list', boite(['Mailchimp'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_apollo-io__x', boite(['Apollo'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_small-business_monday-com__x', boite(['Monday'], []))).toBe(true)
  expect(outilOffert('mcp__plugin_product-management_intercom__x', boite(['Intercom en lecture'], []))).toBe(true)
})

test('emprunts : la lecture passe, l écriture, l envoi, la publication et la dépense sont ignorés', () => {
  const ok = ['mcp__claude_ai_Figma__get_*', 'mcp__claude_ai_Figma__get_screenshot', 'mcp__analytics-mcp__run_report', 'mcp__claude_ai_ElevenLabs__get_*', 'mcp__artlist__get_*', 'mcp__x__search_pages']
  const mal = ['mcp__claude_ai_Posthog__exec', 'mcp__x__create_page', 'mcp__x__update_file', 'mcp__x__delete_*', 'mcp__claude_ai_Gmail__send_message', 'mcp__buffer__publish_post', 'mcp__x__graphql', 'mcp__x__run_sql', 'mcp__x__manage_crm_objects', 'mcp__x__edit_post', 'mcp__x__write_file', 'mcp__x__remove_tag', 'mcp__x__move_item', 'mcp__x__generate_image', 'mcp__x__submit_form', 'mcp__claude_ai_ElevenLabs__*', 'mcp__claude_ai_Arcads__arcads_publish_tiktok', 'mcp__claude_ai_Raylight__apply_edits', 'mcp__raylight__critique_film', 'mcp__artlist__download_track', 'mcp__claude_ai_Arcads__arcads_search_creators', 'mcp__plugin_vercel_vercel__get_access_to_vercel_url', 'mcp__x__*', 'Gmail', 'vercel:deploy', 'ig-*', 'superpowers:code-review']
  expect(empruntsValides([...ok, ...mal])).toEqual({ valides: ok, ignores: mal })
})

test('emprunts valides : offerts en plus de la boîte', () => {
  const b = boite(['firecrawl'], [], empruntsValides(['mcp__claude_ai_Figma__get_*', 'mcp__claude_ai_Figma__use_figma_update']).valides)
  expect(outilOffert('mcp__claude_ai_Figma__get_design_context', b)).toBe(true)
  expect(outilOffert('mcp__claude_ai_Figma__use_figma', b)).toBe(false)
})

test('emprunts : la casse et l étoile ne contournent pas la lecture', () => {
  const mal = ['mcp__claude_ai_Gmail__SEND_MESSAGE', 'mcp__claude_ai_Gmail__s*', 'mcp__claude_ai_Gmail__Reply', 'mcp__x__g*', 'mcp__x__*_message', 'mcp__x__get*', 'mcp__x__get_*_send', 'mcp__x__GET_CREATE_*']
  expect(empruntsValides(mal)).toEqual({ valides: [], ignores: mal })
  expect(empruntsValides(['mcp__x__get_*', 'mcp__x__list_pages*', 'mcp__x__read_file_content']).ignores).toEqual([])
  expect(outilOffert('mcp__claude_ai_Gmail__send_message', boite([], [], ['mcp__claude_ai_Gmail__SEND_MESSAGE']))).toBe(false)
})

test('socle : general-purpose, Explore et Plan toujours offerts', () => {
  for (const a of ['general-purpose', 'Explore', 'Plan']) expect(agentOffert(a, boite([], []))).toBe(true)
})

test('socle : quality-reviewer et les skills de débogage et de relecture toujours offerts', () => {
  const b = boite([], [])
  expect(agentOffert('quality-reviewer', b)).toBe(true)
  const liste = '- superpowers:systematic-debugging: d.\n- superpowers:requesting-code-review: r.\n- zzz: x'
  expect(filtrerListeSkills(liste, b)).toBe('- superpowers:systematic-debugging: d.\n- superpowers:requesting-code-review: r.' + PIED_LISTE)
})

test('socle : quality-reviewer offert quel que soit le titulaire (une boîte par employé)', () => {
  for (const e of EMPLOYES) expect(agentOffert('quality-reviewer', boite([`outil-${e.cle}`], [`agent-${e.cle}`]))).toBe(true)
})

const INSTR = '# MCP Server Instructions\n\n## buffer\nBuffer MCP Server.\n\n## Recommended Workflow\n1. `get_account`\n\n## claude.ai Posthog\nexec couvre tout.\n\n## plugin:small-business:shopify\nShopify.\n\n## scrapling\nFetch.'

test('mcp_instructions : seuls les serveurs avec un outil offert restent, les sous-titres suivent leur serveur', () => {
  const r = filtrerInstructionsMcp(INSTR, boite(['mcp__scrapling__*', 'PostHog'], []))
  expect(r).toBe('# MCP Server Instructions\n\n## claude.ai Posthog\nexec couvre tout.\n\n## scrapling\nFetch.')
  expect(filtrerInstructionsMcp(INSTR, boite(['mcp__plugin_small-business_shopify__get_products'], []))).toContain('## plugin:small-business:shopify')
})

test('mcp_instructions : rien d offert -> null ; sans entête de serveur -> texte inchangé', () => {
  expect(filtrerInstructionsMcp(INSTR, boite([], []))).toBeNull()
  expect(filtrerInstructionsMcp('texte libre', boite([], []))).toBe('texte libre')
})

test('mcp_instructions : un titre « ## Usage » reste avec son serveur gardé', () => {
  const t = '## scrapling\nFetch.\n\n## Usage\nA.\n\n## buffer\nB.'
  expect(filtrerInstructionsMcp(t, boite(['mcp__scrapling__*'], []))).toBe('## scrapling\nFetch.\n\n## Usage\nA.')
})
