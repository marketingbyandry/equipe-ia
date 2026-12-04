import { expect, test } from 'claude-code/testing'
import { EQ, OUTIL, brancher, composer, demanderA, demarrer, dire, fin, note, reponse } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const RENDU = 'Palette : #111, #eee. Logo : logo.svg\nbilan:: palette et logo faits | reste: rien'

// Le sous-agent répond tout de suite par défaut.
async function demarrerCommande($: any, on: any, titulaire = 'builder', rendre: (id: string, e: any) => Promise<void> | void = () => undefined) {
  const m = brancher(on)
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
})

test('appel normal : rendu renvoyé, titulaire inchangé, toast, journal et interventions', async ($, on) => {
  const m = await demarrerCommande($, on)
  const r = await demanderA($, { employe: 'createur', demande: 'palette et logo', contexte: 'site cabinet' })
  expect(r.deny).toBeUndefined()
  expect(r.text ?? r.result).toContain('Palette : #111')
  expect(m.spawns).toHaveLength(1)
  expect(m.spawns[0].prompt).toContain('tu es Créateur')
  expect(m.spawns[0].prompt).toContain('palette et logo')
  expect(m.spawns[0].prompt).toContain('site cabinet')
  expect(m.toasts).toContain('↪ Builder demande à Créateur : palette et logo')
  expect(m.statuts.at(-1)).toBe('◆ Builder')
  const n = m.disque[note('Créateur')]!
  expect(n).toMatch(/- \d{4}-\d{2}-\d{2} · equipe-ia · rendu pour Builder : palette et logo · palette et logo faits/)
  expect(n).toContain('interventions: 1')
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
  expect(m.spawns[0].prompt).toContain('demande-d-abord')
  expect(refus[0]).toContain('Publication')

  m.surSpawn = async (id) => {
    refus.push((await $.tool.call({ tool: 'Bash', command: 'git push origin x', agentId: id })).deny)
    return RENDU
  }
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
  expect(verdicts[0]).toContain('Dépense de crédits (ElevenLabs/Arcads)')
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
  const m = await demarrerCommande($, on)
  await dire($, 'ok publie')
  await reponse($, 'fait')
  m.surSpawn = async (id) => {
    v.push((await $.tool.call({ tool: 'mcp__claude_ai_ElevenLabs__creative_generate_image', agentId: id })).deny)
    return RENDU
  }
  await demanderA($, { employe: 'createur', demande: 'visuel' })
  expect(v[0]).toContain('Dépense de crédits')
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

// Textes et libellés de boutons du panneau : les lignes « rendu » sont des boutons.
const vue = (ui: any) => async () => [...(await ui.findAll({ type: 'Text' })).map((t: any) => t.text), ...(await ui.findAll({ type: 'Button' })).map((b: any) => b.props.label)].join('\n')
const RE_RENDU = /rendu \d\d:\d\d · Créateur → pour Builder : palette/

test('trace : un rendu livré reste visible dans le panneau après la fin du travail, le clic montre le texte entier, Retour revient', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => RENDU
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = vue(ui)
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(await textes()).toMatch(RE_RENDU)
  expect(await textes()).not.toContain('en cours')
  await ui.press({ key: 'rendu-0' })
  expect(await textes()).toContain('Logo : logo.svg')
  await ui.press({ key: 'retour-rendu' })
  expect(await textes()).toMatch(RE_RENDU)
  await ui.unmount()
})

test('trace : heure lue sur l’horloge du moteur', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => RENDU
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  await demanderA($, { employe: 'createur', demande: 'palette' })
  // L'horloge d'essai part de l'époque 0 : une heure lue sur Date.now() ne donnerait pas celle-ci.
  const attendue = new Date(0).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
  expect(await vue(ui)()).toContain(`rendu ${attendue} · Créateur`)
  await ui.unmount()
})

