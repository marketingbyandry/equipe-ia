import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { OUTIL, brancher, composer, demanderA, demarrer, dire, fiche, note, reponse } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const RENDU = 'Palette : #111, #eee. Logo : logo.svg\nbilan:: palette et logo faits | reste: rien'

// Le sous-agent répond tout de suite par défaut.
// Depuis le 09/12 plus aucun employé n'est en lecture seule dans la table : les tests du mécanisme la posent dans la note du Veilleur.
const veilleurLectureSeule = (m: any) => {
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
}

async function demarrerCommande($: any, on: any, titulaire = 'builder', rendre: (id: string, e: any) => Promise<void> | void = () => undefined, preparer: (m: any) => void = () => undefined) {
  const m = brancher(on)
  preparer(m)
  m.surSpawn = async (id, e) => {
    await rendre(id, e)
    return RENDU
  }
  await demarrer($)
  await dire($, '@' + titulaire + ' travaille')
  return m
}

test('l’outil demander_a est déclaré au démarrage avec son schéma', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const o = m.outilsDeclares.find((x) => x.name === 'demander_a')
  expect(o.inputSchema.required).toEqual(['employe', 'demande'])
  expect(Object.keys(o.inputSchema.properties)).toEqual(['employe', 'demande', 'contexte'])
  // Différé : l'outil ne charge son schéma qu'à la demande, il n'alourdit pas chaque requête.
  expect(o.isDeferred).toBe(true)
})

test('appel normal : rendu renvoyé, titulaire inchangé, toast, journal et interventions', async ($, on) => {
  const m = await demarrerCommande($, on)
  const r = await demanderA($, { employe: 'createur', demande: 'palette et logo', contexte: 'site cabinet' })
  expect(r.deny).toBeUndefined()
  expect(r.text ?? r.result).toContain('Palette : #111')
  expect(m.spawns).toHaveLength(1)
  expect(m.spawns[0].subagent_type).toBe('equipe-ia:createur')
  expect(m.spawns[0].prompt).not.toContain('tu es Créateur')
  expect(m.spawns[0].prompt).toContain('palette et logo')
  expect(m.spawns[0].prompt).toContain('site cabinet')
  expect(m.toasts).toContain('↪ Builder demande à Créateur : palette et logo')
  expect(m.statuts.at(-1)).toBe('◆ Builder')
  const n = m.disque[note('Créateur')]!
  expect(n).toMatch(/- \d{4}-\d{2}-\d{2} · equipe-ia · rendu pour Builder : palette et logo · palette et logo faits/)
  expect(n).toContain('interventions: 1')
})

test('un type d agent par employé, enregistré au démarrage : section de réveil, outils natifs + MCP de la boîte, CLAUDE.md omis', async ($, on) => {
  const m = brancher(on)
  m.outilsListe = ['Read', 'mcp__scrapling__fetch', 'mcp__buffer__create_post', 'mcp__equipe-ia__demander_a', 'mcp__plugin_claude-mem_mcp-search__search']
  m.disque[note('Veilleur')] = fiche(EMPLOYES.find((e) => e.cle === 'veilleur')!).replace('outils: [outil-veilleur]', 'outils: ["mcp__scrapling__*"]')
  await demarrer($)
  // Une variante par plancher de liberté (celle de l'appelant) : l'invite est juste dès le premier appel, `agent.register` n'agissant qu'au tour suivant.
  expect(m.types.size).toBe(EMPLOYES.length * 3)
  expect(m.types.has('equipe-ia:builder')).toBe(true)
  expect(m.types.get('equipe-ia:builder-lecture-seule').prompt).toContain('Liberté : lecture-seule')
  expect(m.types.get('equipe-ia:builder-demande-d-abord').prompt).toContain('Liberté : demande-d-abord')
  expect(m.types.get('equipe-ia:builder').prompt).toContain('Liberté : autonome')
  const t = m.types.get('equipe-ia:veilleur')
  expect(t.prompt).toContain('tu es Veilleur')
  expect(t.prompt).toContain('Liberté : demande-d-abord')
  expect(t.prompt).toContain('français')
  expect(t.tools).toEqual(expect.arrayContaining(['Read', 'Grep', 'Bash', 'Skill', 'WebFetch', 'mcp__scrapling__fetch', 'mcp__plugin_claude-mem_mcp-search__search']))
  expect(t.tools).not.toContain('mcp__buffer__create_post')
  expect(t.tools).not.toContain('mcp__equipe-ia__demander_a')
  expect(t.tools).not.toContain('Agent')
  expect(t.omitClaudeMd).toBe(true)
})

