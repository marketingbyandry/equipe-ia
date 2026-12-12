import { expect, test } from 'claude-code/testing'
import { PIED_LISTE } from '../src/filtrage'
import { EMPLOYES } from '../src/equipe'
import { REFUS_DEPENSE_SOUS_AGENT, REFUS_ENVOI, REFUS_ENVOI_SOUS_AGENT, REFUS_PUBLICATION, REFUS_PUBLICATION_SOUS_AGENT } from '../src/liberte'
import { brancher, demanderA, demarrer, dire, fiche, note } from './moteur'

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
// Refus du mod pour un appel d'outil (null : permis).
const refus = async ($: any, tool: string, champs: object = {}): Promise<string | null> => (await $.tool.call({ tool, ...champs })).deny ?? null
const skills = async ($: any) => (await $.prompt.attachment({ type: 'skill_listing', text: LISTE, origin: { kind: 'engine' } })).text

const avecOutils = (m: any, cle: string, outils: string, agents = '[]', emprunts = '[]') => {
  const e = EMPLOYES.find((x) => x.cle === cle)!
  m.disque[note(e.nom)] = fiche(e).replace(`outils: [outil-${cle}]`, `outils: [${outils}]\nagents: ${agents}\nemprunts: ${emprunts}`)
}

// `reglage` : valeur du store `filtrage` (null : rien d'enregistré, le défaut s'applique).
async function demarrerFiltre($: any, on: any, reglage: unknown = 'strict') {
  const m = brancher(on)
  if (reglage !== null) m.store.set('filtrage', reglage)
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
  await demarrerFiltre($, on, 'non')
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await agentOffert($, 'web-fetch')).toBe(true)
  expect(await skills($)).toBe(LISTE)
  expect(await instructions($)).toBe(INSTR)
})

test('priorité (défaut) : tous les agents et outils MCP restent offerts, même à l appel ; skills et instructions MCP suivent la boîte', async ($, on) => {
  await demarrerFiltre($, on, null)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect((await $.tool.offer({ tool: 'mcp__scrapling__fetch', provider: PROVIDER, for: 'call' })).isOffered).toBe(true)
  expect(await agentOffert($, 'web-fetch')).toBe(true)
  expect(await agentOffert($, 'dev-builder')).toBe(true)
  expect(await agentOffert($, 'equipe-ia:builder')).toBe(false)
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  expect(await instructions($)).toBe('## plugin:vercel:vercel\nDeploie.')
})

test('priorité : la compaction (comme une reprise) repart du seul titulaire pour les skills, sans rien cacher d appelable', async ($, on) => {
  await demarrerFiltre($, on, 'priorite')
  await dire($, '@veilleur veille')
  await dire($, '@builder go')
  expect(await skills($)).toBe('- cap: Cap.\n- firecrawl: Scrape.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  await $.session.compact({ trigger: 'manual', messages: [] })
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await agentOffert($, 'web-fetch')).toBe(true)
})

test('ancien réglage booléen du store : true vaut priorité, false vaut non', async ($, on) => {
  const m = await demarrerFiltre($, on, true)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  m.store.set('filtrage', false)
  await $.session.compact({ trigger: 'manual', messages: [] })
  expect(await skills($)).toBe(LISTE)
})

