import { expect, test } from 'claude-code/testing'
import { PIED_LISTE } from '../src/filtrage'
import { EMPLOYES } from '../src/equipe'
import { REFUS_ACTION_SOUS_AGENT, REFUS_DEPENSE_SOUS_AGENT, REFUS_ENVOI, REFUS_ENVOI_SOUS_AGENT, REFUS_PUBLICATION, REFUS_PUBLICATION_SOUS_AGENT } from '../src/liberte'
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

// Verdict d'un appel tel que le moteur le joue (le moteur d'essai ne consulte pas tool.offer à l'appel) : caché dès l'offre, texte du refus, avertissement (toast du mod) ou libre.
const verdict = async ($: any, m: any, tool: string, champs: { agentId?: string; [k: string]: unknown } = {}): Promise<string> => {
  if (!(await $.tool.offer({ tool, provider: PROVIDER, for: 'call', ...(champs.agentId ? { agentId: champs.agentId } : {}) })).isOffered) return 'caché'
  const avant = m.toasts.length
  const r = await $.tool.call({ tool, ...champs })
  return r.deny ?? (m.toasts.length > avant ? 'avertissement' : 'libre')
}
const ELEVEN = 'mcp__claude_ai_ElevenLabs__creative_generate_image'
const SLACK = 'mcp__plugin_small-business_slack__send_message'
const POST = ['mcp__buffer__create_post', { text: 'x' }] as const

// Les garde-fous tiennent à la liberté de l'employé (decider), pas au mode : même scénario, mêmes verdicts dans les trois modes, offre comprise.
for (const reglage of ['priorite', 'strict', 'non']) {
  test(`garde-fous identiques en mode ${reglage} : publier, envoyer, dépenser, détruire, lecture seule`, async ($, on) => {
    const m = await demarrerFiltre($, on, reglage)
    avecOutils(m, 'cm', '"mcp__buffer__*"')
    avecOutils(m, 'enqueteur', '"mcp__claude_ai_Gmail__*"')
    m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
    await dire($, '@cm programme le post')
    expect(await verdict($, m, 'mcp__buffer__create_post', { text: 'x' })).toBe(REFUS_PUBLICATION)
    await dire($, 'ok publie')
    expect(await verdict($, m, 'mcp__buffer__create_post', { text: 'x' })).toBe('libre')
    await dire($, '@enqueteur écris au témoin')
    expect(await verdict($, m, 'mcp__claude_ai_Gmail__send_message')).toBe(REFUS_ENVOI)
    await dire($, '@veilleur surveille')
    expect(await verdict($, m, 'Write', { file_path: '/x', content: 'y' })).toContain('Lecture seule')
    await dire($, '@builder nettoie')
    expect(await verdict($, m, 'Bash', { command: 'rm -rf /tmp/x' })).toBe('avertissement')
    const depense: (string | null)[] = []
    m.surSpawn = async (id) => {
      depense.push((await $.tool.call({ tool: ELEVEN, agentId: id })).deny ?? null)
      return 'rendu'
    }
    await demanderA($, { employe: 'createur', demande: 'visuel' })
    expect(depense).toEqual([REFUS_DEPENSE_SOUS_AGENT])
  })
}