test('Plume : base de content-builder (Read, Write, Edit, WebSearch, WebFetch) plus ToolSearch et Skill, MCP de sa boîte connectés seulement, ni socle MCP ni Bash ; Artifact s il existe', async ($, on) => {
  const m = brancher(on)
  m.outilsListe = ['Read', 'Artifact', 'mcp__claude_ai_Google_Drive__search_files', 'mcp__claude_ai_Claude_Docs__read', 'mcp__plugin_claude-mem_mcp-search__search', 'mcp__buffer__create_post']
  m.disque[note('Plume')] = fiche(EMPLOYES.find((e) => e.cle === 'plume')!).replace('outils: [outil-plume]', 'outils: ["mcp__claude_ai_Google_Drive__*", "mcp__claude_ai_Claude_Docs__*", "mcp__notion__notion-fetch"]')
  await demarrer($)
  for (const nom of ['equipe-ia:plume', 'equipe-ia:plume-lecture-seule', 'equipe-ia:plume-demande-d-abord']) {
    expect(m.types.get(nom).tools).toEqual(['Read', 'Write', 'Edit', 'WebSearch', 'WebFetch', 'ToolSearch', 'Skill', 'Artifact', 'mcp__claude_ai_Google_Drive__search_files', 'mcp__claude_ai_Claude_Docs__read'])
  }
  m.outilsListe = ['Read']
  await demarrer($)
  expect(m.types.get('equipe-ia:plume').tools).toEqual(['Read', 'Write', 'Edit', 'WebSearch', 'WebFetch', 'ToolSearch', 'Skill'])
})

test('demander_a réenregistre le type de l appelé (fiche et outils à jour) avant de le lancer', async ($, on) => {
  const m = await demarrerCommande($, on)
  m.disque[note('Créateur')] = m.disque[note('Créateur')]!.replace('Fiche de Créateur.', 'Fiche refaite.')
  await demanderA($, { employe: 'createur', demande: 'une palette' })
  expect(m.types.get('equipe-ia:createur').prompt).toContain('Fiche refaite.')
  expect(m.spawns[0].subagent_type).toBe('equipe-ia:createur')
})

test('le panneau affiche « en cours » pendant le travail, puis plus rien', async ($, on) => {
  let pendant = ''
  const m = brancher(on)
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string).join('\n')
  m.surSpawn = async () => {
    pendant = await textes()
    return RENDU
  }
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(pendant).toContain('en cours : Créateur → pour Builder')
  expect(await textes()).not.toContain('en cours')
  await ui.unmount()
})

test('un sous-agent ne peut pas appeler demander_a (un seul niveau)', async ($, on) => {
  const m = await demarrerCommande($, on)
  const r = await demanderA($, { employe: 'createur', demande: 'x' }, 'ag-quelconque')
  expect(r.deny).toContain('un seul niveau')
  expect(m.spawns).toHaveLength(0)
})

test('au plus 3 appels par message, le 4e refusé ; un nouveau message remet à zéro', async ($, on) => {
  const m = await demarrerCommande($, on)
  for (let i = 0; i < 3; i++) expect((await demanderA($, { employe: 'createur', demande: 'n' + i })).deny).toBeUndefined()
  const r = await demanderA($, { employe: 'createur', demande: 'n3' })
  expect(r.deny).toContain('3 appels')
  expect(m.spawns).toHaveLength(3)
  await dire($, 'autre message')
  expect((await demanderA($, { employe: 'createur', demande: 'n4' })).deny).toBeUndefined()
})

test('soi-même, clé inconnue, sans titulaire : refusés', async ($, on) => {
  const m = await demarrerCommande($, on)
  expect((await demanderA($, { employe: 'builder', demande: 'x' })).deny).toContain('toi-même')
  expect((await demanderA($, { employe: 'fantome', demande: 'x' })).deny).toContain('inconnu')
  expect((await demanderA($, { employe: 'createur', demande: '' })).deny).toBeDefined()
  expect(m.spawns).toHaveLength(0)
})

