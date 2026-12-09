import { expect, test } from 'claude-code/testing'
import { PIED_LISTE } from '../src/filtrage'
import { EMPLOYES } from '../src/equipe'
import { brancher, demarrer, dire, fiche, note } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const LISTE = '- cap: Cap.\n- firecrawl: Scrape.\n- vercel:deploy: Déploie.\n- impeccable: Design.'
const PROVIDER = { plugin: 'x', tier: 'core' } as const
const offre = async ($: any, tool: string, agentId?: string) => (await $.tool.offer({ tool, provider: PROVIDER, for: 'list', ...(agentId ? { agentId } : {}) })).isOffered
const agentOffert = async ($: any, agent: string) => (await $.agent.offer({ agent, description: '', source: 'built-in', provider: PROVIDER })).isOffered
const skills = async ($: any) => (await $.prompt.attachment({ type: 'skill_listing', text: LISTE, origin: { kind: 'engine' } })).text

const avecOutils = (m: any, cle: string, outils: string, agents = '[]', emprunts = '[]') => {
  const e = EMPLOYES.find((x) => x.cle === cle)!
  m.disque[note(e.nom)] = fiche(e).replace(`outils: [outil-${cle}]`, `outils: [${outils}]\nagents: ${agents}\nemprunts: ${emprunts}`)
}

async function demarrerFiltre($: any, on: any, filtrage = true) {
  const m = brancher(on)
  if (filtrage) m.store.set('filtrage', true)
  avecOutils(m, 'builder', '"vercel:*", "mcp__plugin_vercel_vercel__*"', '[dev-builder]')
  avecOutils(m, 'veilleur', 'firecrawl, "mcp__scrapling__*"', '[web-fetch]')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  return m
}

const INSTR = '## scrapling\nFetch.\n\n## plugin_vercel\nVercel.\n\n## plugin:vercel:vercel\nDeploie.'
const instructions = async ($: any, agentId?: string) => (await $.prompt.attachment({ type: 'mcp_instructions_delta', text: INSTR, origin: { kind: 'engine' }, ...(agentId ? { agentId } : {}) })).text

test('instructions MCP : filtrées pour la session principale après réveil, intactes avant et pour un sous-agent', async ($, on) => {
  await demarrerFiltre($, on)
  expect(await instructions($)).toBe(INSTR)
  await dire($, '@builder go')
  expect(await instructions($)).toBe('## plugin:vercel:vercel\nDeploie.')
  expect(await instructions($, 'sub1')).toBe(INSTR)
})

test('réglage non : rien n est filtré après le réveil', async ($, on) => {
  const m0 = await demarrerFiltre($, on, false)
  m0.store.set('filtrage', false)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await skills($)).toBe(LISTE)
})

test('oui : avant tout réveil, tout est offert ; après, socle ∪ boîte du titulaire', async ($, on) => {
  await demarrerFiltre($, on)
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__plugin_vercel_vercel__deploy')).toBe(true)
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  expect(await offre($, 'mcp__equipe-ia__demander_a')).toBe(true)
  expect(await offre($, 'mcp__plugin_claude-mem_mcp-search__search')).toBe(true)
  for (const n of ['Read', 'Grep', 'Glob', 'Edit', 'Write', 'Bash', 'ToolSearch', 'WebSearch', 'Skill', 'Agent']) expect(await offre($, n)).toBe(true)
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  expect(await agentOffert($, 'dev-builder')).toBe(true)
  expect(await agentOffert($, 'web-fetch')).toBe(false)
  expect(await agentOffert($, 'general-purpose')).toBe(true)
})

test('le filtre ne s applique pas aux sous-agents (leurs outils viennent de leur type)', async ($, on) => {
  await demarrerFiltre($, on)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch', 'ag1')).toBe(true)
})

test('les types equipe-ia:* sont cachés du modèle, filtre ou pas', async ($, on) => {
  await demarrerFiltre($, on, false)
  expect(await agentOffert($, 'equipe-ia:builder')).toBe(false)
  expect(await agentOffert($, 'quality-reviewer')).toBe(true)
})

test('élargissement : un autre titulaire ajoute sa boîte sans rien retirer ; la compaction recalcule sur le seul titulaire', async ($, on) => {
  await demarrerFiltre($, on)
  await dire($, '@builder go')
  await dire($, '@veilleur veille')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await offre($, 'mcp__plugin_vercel_vercel__deploy')).toBe(true)
  expect(await skills($)).toBe('- cap: Cap.\n- firecrawl: Scrape.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  expect(await agentOffert($, 'dev-builder')).toBe(true)
  expect(await agentOffert($, 'web-fetch')).toBe(true)
  await $.session.compact({ trigger: 'manual', messages: [] })
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await offre($, 'mcp__plugin_vercel_vercel__deploy')).toBe(false)
  expect(await skills($)).toBe('- cap: Cap.\n- firecrawl: Scrape.' + PIED_LISTE)
})

