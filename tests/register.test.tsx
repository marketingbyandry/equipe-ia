import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'

const HOME = '/Users/andry'
const EQ = HOME + '/Documents/Obsidian Vault/Agents HQ/Équipe'
const note = (nom: string) => `${EQ}/${nom}.md`
const origin = { kind: 'composer' } as const
const aujourdhui = () => new Intl.DateTimeFormat('sv-SE').format(new Date())

const fiche = (e: (typeof EMPLOYES)[number]) =>
  `---\ntype: employe\nnom: ${e.nom}\ncle: ${e.cle}\nliberte: ${e.liberte}\nmots_cles: [${e.motsCles.join(', ')}]\noutils: [outil-${e.cle}]\ninterventions: 0\nderniere: ""\n---\n\n# ${e.nom}\n\n## Fiche\nFiche de ${e.nom}.\n\n## Règles apprises\n\n## Journal\n<!-- equipe:journal -->\n`

type Moteur = {
  disque: Record<string, string>
  store: Map<string, unknown>
  statuts: (string | undefined)[]
  toasts: string[]
  appels: any[]
  prompts: any[]
  echecs: Set<string>
  ouverts: string[]
  fermes: string[]
}

// Le moteur sous le mod : disque et store en mémoire ; l'état des atomes est celui du kit.
function brancher(on: any): Moteur {
  const m: Moteur = { disque: {}, store: new Map(), statuts: [], toasts: [], appels: [], prompts: [], echecs: new Set(), ouverts: [], fermes: [] }
  for (const e of EMPLOYES) m.disque[note(e.nom)] = fiche(e)
  on('fs.exists', (_: any, e: any) => ({ value: e.path in m.disque }))
  on('fs.read', (_: any, e: any) => {
    if (e.path in m.disque) return { value: m.disque[e.path] }
    throw new Error('ENOENT ' + e.path)
  })
  on('fs.write', (_: any, e: any) => {
    if ([...m.echecs].some((x) => e.path.includes(x))) throw new Error('EACCES')
    m.disque[e.path] = e.text
    return { value: undefined }
  })
  on('fs.list', (_: any, e: any) => ({
    value: Object.keys(m.disque)
      .filter((k) => k.startsWith(e.path + '/') && !k.slice(e.path.length + 1).includes('/'))
      .map((k) => ({ name: k.slice(e.path.length + 1), kind: 'file', size: 0, mtimeMs: 0, isLink: false })),
  }))
  on('store.get', (_: any, e: any) => ({ value: m.store.get(e.key) }))
  on('store.set', (_: any, e: any) => {
    m.store.set(e.key, structuredClone(e.value))
    return { value: undefined }
  })
  on('ui.status', (_: any, e: any) => {
    m.statuts.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_: any, e: any) => {
    m.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.log', () => ({ value: undefined }))
  on('ui.open', (_: any, e: any) => {
    m.ouverts.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_: any, e: any) => {
    m.fermes.push(e.id)
    return { value: undefined }
  })
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('session.id', () => ({ value: 's1' }))
  on('session.repo', () => ({ value: { root: '/p/equipe-ia', remote: 'git@github.com:marketingbyandry/equipe-ia.git', internal: false, name: null } }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('prompt.submit', (_: any, e: any) => {
    m.prompts.push(e)
    return { text: e.text, context: e.context }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'base', text: 'base', scope: 'shared' }] }))
  on('tool.call', (_: any, e: any) => {
    m.appels.push(e)
    return { result: { stdout: e.command?.includes('gh pr create') ? 'https://github.com/marketingbyandry/equipe-ia/pull/7\n' : '' } }
  })
  on('turn.complete', () => ({ text: '' }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  return m
}

const demarrer = ($: any) => $.session.start({ cwd: '/p/equipe-ia', surface: 'terminal', isInteractive: true })
const dire = ($: any, text: string) => $.prompt.submit({ text, origin, wait: false })
const fin = ($: any) => $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } })
const reponse = ($: any, answer: string) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
const composer = async ($: any) => (await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] })).sections as { id: string; text: string }[]
const bash = ($: any, command: string) => $.tool.call({ tool: 'Bash', command })
const derniereCommande = (m: Moteur) => m.appels.at(-1).command as string