test('sans titulaire : refusé', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  expect((await demanderA($, { employe: 'createur', demande: 'x' })).deny).toContain('aucun employé')
  expect(m.spawns).toHaveLength(0)
})

test('cm appelé : il prépare, il ne publie pas sans accord ; Veilleur en lecture seule', async ($, on) => {
  const refus: any[] = []
  const m = await demarrerCommande($, on, 'plume', async (id) => {
    refus.push((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x', agentId: id })).deny)
  })
  await demanderA($, { employe: 'cm', demande: 'prépare le post' })
  expect(m.types.get('equipe-ia:cm').prompt).toContain('demande-d-abord')
  expect(refus[0]).toContain('Publication')

  m.surSpawn = async (id) => {
    refus.push((await $.tool.call({ tool: 'Bash', command: 'git push origin x', agentId: id })).deny)
    return RENDU
  }
  veilleurLectureSeule(m)
  await demanderA($, { employe: 'veilleur', demande: 'veille' })
  expect(refus[1]).toContain('Lecture seule')
})

test('sous-agent : outils de génération payants et publication demandent l’accord d’Antoine', async ($, on) => {
  const verdicts: any[] = []
  const m = await demarrerCommande($, on, 'builder', async (id) => {
    verdicts.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny)
    verdicts.push((await $.tool.call({ tool: 'mcp__claude_ai_Arcads__arcads_generate_video_kling_30', agentId: id })).deny)
  })
  await demanderA($, { employe: 'createur', demande: 'visuel' })
  expect(verdicts[0]).toContain('Dépense de crédits')
  expect(verdicts[1]).toContain('« ok publie »')
  // Hors sous-agent, le mod ne filtre pas ces outils.
  expect((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image' })).deny).toBeUndefined()
  // Avec l'accord (« ok publie »), un seul appel passe dans un sous-agent.
  await dire($, 'ok publie')
  const ok: any[] = []
  m.surSpawn = async (id) => {
    ok.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny)
    ok.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny)
    return RENDU
  }
  await demanderA($, { employe: 'createur', demande: 'visuel 2' })
  expect(ok[0]).toBeUndefined()
  expect(ok[1]).toBeDefined()
})

test('la section de chaque employé mentionne demander_a', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  const s = (await composer($)).find((x) => x.id === 'equipe-ia:reveil')
  expect(s?.text).toContain('demander_a(employe, demande)')
})

test('nom de l’outil servi : le hook répond sur mcp__equipe-ia__demander_a', () => {
  expect(OUTIL).toBe('mcp__equipe-ia__demander_a')
})

test('rendu lent : l’outil rend la main après 5 s, le rendu arrive plus tard (journal, ligne « en cours » retirée)', async ($, on) => {
  const m = brancher(on)
  let finir: (rendu: string) => void = () => undefined
  m.surSpawn = () => new Promise<string>((ok) => (finir = ok))
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string).join('\n')
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(4000)
  expect(await textes()).toContain('en cours : Créateur → pour Builder')
  await m.horloge.advance(1001)
  const r = await appel
  expect(r.text ?? r.result).toContain('Créateur travaille encore')
  expect(await textes()).toContain('en cours : Créateur → pour Builder')
  expect(m.disque[note('Créateur')]).not.toContain('rendu pour')
  finir(RENDU)
  await m.horloge.settle()
  expect(await textes()).not.toContain('en cours')
  expect(m.disque[note('Créateur')]).toContain('rendu pour Builder : palette')
  await ui.unmount()
})

test('rendu qui n’arrive pas en 10 min : ligne retirée, arrêt tenté, tout refusé à l’agent', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = () => new Promise<string>(() => undefined)
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string).join('\n')
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  await m.horloge.advance(10 * 60 * 1000)
  expect(await textes()).not.toContain('en cours')
  expect(m.appels.some((a: any) => a.tool === 'TaskStop' && a.task_id === 'ag1')).toBe(true)
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x', agentId: 'ag1' })).deny).toContain('plus attendu')
  expect(m.disque[note('Créateur')]).not.toContain('rendu pour')
  await ui.unmount()
})