// Deux appels lents, finis à la main.
async function deuxLents($: any, m: any, demandes: [string, string]) {
  const finir: Record<string, (r: string) => void> = {}
  m.surSpawn = (_: string, e: any) => new Promise<string>((ok) => (finir[e.description.split(' · ')[0]] = ok))
  const appels = [demanderA($, { employe: 'createur', demande: demandes[0] }), demanderA($, { employe: 'plume', demande: demandes[1] })]
  await m.horloge.advance(5001)
  await Promise.all(appels)
  return finir
}

test('trace : rendu tardif = un toast après la fenêtre de regroupement, échec = « sans rendu », 3 traces au plus', async ($, on) => {
  const m = brancher(on)
  let finir: (rendu: string) => void = () => undefined
  m.surSpawn = () => new Promise<string>((ok) => (finir = ok))
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const textes = vue(ui)
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  finir(RENDU)
  await m.horloge.settle()
  await m.horloge.advance(3001)
  expect(m.toasts).toContain('✓ Créateur a rendu pour Builder')
  expect(await textes()).toMatch(RE_RENDU)
  m.surSpawn = () => new Promise<string>(() => undefined)
  const a2 = demanderA($, { employe: 'createur', demande: 'logo' })
  await m.horloge.advance(5001)
  await a2
  await m.horloge.advance(10 * 60 * 1000)
  expect(await textes()).toMatch(/sans rendu \d\d:\d\d · Créateur → pour Builder : logo \(pas rendu à temps\)/)
  expect(m.toasts.filter((t: string) => t.startsWith('✓'))).toHaveLength(1)
  // Seul un rendu livré s'archive.
  expect(Object.keys(m.disque).filter((k) => k.startsWith(`${EQ}/Rendus/`))).toHaveLength(1)
  await ui.unmount()
})

test('trace : un tour interrompu laisse « interrompu »', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = () => new Promise<string>(() => undefined)
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(1000)
  await $.turn.complete({ answer: 'interrompu', durationMs: 1, isAborted: true, turnId: 't', reason: 'answer' })
  await appel
  expect(await vue(ui)()).toContain('(interrompu)')
  await ui.unmount()
})

test('toasts regroupés : deux rendus tardifs rapprochés = un seul toast', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@builder travaille')
  const finir = await deuxLents($, m, ['palette', 'texte'])
  finir['Créateur']!(RENDU)
  await m.horloge.settle()
  await m.horloge.advance(1000)
  finir['Plume']!(RENDU)
  await m.horloge.settle()
  await m.horloge.advance(3001)
  expect(m.toasts.filter((t: string) => t.includes('rendu'))).toContain('2 rendus arrivés : Créateur, Plume')
  expect(m.toasts.some((t: string) => t.startsWith('✓'))).toBe(false)
})

test('annonce : le rendu tardif ajoute un contexte au message suivant, une seule fois', async ($, on) => {
  const m = brancher(on)
  let finir: (rendu: string) => void = () => undefined
  m.surSpawn = () => new Promise<string>((ok) => (finir = ok))
  await demarrer($)
  await dire($, '@builder travaille')
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  finir(RENDU)
  await m.horloge.settle()
  await dire($, 'alors ?')
  expect(m.prompts.at(-1).context?.join('\n')).toContain('Rendu tardif arrivé : Créateur')
  await dire($, 'et ?')
  expect(m.prompts.at(-1).context?.join('\n') ?? '').not.toContain('Rendu tardif')
})

test('annonce imposée : l’outil et la section de réveil la demandent', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@builder travaille')
  expect(m.outilsDeclares.find((x: any) => x.name === 'demander_a').description).toContain('↪ Je demande au <Appelé>')
  expect((await composer($)).find((x) => x.id.includes('equipe'))?.text).toContain('Rendu du <Appelé> intégré')
})