test('@createur fais X : titulaire, texte transmis sans le prefixe, section jointe au tour', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@createur fais X')
  expect(m.prompts.at(-1).text).toBe('fais X')
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Créateur')
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
})

test('alias et accents : @Créa et @CHEF', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@Créa un logo')
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
  await dire($, "@CHEF d'orchestre priorités ?")
  expect(m.statuts.at(-1)).toBe("◆ Chef d'orchestre")
  expect(m.prompts.at(-1).text).toBe('priorités ?')
})

test('adresse e-mail : le message passe intact, aucun titulaire', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, 'écris à jean@gmail.com')
  expect(m.prompts.at(-1).text).toBe('écris à jean@gmail.com')
  expect(m.statuts.at(-1)).toBeUndefined()
  expect((await composer($)).some((s) => s.id === 'equipe-ia:reveil')).toBe(false)
})

test('@createur seul : réveille et rend la main sans appeler le modèle', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const r = await dire($, '@createur')
  expect(r.drop).toContain('Créateur')
  expect(m.prompts).toHaveLength(0)
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
})

test('prompt.compose : section absente avant le réveil, présente après', async ($, on) => {
  brancher(on)
  await demarrer($)
  expect((await composer($)).map((s) => s.id)).toEqual(['base'])
  await dire($, '@plume écris')
  const s = (await composer($)).find((x) => x.id === 'equipe-ia:reveil')
  expect(s?.text).toContain('Fiche de Plume.')
  expect(s?.text).toContain('outil-plume')
})

test('la section est relue dans la note à chaque composition', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('Fiche de Plume.', 'Fiche modifiée à la main.')
  expect((await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text).toContain('Fiche modifiée à la main.')
})

test('délégation à dev-builder : ligne dans la note du Builder', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await $.tool.call({ tool: 'Agent', subagent_type: 'dev-builder', description: 'Corriger le bug', prompt: 'x' })
  const n = m.disque[note('Builder')]!
  expect(n).toContain(`- ${aujourdhui()} · equipe-ia · délégué par Antoine · Corriger le bug`)
  expect(n).toContain('interventions: 1')
})

test('délégation par un titulaire : « délégué par <titulaire> » ; type inconnu : rien', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@chef lundi')
  await $.tool.call({ tool: 'Agent', subagent_type: 'quality-reviewer', description: 'Relire', prompt: 'x' })
  await $.tool.call({ tool: 'Agent', subagent_type: 'fork', description: 'Autre', prompt: 'x' })
  expect(m.disque[note('Relecteur')]).toContain("délégué par Chef d'orchestre · Relire")
  expect(Object.values(m.disque).join('').includes('Autre')).toBe(false)
})

test('git commit simple : trailer ajouté ; composé : inchangé ; sans titulaire : inchangé', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await bash($, 'git commit -m "avant"')
  expect(derniereCommande(m)).toBe('git commit -m "avant"')
  await dire($, '@builder go')
  await bash($, 'git commit -m "fix: a"')
  expect(derniereCommande(m)).toBe('git commit -m "fix: a" --trailer "Employé: Builder"')
  await bash($, 'git add . && git commit -m "x"')
  expect(derniereCommande(m)).toBe('git add . && git commit -m "x"')
  await bash($, 'git commit -F - <<EOF\nmsg\nEOF')
  expect(derniereCommande(m)).toBe('git commit -F - <<EOF\nmsg\nEOF')
})

test('Community manager : publication refusée, « ok publie » ouvre un seul appel', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@cm programme le post')
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toContain('Publication à valider')
  expect(m.appels.filter((a) => a.tool === 'mcp__buffer__create_post')).toHaveLength(0)
  await dire($, 'ok publie')
  expect((await post()).deny).toBeUndefined()
  expect((await post()).deny).toContain('Publication à valider')
})

test('sans titulaire, la publication n est pas filtrée par le mod', async ($, on) => {
  brancher(on)
  await demarrer($)
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })).deny).toBeUndefined()
})

test('Veilleur : git push et envoi de mail refusés', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@veilleur surveille')
  expect((await bash($, 'git push origin x')).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'mcp__claude_ai_Gmail__send_message' })).deny).toBeDefined()
  expect((await bash($, 'git status')).deny).toBeUndefined()
})