test('strict : avant tout réveil, tout est offert ; après, socle ∪ boîte du titulaire', async ($, on) => {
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

test('interrupteur : priorité → strict → non → priorité, recalculé tout de suite (le moteur garde la liste jusqu au prochain envoi ou à la compaction)', async ($, on) => {
  const m = await demarrerFiltre($, on, null)
  await dire($, '@builder go')
  const ui = await $.ui.mount(PANE)
  const libelle = async () => (await ui.find({ key: 'filtrage' }))?.props.label
  expect(await libelle()).toBe('Filtrage : priorité (au prochain envoi ou à la compaction)')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  // Même boîte, autre mode : la réponse gardée de tool.offer doit quand même être redemandée.
  m.invalidations.length = 0
  await ui.press({ key: 'filtrage' })
  expect(await libelle()).toBe('Filtrage : strict (au prochain envoi ou à la compaction)')
  expect(m.store.get('filtrage')).toBe('strict')
  expect(m.invalidations).toContain('tool.offer')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  await ui.press({ key: 'filtrage' })
  expect(await libelle()).toBe('Filtrage : non (au prochain envoi ou à la compaction)')
  expect(m.store.get('filtrage')).toBe('non')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await skills($)).toBe(LISTE)
  await ui.press({ key: 'filtrage' })
  expect(await libelle()).toBe('Filtrage : priorité (au prochain envoi ou à la compaction)')
  expect(m.store.get('filtrage')).toBe('priorite')
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
  await ui.unmount()
})

test('session reprise : le titulaire restauré fige la liste dès le démarrage', async ($, on) => {
  const m = await demarrerFiltre($, on)
  await dire($, '@builder go')
  await demarrer($)
  expect(m.store.get('titulaires')).toBeDefined()
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
})

test('interrupteur : défaut priorité, puis le mode enregistré, affiché dans le panneau', async ($, on) => {
  const m = await demarrerFiltre($, on, null)
  const libelle = async () => {
    const ui = await $.ui.mount(PANE)
    const l = (await ui.find({ key: 'filtrage' }))?.props.label
    await ui.unmount()
    return l
  }
  expect(await libelle()).toBe('Filtrage : priorité (au prochain envoi ou à la compaction)')
  m.store.set('filtrage', false)
  expect(await libelle()).toBe('Filtrage : non (au prochain envoi ou à la compaction)')
  m.store.set('filtrage', 'strict')
  expect(await libelle()).toBe('Filtrage : strict (au prochain envoi ou à la compaction)')
})

test('emprunts : offerts en lecture en mode strict, l écriture est ignorée et signalée dans le panneau', async ($, on) => {
  const m = brancher(on)
  m.store.set('filtrage', 'strict')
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

test('EQUIPE_FILTRAGE accepte le nom d un mode : priorite malgré le store à strict', async ($, on) => {
  const m = brancher(on)
  m.store.set('filtrage', 'strict')
  m.env.EQUIPE_FILTRAGE = 'priorite'
  avecOutils(m, 'builder', '"vercel:*"', '[dev-builder]')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(true)
  expect(await skills($)).toBe('- cap: Cap.\n- vercel:deploy: Déploie.' + PIED_LISTE)
})

// Les garde-fous tiennent à la liberté de l'employé (decider), pas au mode : même scénario, mêmes verdicts dans les trois modes.
for (const reglage of ['priorite', 'strict', 'non']) {
  test(`garde-fous identiques en mode ${reglage} : publier, envoyer, dépenser, détruire, lecture seule`, async ($, on) => {
    const m = await demarrerFiltre($, on, reglage)
    avecOutils(m, 'cm', '"mcp__buffer__*"')
    avecOutils(m, 'enqueteur', '"mcp__claude_ai_Gmail__*"')
    m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
    await dire($, '@cm programme le post')
    expect(await refus($, 'mcp__buffer__create_post', { text: 'x' })).toBe(REFUS_PUBLICATION)
    await dire($, 'ok publie')
    expect(await refus($, 'mcp__buffer__create_post', { text: 'x' })).toBeNull()
    await dire($, '@enqueteur écris au témoin')
    expect(await refus($, 'mcp__claude_ai_Gmail__send_message')).toBe(REFUS_ENVOI)
    await dire($, '@veilleur surveille')
    expect(await refus($, 'Write', { file_path: '/x', content: 'y' })).toContain('Lecture seule')
    await dire($, '@builder nettoie')
    expect(await refus($, 'Bash', { command: 'rm -rf /tmp/x' })).toBeNull()
    expect(m.toasts).toContain('Commande destructrice : vérifie avant de continuer.')
    const depense: (string | null)[] = []
    m.surSpawn = async (id) => {
      depense.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny ?? null)
      return 'rendu'
    }
    await demanderA($, { employe: 'createur', demande: 'visuel' })
    expect(depense).toEqual([REFUS_DEPENSE_SOUS_AGENT])
  })
}

// Publier ou envoyer avec l'outil d'un autre employé : strict le cache ; priorité et non l'offrent, et l'appel attend l'accord d'Antoine.
for (const reglage of ['priorite', 'strict', 'non']) {
  test(`mode ${reglage} : un titulaire autonome qui publie ou envoie avec l outil d un autre employé attend l accord`, async ($, on) => {
    const m = await demarrerFiltre($, on, reglage)
    avecOutils(m, 'builder', '"vercel:*", "mcp__claude_ai_Gmail__*"', '[dev-builder]')
    await dire($, '@builder go')
    expect((await $.tool.offer({ tool: 'mcp__buffer__create_post', provider: PROVIDER, for: 'call' })).isOffered).toBe(reglage !== 'strict')
    expect(await refus($, 'mcp__buffer__create_post', { text: 'x' })).toBe(REFUS_PUBLICATION_SOUS_AGENT)
    expect(await refus($, 'mcp__plugin_small-business_slack__send_message')).toBe(REFUS_ENVOI_SOUS_AGENT)
    // Dans sa boîte, l'autonome envoie librement ; dépenser reste libre en session principale (seul un employé appelé par demander_a attend l'accord).
    expect(await refus($, 'mcp__claude_ai_Gmail__send_message')).toBeNull()
    expect(await refus($, 'mcp__claude_ai_ElevenLabs__creative_generate_image')).toBeNull()
    await dire($, 'ok publie')
    expect(await refus($, 'mcp__buffer__create_post', { text: 'x' })).toBeNull()
    expect(await refus($, 'mcp__buffer__create_post', { text: 'x' })).toBe(REFUS_PUBLICATION_SOUS_AGENT)
    expect(m.appels.filter((a) => a.tool === 'mcp__buffer__create_post')).toHaveLength(1)
  })
}

test('EQUIPE_FILTRAGE=1 force le mode strict (le « oui » des bancs) malgré le store à non ; EQUIPE_FILTRAGE=0 le coupe malgré le store à oui', async ($, on) => {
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