for (const n of [4, 5]) {
  test(`appels parallèles : ${n} appels en même temps, seulement 3 passent`, async ($, on) => {
    const m = await demarrerCommande($, on)
    const rs = await Promise.all(Array.from({ length: n }, (_, i) => demanderA($, { employe: 'createur', demande: 'p' + i })))
    expect(rs.filter((r: any) => r.deny === undefined)).toHaveLength(3)
    expect(rs.filter((r: any) => r.deny !== undefined && r.deny.includes('3 appels'))).toHaveLength(n - 3)
    expect(m.spawns).toHaveLength(3)
  })
}

test('deux appels parallèles au même employé, demandes au même début : chacun son rendu et son garde-fou', async ($, on) => {
  const debut = 'x'.repeat(70)
  const refus: Record<string, any> = {}
  const m = brancher(on)
  m.surSpawn = async (id, e) => {
    const lettre = e.prompt.includes(debut + 'A') ? 'A' : 'B'
    refus[lettre] = (await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x', agentId: id })).deny
    return 'rendu ' + lettre
  }
  await demarrer($)
  await dire($, '@builder travaille')
  const [a, b] = await Promise.all([demanderA($, { employe: 'createur', demande: debut + 'A' }), demanderA($, { employe: 'createur', demande: debut + 'B' })])
  expect(a.text ?? a.result).toContain('rendu A')
  expect(b.text ?? b.result).toContain('rendu B')
  expect(refus.A).toContain('Publication')
  expect(refus.B).toContain('Publication')
  expect(new Set(m.spawns.map((s: any) => s.description)).size).toBe(2)
})

test('délai dépassé : l’agent reste appelé, tout lui est refusé', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = () => new Promise<string>(() => undefined)
  await demarrer($)
  await dire($, '@builder travaille')
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  await m.horloge.advance(10 * 60 * 1000)
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x', agentId: 'ag1' })).deny).toContain('plus attendu')
  expect((await $.tool.call({ tool: 'Read', file_path: '/x', agentId: 'ag1' })).deny).toContain('plus attendu')
})

test('erreur dans le contrôle d’un sous-agent appelé : refus, pas de passage', async ($, on) => {
  const m = brancher(on)
  let verdict: any
  m.surSpawn = async () => {
    m.agentsEnPanne = true
    verdict = (await $.tool.call({ tool: 'Read', file_path: '/x', agentId: 'ag-inconnu' })).deny
    return RENDU
  }
  await demarrer($)
  await dire($, '@builder travaille')
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(verdict).toContain('refusé par prudence')
})

test('Agent refusé dans le sous-agent appelé ; Raylight non lecture demande l’accord', async ($, on) => {
  const v: any[] = []
  await demarrerCommande($, on, 'builder', async (id) => {
    v.push((await $.tool.call({ tool: 'Agent', subagent_type: 'Explore', description: 'x', prompt: 'x', agentId: id })).deny)
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_Raylight__apply_edits', agentId: id })).deny)
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_Raylight__get_project_overview', agentId: id })).deny)
  })
  await demanderA($, { employe: 'createur', demande: 'montage' })
  expect(v[0]).toContain('Un seul niveau')
  expect(v[1]).toContain('Dépense de crédits')
  expect(v[2]).toBeUndefined()
})

test('l’accord « ok publie » ne vaut que pour le tour : fin de tour, il est périmé', async ($, on) => {
  const v: any[] = []
  const m = await demarrerCommande($, on, 'builder', async (id) => {
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny)
  })
  await demanderA($, { employe: 'createur', demande: 'visuel' })
  await dire($, 'ok publie')
  await reponse($, 'fait')
  await demanderA($, { employe: 'createur', demande: 'visuel 2' })
  expect(m.spawns).toHaveLength(2)
  expect(v[0]).toContain('Dépense de crédits')
  expect(v[1]).toContain('Dépense de crédits')
})

test('l’accord est propre à l’employé refusé : celui du cm ne sert pas au sous-agent appelé', async ($, on) => {
  const v: any[] = []
  await demarrerCommande($, on, 'cm', async (id) => {
    v.push((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x', agentId: id })).deny)
  })
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })).deny).toBeDefined()
  await dire($, 'ok publie')
  await demanderA($, { employe: 'createur', demande: 'visuel' })
  expect(v[0]).toContain('Publication')
})