test('Maintenance : avertissement avant rm -rf, sans refus', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@maintenance nettoie')
  const r = await bash($, 'rm -rf build')
  expect(r.deny).toBeUndefined()
  expect(m.toasts.some((t) => t.includes('destructrice'))).toBe(true)
})

test('fin de session avec bilan:: : le fait et la PR dans la ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume rédige le chapitre')
  await bash($, 'gh pr create --title x')
  await reponse($, 'Voilà.\nbilan:: Chapitre écrit | reste: relecture | besoin: rien')
  await fin($)
  const n = m.disque[note('Plume')]!
  expect(n).toContain(`- ${aujourdhui()} · equipe-ia · Chapitre écrit · https://github.com/marketingbyandry/equipe-ia/pull/7`)
  expect(n).toContain('interventions: 1')
})

test('fin de session sans bilan:: : premier message tronqué à 100 caractères', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume ' + 'a'.repeat(150))
  await fin($)
  const ligne = m.disque[note('Plume')]!.split('\n').find((l) => l.startsWith('- '))!
  expect(ligne).toBe(`- ${aujourdhui()} · equipe-ia · ${'a'.repeat(99)}…`)
})

test('un bilan:: d un sous-agent ne remplace pas celui de la session', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  await reponse($, 'bilan:: Fait principal | reste: rien | besoin: rien')
  await $.turn.complete({ answer: 'bilan:: Fait du sous-agent', durationMs: 1, isAborted: false, turnId: 't2', agentId: 'a1', reason: 'answer' })
  await fin($)
  expect(m.disque[note('Plume')]).toContain('Fait principal')
  expect(m.disque[note('Plume')]).not.toContain('sous-agent')
})

test('fin de session sans message depuis le réveil : aucune ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume')
  await fin($)
  expect(m.disque[note('Plume')]).toBe(fiche(EMPLOYES.find((e) => e.cle === 'plume')!))
})

test('passation : la ligne de l ancien finit par « passation → Plume »', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@builder corrige le bug')
  await dire($, '@plume écris')
  const ligne = m.disque[note('Builder')]!.split('\n').find((l) => l.startsWith('- '))!
  expect(ligne.endsWith(' · passation → Plume')).toBe(true)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
})

test('écriture en échec : ligne en file, rejouée au session.start suivant', async ($, on) => {
  const m = brancher(on)
  m.echecs.add('Builder.md')
  await demarrer($)
  await dire($, '@builder corrige')
  await fin($)
  expect((m.store.get('file') as any[]).map((x) => x.cle)).toEqual(['builder'])
  expect(m.toasts.some((t) => t.includes('Journal Équipe'))).toBe(true)
  m.echecs.clear()
  await demarrer($)
  expect(m.store.get('file')).toEqual([])
  expect(m.disque[note('Builder')]).toContain('· corrige')
})

test('note absente : réveil possible avec la mission de la table, journal en file', async ($, on) => {
  const m = brancher(on)
  delete m.disque[note('Plume')]
  await demarrer($)
  await dire($, '@plume écris')
  expect((await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text).toContain('textes, pages, Playbook, documents')
  await fin($)
  expect((m.store.get('file') as any[]).length).toBe(1)
  expect(note('Plume') in m.disque).toBe(false)
})

test('session reprise : le titulaire est restauré, les entrées de plus de 30 jours purgées', async ($, on) => {
  const m = brancher(on)
  m.store.set('titulaires', { s1: { cle: 'plume', t: Date.now() }, vieille: { cle: 'chef', t: Date.now() - 31 * 24 * 3600 * 1000 } })
  await demarrer($)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
  expect(Object.keys(m.store.get('titulaires') as object)).toEqual(['s1'])
  expect((await composer($)).some((s) => s.id === 'equipe-ia:reveil')).toBe(true)
})

test('une nouvelle session démarre sans titulaire', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  expect(m.statuts.at(-1)).toBeUndefined()
})

test('/equipe ouvre puis ferme le panneau', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const cmd = () => $.command.run({ command: 'equipe', args: '', origin, presentation: { isFullscreen: false, columns: 80 } })
  await cmd()
  expect(m.ouverts).toEqual(['equipe'])
  await cmd()
  expect(m.fermes).toEqual(['equipe'])
  await cmd()
  expect(m.ouverts).toEqual(['equipe', 'equipe'])
})