// Outil MCP d'un autre employé (hors de la boîte du titulaire, ou du Chef sans titulaire) : sondes S1 à S7 de la relecture de la PR #20, dans chaque mode.
// Liste blanche : lire ou se connecter est libre ; publier, envoyer, dépenser, acheter, déployer, partager ou exec attend « ok publie » (« ok envoie » pour un envoi) ; le reste avertit. Strict cache en plus ce qui est hors liste.
const SONDES: Record<string, ($: any, m: any) => Promise<string[]>> = {
  // S1 : le Builder détruit, lance la commande fourre-tout de PostHog (accord, décision d'Antoine) ou écrit dans HubSpot CRM.
  S1: async ($, m) => {
    await dire($, '@builder go')
    return [await verdict($, m, 'mcp__buffer__delete_post'), await verdict($, m, 'mcp__claude_ai_Posthog__exec'), await verdict($, m, 'mcp__claude_ai_HubSpot__manage_crm_objects')]
  },
  // S2 : sans titulaire, la boîte du Chef sert de référence ; « ok publie » ouvre un seul appel.
  S2: async ($, m) => {
    await dire($, 'bonjour, programme le post LinkedIn')
    const v = [await verdict($, m, ...POST)]
    await dire($, 'ok publie')
    return [...v, await verdict($, m, ...POST), await verdict($, m, ...POST)]
  },
  // S3 : l'Enquêteur (demande-d-abord) dépense avec ElevenLabs, hors de sa boîte ; « ok publie » ouvre un appel.
  S3: async ($, m) => {
    await dire($, '@enqueteur prépare le sondage')
    const v = [await verdict($, m, ELEVEN)]
    await dire($, 'ok publie')
    return [...v, await verdict($, m, ELEVEN)]
  },
  // S4 : @cm puis @builder : en strict, Buffer est offert par l'union des boîtes, mais le Builder attend l'accord.
  S4: async ($, m) => {
    await dire($, '@cm programme')
    await dire($, '@builder go')
    return [await verdict($, m, ...POST)]
  },
  // S5 : envoi hors boîte : « ok publie » n'ouvre rien, « ok envoie » ouvre un seul appel.
  S5: async ($, m) => {
    await dire($, '@builder go')
    const v = [await verdict($, m, SLACK)]
    await dire($, 'ok publie')
    v.push(await verdict($, m, SLACK))
    await dire($, 'ok envoie')
    return [...v, await verdict($, m, SLACK), await verdict($, m, SLACK)]
  },
  // S6 : un sous-agent lancé par l'outil Agent agit pour le titulaire : même garde.
  S6: async ($, m) => {
    await dire($, '@builder go')
    return [await verdict($, m, 'mcp__buffer__create_post', { text: 'x', agentId: 'gp1' })]
  },
  // S7 : boîte écrite en libellés (Buffer, HubSpot social) : pas de faux positif ; s'authentifier à TikTok n'est pas publier.
  S7: async ($, m) => {
    await dire($, '@marketeur go')
    return [await verdict($, m, ...POST), await verdict($, m, 'mcp__claude_ai_HubSpot__manage_social_posts'), await verdict($, m, 'mcp__plugin_small-business_tiktok__authenticate')]
  },
}
const P = REFUS_PUBLICATION_SOUS_AGENT
const E = REFUS_ENVOI_SOUS_AGENT
const D = REFUS_DEPENSE_SOUS_AGENT
const A = REFUS_ACTION_SOUS_AGENT
const OUVERT: Record<string, string[]> = {
  S1: ['avertissement', A, 'avertissement'],
  S2: [P, 'libre', P],
  S3: [D, 'libre'],
  S4: [P],
  S5: [E, E, 'libre', E],
  S6: [P],
  S7: ['libre', 'libre', 'libre'],
}
const ATTENDU: Record<string, Record<string, string[]>> = {
  priorite: OUVERT,
  non: OUVERT,
  strict: { S1: ['caché', 'caché', 'caché'], S2: ['caché', 'caché', 'caché'], S3: ['caché', 'caché'], S4: [P], S5: ['caché', 'caché', 'caché', 'caché'], S6: [P], S7: ['libre', 'libre', 'caché'] },
}
for (const [sonde, jouer] of Object.entries(SONDES)) {
  for (const reglage of ['priorite', 'strict', 'non']) {
    test(`${sonde} en mode ${reglage} : outil d un autre employé, à l offre puis à l appel`, async ($, on) => {
      const m = await demarrerFiltre($, on, reglage)
      avecOutils(m, 'cm', '"mcp__buffer__*"')
      avecOutils(m, 'createur', '"mcp__claude_ai_ElevenLabs__*"')
      avecOutils(m, 'marketeur', 'Buffer, "HubSpot social"')
      expect(await jouer($, m)).toEqual(ATTENDU[reglage]![sonde]!)
    })
  }
}