test('premier message sans titulaire : socle ∪ boîte du Chef, puis la boîte d un employé réveillé s ajoute', async ($, on) => {
  const m = await demarrerFiltre($, on)
  avecOutils(m, 'chef', 'impeccable')
  await dire($, 'bonjour, une question rapide')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  expect(await skills($)).toBe('- cap: Cap.\n- impeccable: Design.' + PIED_LISTE)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__plugin_vercel_vercel__deploy')).toBe(true)
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.\n- impeccable: Design.' + PIED_LISTE)
})

test('trouve reste dans le socle : la réserve de skills est toujours atteignable', async ($, on) => {
  await demarrerFiltre($, on)
  await dire($, '@builder go')
  const t = (await $.prompt.attachment({ type: 'skill_listing', text: '- equipe-ia:trouve: Trouve.\n- firecrawl: Scrape.', origin: { kind: 'engine' } })).text
  expect(t).toBe('- equipe-ia:trouve: Trouve.' + PIED_LISTE)
})

test('défaut oui : sans réglage enregistré, le filtrage s applique', async ($, on) => {
  const m = brancher(on)
  avecOutils(m, 'builder', '"vercel:*"')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
})

test('bascule de l interrupteur : la liste est recalculée tout de suite (le moteur la garde figée jusqu au prochain envoi ou à la compaction)', async ($, on) => {
  const m = await demarrerFiltre($, on)
  await dire($, '@builder go')
  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'filtrage' }))?.props.label).toBe('Filtrage : oui (au prochain envoi ou à la compaction)')
  await ui.press({ key: 'filtrage' })
  expect((await ui.find({ key: 'filtrage' }))?.props.label).toBe('Filtrage : non (au prochain envoi ou à la compaction)')
  expect(m.store.get('filtrage')).toBe(false)
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  await ui.press({ key: 'filtrage' })
  expect(m.store.get('filtrage')).toBe(true)
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  await ui.unmount()
})

test('session reprise : le titulaire restauré fige la liste dès le démarrage', async ($, on) => {
  const m = await demarrerFiltre($, on)
  await dire($, '@builder go')
  await demarrer($)
  expect(m.store.get('titulaires')).toBeDefined()
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
})

test('interrupteur : défaut oui, non s il est coupé, affiché dans le panneau', async ($, on) => {
  const m = await demarrerFiltre($, on, false)
  let ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'filtrage' }))?.props.label).toBe('Filtrage : oui (au prochain envoi ou à la compaction)')
  await ui.unmount()
  m.store.set('filtrage', false)
  ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'filtrage' }))?.props.label).toBe('Filtrage : non (au prochain envoi ou à la compaction)')
  await ui.unmount()
})

test('emprunts : offerts en lecture avec le filtrage, l écriture est ignorée et signalée dans le panneau', async ($, on) => {
  const m = brancher(on)
  m.store.set('filtrage', true)
  m.outilsListe = ['mcp__claude_ai_Figma__get_design_context', 'mcp__claude_ai_Figma__use_figma_update', 'mcp__claude_ai_Posthog__exec']
  avecOutils(m, 'builder', '"vercel:*"', '[]', '["mcp__claude_ai_Figma__get_*", "mcp__claude_ai_Posthog__exec", "mcp__claude_ai_Figma__use_figma_update"]')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__claude_ai_Figma__get_design_context')).toBe(true)
  expect(await offre($, 'mcp__claude_ai_Posthog__exec')).toBe(false)
  expect(await offre($, 'mcp__claude_ai_Figma__use_figma_update')).toBe(false)
  const ui = await $.ui.mount(PANE)
  const textes = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string)
  expect(textes.some((t) => t.includes('Emprunts ignorés') && t.includes('mcp__claude_ai_Posthog__exec') && t.includes('mcp__claude_ai_Figma__use_figma_update'))).toBe(true)
  await ui.unmount()
})

test('sous-agent : les emprunts valides entrent dans ses outils, pas les autres', async ($, on) => {
  const m = brancher(on)
  m.outilsListe = ['mcp__claude_ai_Figma__get_design_context', 'mcp__claude_ai_Posthog__exec']
  avecOutils(m, 'veilleur', 'firecrawl', '[]', '["mcp__claude_ai_Figma__get_*", "mcp__claude_ai_Posthog__exec"]')
  await demarrer($)
  const t = m.types.get('equipe-ia:veilleur')
  expect(t.tools).toContain('mcp__claude_ai_Figma__get_design_context')
  expect(t.tools).not.toContain('mcp__claude_ai_Posthog__exec')
})

test('EQUIPE_FILTRAGE=1 force le filtrage malgré le store à non ; EQUIPE_FILTRAGE=0 le coupe malgré le store à oui', async ($, on) => {
  const m = brancher(on)
  m.env.EQUIPE_FILTRAGE = '1'
  avecOutils(m, 'builder', '"vercel:*"', '[dev-builder]')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  expect(m.store.get('filtrage')).toBeUndefined()
})

test('EQUIPE_FILTRAGE=0 coupe le filtrage malgré le store à oui', async ($, on) => {
  const m = brancher(on)
  m.store.set('filtrage', true)
  m.env.EQUIPE_FILTRAGE = '0'
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
})