test('barre d’état : « ◆ Titulaire · ↪ Appelé » pendant l’appel, puis retirée', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => {
    expect(m.statuts.at(-1)).toBe('◆ Builder · ↪ Créateur')
    return RENDU
  }
  await demarrer($)
  await dire($, '@builder travaille')
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(m.statuts.at(-1)).toBe('◆ Builder')
})

test('archive : note complète dans Rendus, jamais écrasée, lien dans le journal de l’appelé', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => RENDU
  await demarrer($)
  await dire($, '@builder travaille')
  await demanderA($, { employe: 'createur', demande: 'palette' })
  await demanderA($, { employe: 'createur', demande: 'palette' })
  const notes = Object.keys(m.disque).filter((k) => k.startsWith(`${EQ}/Rendus/`)).sort()
  expect(notes).toHaveLength(2)
  expect(notes[0]).toMatch(/Rendus\/\d{4}-\d\d-\d\d \d{4} Créateur pour Builder( 2)?\.md$/)
  expect(m.disque[notes[0]!]).toContain('Logo : logo.svg')
  expect(m.disque[notes[0]!]).toContain('demandeur: "Builder"')
  expect(m.disque[notes[0]!]).toContain('issue: "livré"')
  expect(m.disque[note('Créateur')]).toMatch(/\[\[\d{4}-\d\d-\d\d \d{4} Créateur pour Builder\]\]/)
})

test('fin de session : traces vidées, appel tardif annulé, rien ne tombe dans la conversation suivante', async ($, on) => {
  const m = brancher(on)
  let finir: (rendu: string) => void = () => undefined
  m.surSpawn = () => new Promise<string>((ok) => (finir = ok))
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  await fin($)
  finir(RENDU)
  await m.horloge.settle()
  await m.horloge.advance(10 * 60 * 1000)
  expect(m.toasts.some((t: string) => t.startsWith('✓'))).toBe(false)
  expect(await vue(ui)()).not.toContain('Créateur →')
  await dire($, 'nouvelle conversation')
  expect(m.prompts.at(-1).context?.join('\n') ?? '').not.toContain('Rendu tardif')
  await ui.unmount()
})

test('archive : pas de dossier des fiches (vault introuvable) = pas de note, le rendu passe', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => RENDU
  await demarrer($)
  await dire($, '@builder travaille')
  for (const k of Object.keys(m.disque)) if (k.startsWith(`${EQ}/`)) delete m.disque[k]
  const r = await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(r.text ?? r.result).toContain('Logo : logo.svg')
  expect(Object.keys(m.disque).filter((k) => k.includes('/Rendus/'))).toHaveLength(0)
})

test('archive : une note déjà présente n’est jamais écrasée (écriture à la version 0)', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => RENDU
  await demarrer($)
  await dire($, '@builder travaille')
  const existante = `${EQ}/Rendus/${'1970-01-01'} ${'0100'} Créateur pour Builder.md`
  m.disque[existante] = 'à moi'
  await demanderA($, { employe: 'createur', demande: 'palette' })
  expect(m.disque[existante]).toBe('à moi')
})

test('panneau : le rendu ouvert est tronqué avec le chemin de la note, et fermer le panneau revient à la liste', async ($, on) => {
  const m = brancher(on)
  m.surSpawn = async () => 'x'.repeat(3000)
  await demarrer($)
  await dire($, '@builder travaille')
  const ui = await $.ui.mount(PANE)
  await demanderA($, { employe: 'createur', demande: 'palette' })
  await ui.press({ key: 'rendu-0' })
  const t = await vue(ui)()
  expect(t).toContain('tronqué, texte complet : Agents HQ/Équipe/Rendus/')
  expect(t).not.toContain('x'.repeat(2001))
  const cmd = () => $.command.run({ command: 'equipe', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  await cmd()
  await cmd()
  await ui.unmount()
  const ui2 = await $.ui.mount(PANE)
  expect(await vue(ui2)()).not.toContain('tronqué')
  await ui2.unmount()
})