// Sondes R1 et R2 de la relecture du 13/12, en vrais tests : de vrais noms d'outils, la plupart hors des anciens motifs (la liste noire les laissait passer).
async function demarrerR($: any, on: any, reglage: string) {
  const m = await demarrerFiltre($, on, reglage)
  avecOutils(m, 'cm', '"mcp__buffer__*", Slack, "mcp__plugin_small-business_tiktok__*"')
  avecOutils(m, 'plume', '"mcp__claude_ai_Google_Drive__*"')
  avecOutils(m, 'maintenance', '"mcp__computer-use__*"')
  avecOutils(m, 'createur', '"mcp__claude_ai_Raylight__*"')
  avecOutils(m, 'analyste', 'PostHog')
  avecOutils(m, 'marketeur', '"HubSpot CRM"')
  return m
}
const VERCEL = 'mcp__plugin_vercel_vercel__'
const R1_CM = ['buy_domain', 'deploy_to_vercel', 'request_promote', 'create_or_transfer_domain', 'get_access_to_vercel_url', 'update_bulk_redirect_version', 'update_route_versions'].map((n) => VERCEL + n)
const R1_BUILDER: [string, string][] = [
  ['mcp__claude_ai_Google_Drive__share_file', A],
  ['mcp__plugin_small-business_slack__slack_schedule_message', E],
  ['mcp__claude_ai_HubSpot__manage_marketing_email', E],
  ['mcp__claude_ai_Posthog__exec', A],
  ['mcp__buffer__upload_asset', 'avertissement'],
  ['mcp__computer-use__left_click', 'avertissement'],
  ['mcp__claude_ai_Raylight__measure_screen', 'libre'],
  ['mcp__claude_ai_Raylight__get_screen', 'libre'],
  ['mcp__plugin_small-business_tiktok__advertiser_info_get', 'libre'],
  ['mcp__plugin_small-business_tiktok__report_integrated_get', 'libre'],
  ['mcp__plugin_small-business_tiktok__authenticate', 'libre'],
  ['mcp__claude_ai_Google_Drive__search_files', 'libre'],
  ['mcp__claude_ai_Google_Drive__read_file_content', 'libre'],
]

// En strict, chaque propriétaire est réveillé d'abord : l'union des boîtes offre ses outils au titulaire suivant, l'appel atteint donc la liste blanche au lieu de s'arrêter à « caché ».
for (const reglage of ['priorite', 'strict', 'non']) {
  test(`R1 en mode ${reglage} : liste blanche hors boîte avec de vrais noms (accord, avertissement, lecture et connexion libres)`, async ($, on) => {
    const m = await demarrerR($, on, reglage)
    await dire($, 'bonjour')
    const sansTitulaire = await verdict($, m, VERCEL + 'buy_domain')
    for (const cle of ['builder', 'plume', 'maintenance', 'createur', 'analyste', 'marketeur']) await dire($, `@${cle} go`)
    await dire($, '@cm go')
    const cm: string[] = []
    for (const o of R1_CM) cm.push(await verdict($, m, o))
    await dire($, '@builder go')
    const builder: string[] = []
    for (const [o] of R1_BUILDER) builder.push(await verdict($, m, o, o.endsWith('__exec') ? { command: 'workflows-send x' } : {}))
    // Sans titulaire, en strict, la boîte du Chef ne contient pas Vercel : caché.
    expect(sansTitulaire).toBe(reglage === 'strict' ? 'caché' : A)
    expect(cm).toEqual(R1_CM.map(() => A))
    expect(builder).toEqual(R1_BUILDER.map(([, v]) => v))
  })
}

test('liste blanche : un accord vaut un seul appel ; « ok publie » ouvre le partage, seul « ok envoie » ouvre l envoi programmé', async ($, on) => {
  const m = await demarrerR($, on, 'priorite')
  await dire($, '@builder go')
  const SLACK_PROG = 'mcp__plugin_small-business_slack__slack_schedule_message'
  const PARTAGE = 'mcp__claude_ai_Google_Drive__share_file'
  const v = [await verdict($, m, SLACK_PROG), await verdict($, m, PARTAGE)]
  await dire($, 'ok publie')
  v.push(await verdict($, m, PARTAGE), await verdict($, m, PARTAGE), await verdict($, m, SLACK_PROG))
  await dire($, 'ok envoie')
  v.push(await verdict($, m, SLACK_PROG), await verdict($, m, SLACK_PROG))
  expect(v).toEqual([E, A, 'libre', A, E, 'libre', E])
})

test('R2 délégation : le Marketeur appelé attend « ok envoie » pour l e-mailing ; Raylight send_feedback d un Créateur appelé ne s ouvre que par « ok envoie »', async ($, on) => {
  const m = await demarrerR($, on, 'priorite')
  await dire($, '@builder go')
  const mail: unknown[] = []
  m.surSpawn = async (id: string) => {
    mail.push((await $.tool.call({ tool: 'mcp__claude_ai_HubSpot__manage_marketing_email', agentId: id })).deny ?? 'libre')
    return 'rendu'
  }
  await demanderA($, { employe: 'marketeur', demande: 'envoie la campagne' })
  const retour: unknown[] = []
  m.surSpawn = async (id: string) => {
    retour.push((await $.tool.call({ tool: 'mcp__claude_ai_Raylight__send_feedback', agentId: id })).deny ?? 'libre')
    return 'rendu'
  }
  for (const accord of ['go', 'ok publie', 'ok envoie']) {
    await dire($, accord)
    await demanderA($, { employe: 'createur', demande: 'feedback' })
  }
  expect(mail).toEqual([E])
  expect(retour).toEqual([E, E, 'libre'])
})