const REFUS_ENVOI_APPELE = 'Envoi à valider : écris « ok envoie » dans le chat pour autoriser cet appel (un seul appel autorisé)'
const MAIL = 'mcp__claude_ai_HubSpot__manage_marketing_email'

test('appelé autonome (Marketeur) : l’e-mailing HubSpot attend « ok envoie », « ok publie » ne suffit pas, puis un seul appel passe', async ($, on) => {
  const v: any[] = []
  const envoyer = async (id: string) => {
    v.push((await $.tool.call({ tool: MAIL, agentId: id })).deny)
  }
  const m = await demarrerCommande($, on, 'builder', envoyer)
  await demanderA($, { employe: 'marketeur', demande: 'newsletter' })
  expect(v[0]).toBe(REFUS_ENVOI_APPELE)
  await reponse($, 'en attente de ton accord')
  // « ok publie » n'accorde pas un envoi, et périme le refus : il faut un nouveau refus avant « ok envoie ».
  await dire($, 'ok publie')
  await demanderA($, { employe: 'marketeur', demande: 'newsletter 2' })
  expect(v[1]).toBe(REFUS_ENVOI_APPELE)
  await reponse($, 'toujours en attente')
  await dire($, 'ok envoie')
  m.surSpawn = async (id) => {
    await envoyer(id)
    await envoyer(id)
    return RENDU
  }
  await demanderA($, { employe: 'marketeur', demande: 'newsletter 3' })
  expect(v[2]).toBeUndefined()
  expect(v[3]).toBe(REFUS_ENVOI_APPELE)
  expect(m.appels.filter((a) => a.tool === MAIL)).toHaveLength(1)
})

test('appelé : Raylight send_feedback (envoi et dépense) affiche « ok envoie », le seul accord qui l’ouvre', async ($, on) => {
  const v: any[] = []
  await demarrerCommande($, on, 'builder', async (id) => {
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_Raylight__send_feedback', agentId: id })).deny)
  })
  await demanderA($, { employe: 'createur', demande: 'retour' })
  expect(v[0]).toBe(REFUS_ENVOI_APPELE)
  await dire($, 'ok publie')
  await demanderA($, { employe: 'createur', demande: 'retour 2' })
  expect(v[1]).toBe(REFUS_ENVOI_APPELE)
  await dire($, 'ok envoie')
  await demanderA($, { employe: 'createur', demande: 'retour 3' })
  expect(v[2]).toBeUndefined()
})

const REFUS_DEPENSE_APPELE = 'Dépense de crédits à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

const GENERATIONS = ['mcp__artlist__generate_video', 'mcp__raylight__export_video'] as const

for (const outil of GENERATIONS)
  test(`Créateur appelé : ${outil} attend « ok publie », « ok envoie » n’ouvre rien, puis un seul appel passe`, async ($, on) => {
    const v: any[] = []
    const depenser = async (id: string) => {
      v.push((await $.tool.call({ tool: outil, agentId: id })).deny)
    }
    const m = await demarrerCommande($, on, 'builder', depenser)
    await demanderA($, { employe: 'createur', demande: 'vidéo' })
    expect(m.spawns[0].subagent_type).toBe('equipe-ia:createur')
    expect(v[0]).toBe(REFUS_DEPENSE_APPELE)
    await reponse($, 'en attente de ton accord')
    await dire($, 'ok envoie')
    await demanderA($, { employe: 'createur', demande: 'vidéo 2' })
    expect(v[1]).toBe(REFUS_DEPENSE_APPELE)
    await reponse($, 'toujours en attente')
    await dire($, 'ok publie')
    m.surSpawn = async (id) => {
      await depenser(id)
      await depenser(id)
      return RENDU
    }
    await demanderA($, { employe: 'createur', demande: 'vidéo 3' })
    expect(v[2]).toBeUndefined()
    expect(v[3]).toBe(REFUS_DEPENSE_APPELE)
    expect(m.appels.filter((a) => a.tool === outil)).toHaveLength(1)
  })