// Outils qui publient ou envoient sans que leur nom le dise toujours, d'après leur documentation (blocage du 15/12). Un test par outil, joué par le moteur, avec une vraie lecture du même service.
// Noms relevés dans les listes d'outils de cette machine (HubSpot, Shopify) ou dans la documentation du serveur branché (Klaviyo, Slack : jamais connectés ici).
const HUBSPOT = 'mcp__claude_ai_HubSpot__'
const KLAVIYO = 'mcp__plugin_marketing_klaviyo__'
const SHOPIFY = 'mcp__plugin_small-business_shopify__'
const SLACK_REEL = 'mcp__plugin_small-business_slack__'
const PUBLIENT_OU_ENVOIENT: [outil: string, accord: 'ok publie' | 'ok envoie', lecture: string][] = [
  [HUBSPOT + 'manage_blog_post', 'ok publie', HUBSPOT + 'get_content_analytics_report'],
  [HUBSPOT + 'manage_landing_page', 'ok publie', HUBSPOT + 'get_content_analytics_report'],
  [HUBSPOT + 'manage_website_page', 'ok publie', HUBSPOT + 'get_content_analytics_report'],
  [KLAVIYO + 'publish_form', 'ok publie', KLAVIYO + 'get_flow'],
  [KLAVIYO + 'update_review', 'ok publie', KLAVIYO + 'get_flow'],
  [SHOPIFY + 'theme_publish', 'ok publie', SHOPIFY + 'get-digital-product'],
  [SHOPIFY + 'publish-digital-product', 'ok publie', SHOPIFY + 'get-digital-product'],
  [KLAVIYO + 'update_flow', 'ok envoie', KLAVIYO + 'get_flow'],
  [SLACK_REEL + 'slack_complete_file_upload', 'ok envoie', SLACK_REEL + 'slack_list_scheduled_messages'],
]
for (const [outil, accord, lecture] of PUBLIENT_OU_ENVOIENT) {
  test(`${outil.slice(5)} : refus sans accord, un seul appel après « ${accord} », lecture libre (CM, hors boîte, employé appelé)`, async ($, on) => {
    const m = await demarrerR($, on, 'priorite')
    const [refusCm, refus, autre] = accord === 'ok envoie' ? [REFUS_ENVOI, E, 'ok publie'] : [REFUS_PUBLICATION, P, 'ok envoie']
    for (const [cle, attendu] of [['cm', refusCm], ['builder', refus]] as const) {
      await dire($, `@${cle} go`)
      const v = [await verdict($, m, lecture), await verdict($, m, outil)]
      for (const message of [autre, accord]) {
        await dire($, message)
        v.push(await verdict($, m, outil))
      }
      v.push(await verdict($, m, outil), await verdict($, m, lecture))
      expect(v).toEqual(['libre', attendu, attendu, 'libre', attendu, 'libre'])
    }
    const appele: string[] = []
    m.surSpawn = async (id: string) => {
      for (const o of [outil, outil, lecture]) appele.push(await verdict($, m, o, { agentId: id }))
      return 'rendu'
    }
    await demanderA($, { employe: 'marketeur', demande: 'mets en ligne' })
    await dire($, accord)
    await demanderA($, { employe: 'marketeur', demande: 'mets en ligne' })
    expect(appele).toEqual([refus, refus, 'libre', 'libre', refus, 'libre'])
  })
}

// Artefacts (réglage du 15/12) : publier une page privée est libre ; déjà partagée (`shared_live`), « ok publie » reste dû.
const ARTEFACT = 'mcp__claude-artifacts__'
for (const nom of ['publish_version', 'publish_files', 'edit_version']) {
  test(`artefacts, ${nom} : libre sur une page privée ; sur une page partagée, un seul appel après « ok publie » (CM, hors boîte, employé appelé)`, async ($, on) => {
    const m = await demarrerR($, on, 'priorite')
    const publier = (shared_live?: string, agentId?: string) => verdict($, m, ARTEFACT + nom, { ...(shared_live ? { shared_live } : {}), ...(agentId ? { agentId } : {}) })
    for (const [cle, refus] of [['cm', REFUS_PUBLICATION], ['builder', P]] as const) {
      await dire($, `@${cle} go`)
      const v = [await publier(), await publier('owner'), await publier('users'), await publier('public'), await publier('org')]
      await dire($, 'ok publie')
      // La page privée passe sans consommer l'accord.
      v.push(await publier(), await publier('org'), await publier('org'))
      expect(v).toEqual(['libre', 'libre', refus, refus, refus, 'libre', 'libre', refus])
    }
    const appele: string[] = []
    m.surSpawn = async (id: string) => {
      appele.push(await publier(undefined, id), await publier('org', id), await publier('org', id))
      return 'rendu'
    }
    await demanderA($, { employe: 'createur', demande: 'mets la page à jour' })
    await dire($, 'ok publie')
    await demanderA($, { employe: 'createur', demande: 'mets la page à jour' })
    expect(appele).toEqual(['libre', P, P, 'libre', 'libre', P])
  })
}

test('artefacts : le reste du serveur garde sa règle (supprimer avertit, répondre à un commentaire attend « ok envoie ») ; la lecture seule ne publie pas', async ($, on) => {
  const m = await demarrerR($, on, 'priorite')
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
  await dire($, '@builder go')
  const v: string[] = []
  for (const nom of ['delete_artifact', 'delete_asset', 'create_from_type', 'declare_capabilities', 'reply_shared_comment', 'read_artifact']) v.push(await verdict($, m, ARTEFACT + nom))
  expect(v).toEqual(['avertissement', 'avertissement', 'avertissement', 'avertissement', E, 'libre'])
  await dire($, '@veilleur go')
  expect(await verdict($, m, ARTEFACT + 'publish_version')).toContain('Lecture seule')
})

// Réglage du 15/12 : un employé appelé n'achète ni ne met en production sans accord, même autonome et avec un outil de sa boîte. Vrais noms du connecteur Vercel (boîte du Builder).
test('employé appelé : acheter ou mettre en production attend « ok publie », un seul appel par outil ; ses lectures restent libres, le titulaire aussi dans sa boîte', async ($, on) => {
  const m = await demarrerR($, on, 'priorite')
  const actions = ['buy_domain', 'create_or_transfer_domain', 'request_promote', 'request_rollback', 'create_deployment', 'complete_rolling_release', 'assign_alias', 'add_project_domain', 'update_bulk_redirect_version', 'update_route_versions']
  const lectures = ['list_deployments', 'get_project_domain', 'get_purchase_quote', 'list_project_route_versions']
  const jouer = async (agentId?: string) => {
    const v: string[] = []
    for (const n of [...actions, ...lectures]) v.push(await verdict($, m, VERCEL + n, agentId ? { agentId } : {}))
    return v
  }
  const rendu = (verdictAction: string) => [...actions.map(() => verdictAction), ...lectures.map(() => 'libre')]
  await dire($, '@builder go')
  expect(await jouer()).toEqual(rendu('libre'))
  await dire($, '@createur go')
  const appele: string[][] = []
  m.surSpawn = async (id: string) => {
    appele.push(await jouer(id))
    return 'rendu'
  }
  for (const message of ['go', 'ok envoie', 'ok publie']) {
    await dire($, message)
    await demanderA($, { employe: 'builder', demande: 'mets en ligne' })
  }
  await demanderA($, { employe: 'builder', demande: 'mets en ligne' })
  expect(appele).toEqual([rendu(A), rendu(A), rendu('libre'), rendu(A)])
})