test('Créateur titulaire, hors appel : Artlist et Raylight passent sans accord, comme en 0.6.2', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@createur fais la vidéo')
  for (const tool of GENERATIONS) {
    expect((await $.tool.call({ tool })).deny).toBeUndefined()
    expect(m.appels.filter((a) => a.tool === tool)).toHaveLength(1)
  }
})

test('titulaire autonome hors appel (Marketeur) : l’e-mailing HubSpot passe sans accord, comme en 0.6.1', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@marketeur prépare la newsletter')
  expect((await $.tool.call({ tool: MAIL })).deny).toBeUndefined()
  expect(m.appels.filter((a) => a.tool === MAIL)).toHaveLength(1)
})

test('appelé demande-d-abord (Service client) : envoi refusé avec « ok envoie », puis un seul appel passe, comme en 0.6.1', async ($, on) => {
  const v: any[] = []
  const repondre = async (id: string) => {
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_Gmail__reply', agentId: id })).deny)
  }
  const m = await demarrerCommande($, on, 'builder', repondre)
  await demanderA($, { employe: 'service-client', demande: 'réponds au client' })
  expect(v[0]).toBe(REFUS_ENVOI_APPELE)
  await dire($, 'ok envoie')
  m.surSpawn = async (id) => {
    await repondre(id)
    await repondre(id)
    return RENDU
  }
  await demanderA($, { employe: 'service-client', demande: 'réponds au client 2' })
  expect(v[1]).toBeUndefined()
  expect(v[2]).toBe(REFUS_ENVOI_APPELE)
  expect(m.appels.filter((a) => a.tool === 'mcp__claude_ai_Gmail__reply')).toHaveLength(1)
})

test('tour principal interrompu : l’attente est purgée, l’agent arrêté, la ligne « en cours » part', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = () => new Promise<string>(() => undefined)
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string).join('\n')
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(1000)
  expect(await textes()).toContain('en cours')
  await $.turn.complete({ answer: 'interrompu', durationMs: 1, isAborted: true, turnId: 't', reason: 'answer' })
  const r = await appel
  expect(r.text ?? r.result).toContain("n'a pas rendu à temps")
  expect(await textes()).not.toContain('en cours')
  expect(m.appels.some((a: any) => a.tool === 'TaskStop')).toBe(true)
  expect((await $.tool.call({ tool: 'Read', file_path: '/x', agentId: 'ag1' })).deny).toContain('plus attendu')
  await ui.unmount()
})

test('un sous-agent non identifié né pendant un appel en cours est refusé (pas la liberté du titulaire)', async ($, on) => {
  let verdict: any
  await demarrerCommande($, on, 'builder', async () => {
    verdict = (await $.tool.call({ tool: 'Write', file_path: '/x', content: 'y', agentId: 'ag-etranger' })).deny
  })
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(verdict).toContain('non identifié')
})

test('délégation : le sous-agent reçoit la liberté la plus stricte entre l’appelant et l’appelé', async ($, on) => {
  const v: any[] = []
  const m = await demarrerCommande($, on, 'veilleur', async (id) => {
    v.push((await $.tool.call({ tool: 'Write', file_path: '/x', content: 'y', agentId: id })).deny)
    v.push((await $.tool.call({ tool: 'Read', file_path: '/x', agentId: id })).deny)
  }, veilleurLectureSeule)
  // Builder est autonome : sans plancher, le Veilleur contournerait sa lecture seule en lui déléguant.
  await demanderA($, { employe: 'builder', demande: 'écris le fichier' })
  expect(m.spawns[0].subagent_type).toBe('equipe-ia:builder-lecture-seule')
  expect(m.types.get('equipe-ia:builder-lecture-seule').prompt).toContain('Liberté : lecture-seule')
  expect(v[0]).toContain('Lecture seule')
  expect(v[1]).toBeUndefined()
})

test('délégation : un appelant autonome n’affaiblit pas la liberté de l’appelé', async ($, on) => {
  const v: any[] = []
  const m = await demarrerCommande($, on, 'builder', async (id) => {
    v.push((await $.tool.call({ tool: 'Write', file_path: '/x', content: 'y', agentId: id })).deny)
  })
  veilleurLectureSeule(m)
  await demanderA($, { employe: 'veilleur', demande: 'veille' })
  expect(v[0]).toContain('Lecture seule')
})