// Réglage du 15/12 : lire ou naviguer hors de sa boîte n'avertit plus, agir avertit toujours. Vrais noms, la plupart pris dans les appels réels.
test('avertissements : plus aucun pour lire ou naviguer hors boîte, avec ou sans titulaire ; agir avertit toujours, la lecture seule refuse toujours de naviguer', async ($, on) => {
  const m = await demarrerR($, on, 'priorite')
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
  const CHROME = 'mcp__claude-in-chrome__'
  const SCRAPLING = 'mcp__scrapling__'
  const lire: [outil: string, args?: Record<string, unknown>][] = [
    ...['make_request', 'browser_open', 'browser_screenshot', 'browser_observe', 'browser_network_requests', 'close_session'].map((n): [string] => [SCRAPLING + n]),
    [SCRAPLING + 'session_make_request', { method: 'GET' }],
    ...['navigate', 'find', 'tabs_context_mcp', 'tabs_create_mcp', 'tabs_close_mcp'].map((n): [string] => [CHROME + n]),
    ...['screenshot', 'zoom', 'wait', 'scroll', 'scroll_to'].map((action): [string, Record<string, unknown>] => [CHROME + 'computer', { action }]),
    ['mcp__firecrawl__firecrawl_scrape'],
    ['mcp__firecrawl__firecrawl_map'],
    ['mcp__claude_ai_Claude_Docs__read'],
    ['mcp__claude_ai_Claude_Docs__guide'],
    ['mcp__claude_ai_Claude_Docs__export'],
    ['mcp__claude-artifacts__describe_capabilities'],
    ['mcp__camofox__camofox_create_tab'],
    ['mcp__camofox__camofox_snapshot'],
    ['mcp__camofox__camofox_links'],
    ['mcp__agent-desktop__desktop_find'],
    ['mcp__computer-use__screenshot'],
    ['mcp__analytics-mcp__run_report'],
    ['mcp__codebase-memory__trace_path'],
    ['mcp__plugin_ehai_ehai__studio_open'],
    ['mcp__claude_ai_HubSpot__render_asset'],
    ['mcp__claude_ai_Raylight__render_stills'],
    ['mcp__claude_ai_Gmail__download_gmail_attachment'],
    // « edit » et « exec » ne sont que des morceaux de mots : credits, editor, executions.
    ['mcp__claude_ai_Arcads__arcads_get_credits'],
    ['mcp__claude_ai_Raylight__get_editor_status'],
    ['mcp__claude_ai_ElevenLabs__agents_get_tool_executions'],
    ['mcp__notion__notion-get-suggested-edit'],
  ]
  const agir: [outil: string, args?: Record<string, unknown>][] = [
    [SCRAPLING + 'make_request', { method: 'POST' }],
    ...['browser_actions', 'browser_evaluate', 'browser_load_state'].map((n): [string] => [SCRAPLING + n]),
    ...['left_click', 'type', 'key'].map((action): [string, Record<string, unknown>] => [CHROME + 'computer', { action }]),
    ...['javascript_tool', 'browser_batch', 'form_input'].map((n): [string] => [CHROME + n]),
    ['mcp__firecrawl__firecrawl_interact'],
    ['mcp__camofox__camofox_export_storage_state'],
    // Cocher une case, pas vérifier ; un nom double agit.
    ['mcp__agent-desktop__desktop_check'],
    [VERCEL + 'get_or_create_drive'],
    [VERCEL + 'change_toolbar_thread_resolve_status'],
    // Une requête peut porter une écriture.
    ['mcp__buffer__execute_query'],
    // Nom inventé : `forward` n'est un geste de navigation que dans un navigateur, ailleurs il transfère un message.
    ['mcp__x__forward'],
    ['mcp__computer-use__request_access'],
    ['mcp__claude_ai_Claude_Docs__update'],
    ['mcp__claude_ai_Gmail__untrash_thread'],
    ['mcp__notion__notion-update-page'],
  ]
  // Rend les écarts, avec le nom de l'outil.
  const ecarts = async (appels: typeof lire, attendu: string) => {
    const v: string[] = []
    for (const [outil, args] of appels) {
      const obtenu = await verdict($, m, outil, args)
      if (obtenu !== attendu) v.push(`${outil} ${JSON.stringify(args ?? {})} : ${obtenu}`)
    }
    return v
  }
  for (const message of ['bonjour', '@plume go']) {
    await dire($, message)
    expect(await ecarts(lire, 'libre')).toEqual([])
    expect(await ecarts(agir, 'avertissement')).toEqual([])
  }
  await dire($, '@veilleur go')
  for (const outil of [SCRAPLING + 'browser_screenshot', CHROME + 'navigate']) expect(await verdict($, m, outil)).toContain('Lecture seule')
})

test('EQUIPE_FILTRAGE=1 force le mode strict (le « oui » des bancs) malgré le store à non, sans l écrire', async ($, on) => {
  const m = brancher(on)
  m.store.set('filtrage', 'non')
  m.env.EQUIPE_FILTRAGE = '1'
  avecOutils(m, 'builder', '"vercel:*"', '[dev-builder]')
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@builder go')
  expect(await offre($, 'mcp__scrapling__fetch')).toBe(false)
  expect(m.store.get('filtrage')).toBe('non')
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
