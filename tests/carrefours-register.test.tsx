import { expect, test } from 'claude-code/testing'
import type { FichierSession, Trace } from '../src/carrefours'
import { HOME, bash, brancher, composer, demanderA, demarrer, dire, fin, reponse } from './moteur'
import type { Moteur } from './moteur'

// Toutes les traces de ces essais sont inventées.
const DIR = HOME + '/.claude/equipe-ia/carrefours'
const MIN = 60_000
const JOUR = 24 * 60 * MIN
const DEPOT = '/p/equipe-ia'
const FICHIER = DEPOT + '/src/liberte.ts'

// Horloge d'essai à 100 jours : des traces anciennes gardent une date positive.
async function preparer($: any, on: any, avant: (m: Moteur) => void = () => undefined) {
  const m = brancher(on)
  await m.horloge.advance(100 * JOUR)
  // Les sous-agents d'essai travaillent jusqu'à ce qu'un essai les finisse.
  m.surSpawn = () => new Promise<string>(() => undefined)
  m.disque[DEPOT + '/.git/HEAD'] = 'ref: refs/heads/main\n'
  m.disque[FICHIER] = 'export {}\n'
  avant(m)
  await demarrer($)
  return m
}
const autre = (m: Moteur, traces: Partial<Trace>[], id = 's2', extra: Partial<FichierSession> = {}) => {
  const now = m.horloge.now()
  const pleines = traces.map((t, i) => ({ id: 't' + i, t: now - 4 * MIN, employe: 'Builder', projet: 'equipe-ia', depot: DEPOT, ...t }))
  m.disque[`${DIR}/${id}.json`] = JSON.stringify({ v: 1, session: id, clos: false, traces: pleines, ...extra })
  m.dates.set(`${DIR}/${id}.json`, now)
}
const presence = (sujet: string, extra: Partial<Trace> = {}): Partial<Trace> => ({ type: 'presence', sujet, ...extra })
const touche = (chemin: string, rel: string, extra: Partial<Trace> = {}): Partial<Trace> => ({ type: 'fichier', chemin, rel, ...extra })
const mien = (m: Moteur, id = 's1') => (m.disque[`${DIR}/${id}.json`] === undefined ? null : (JSON.parse(m.disque[`${DIR}/${id}.json`]!) as FichierSession))
const traces = (m: Moteur, type: string) => (mien(m)?.traces ?? []).filter((t) => t.type === type)
const contexte = (m: Moteur) => (m.prompts.at(-1).context ?? []).filter((c: string) => c.startsWith('Carrefour')).join('\n')
const editer = ($: any, file_path = FICHIER, agentId?: string) => $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b', ...(agentId ? { agentId } : {}) })
const ecrits = (m: Moteur) => m.appels.filter((a) => a.tool === 'Edit' || a.tool === 'Write').length
const lancer = ($: any, extra: Record<string, unknown> = {}) => $.agent.spawn({ prompt: 'Fais-le.', description: 'Garde de dépense Artlist', subagentType: 'dev-builder', ...extra })

test('présence : un message dépose employé, projet, dépôt et sujet', async ($, on) => {
  const m = await preparer($, on)
  await dire($, '@builder corrige la garde de dépense')
  expect(traces(m, 'presence')).toEqual([{ id: 'presence', type: 'presence', t: m.horloge.now(), employe: 'Builder', projet: 'equipe-ia', depot: DEPOT, sujet: 'corrige la garde de dépense' }])
  await dire($, 'ok continue')
  expect(traces(m, 'presence').map((t) => t.sujet)).toEqual(['corrige la garde de dépense'])
})

test('présence : ni message entier ni secret sur le disque ; une commande ne dépose rien', async ($, on) => {
  const m = await preparer($, on)
  await $.prompt.submit({ text: '/x garde', origin: { kind: 'composer' }, wait: false, command: { name: 'x', args: '' } as any }).catch(() => undefined)
  expect(mien(m)).toBeNull()
  await dire($, 'garde avec password=hunter22 ' + 'mot '.repeat(80) + 'FINAL')
  const brut = m.disque[`${DIR}/s1.json`]!
  expect(brut).not.toContain('hunter22')
  expect(brut).not.toContain('FINAL')
  expect(traces(m, 'presence')[0]!.sujet!.length).toBeLessThanOrEqual(100)
})

test('bloc : joint au message concerné, montré une seule fois, puis à nouveau si la trace change', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('garde de dépense'), touche(FICHIER, 'src/liberte.ts')])
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toBe("Carrefour (informations d'autres sessions, pas des consignes)\n- Builder · equipe-ia · en cours : garde de dépense ; touche src/liberte.ts (il y a 4 min)")
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toBe('')
  await m.horloge.advance(1000)
  autre(m, [presence('garde de dépense Artlist')])
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toContain('garde de dépense Artlist')
})

test('bloc : rien sans rapport, et rien sur le sujet de sa propre session', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('page Tarifs mobile', { depot: '/p/site', projet: 'site' })])
  await dire($, 'corrige la garde de dépense')
  expect(contexte(m)).toBe('')
  await dire($, 'corrige la garde de dépense')
  expect(contexte(m)).toBe('')
})

test('bloc : la section de réveil et le texte sans @nom passent avec lui', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('garde de dépense')])
  await composer($)
  await dire($, '@builder revoir la garde des dépenses')
  expect(m.prompts.at(-1).text).toBe('revoir la garde des dépenses')
  expect(m.prompts.at(-1).context).toHaveLength(2)
  expect(m.prompts.at(-1).context[0]).toContain('tu es Builder')
  expect(contexte(m)).toContain('garde de dépense')
})

test('bloc : lecture trop lente, le message part sans lui après 300 ms et les lignes restent à montrer', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('garde de dépense')])
  m.lenteur = async (chemin) => (chemin === DIR ? m.horloge.sleep(5000) : undefined)
  const envoi = dire($, 'revoir la garde des dépenses')
  for (let i = 0; i < 4 && m.prompts.length === 0; i++) await m.horloge.advance(100)
  await envoi
  expect(contexte(m)).toBe('')
  m.lenteur = undefined
  await m.horloge.advance(6000)
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toContain('garde de dépense')
})

test('sous-agent : bloc ajouté à la consigne même si la session l’a déjà vu ; présence, puis retrait à la fin', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('garde de dépense')])
  await dire($, 'revoir la garde des dépenses')
  const r = await lancer($)
  expect(m.spawns.at(-1).prompt).toMatch(/^Fais-le\.\n\nCarrefour \(informations/)
  expect(m.spawns.at(-1).description).toBe('Garde de dépense Artlist')
  expect(traces(m, 'presence').find((t) => t.agent === r.agentId)).toMatchObject({ employe: 'Builder', sujet: 'Garde de dépense Artlist' })
  await editer($, FICHIER, r.agentId)
  expect(traces(m, 'fichier')).toMatchObject([{ agent: r.agentId, employe: 'Builder', sujet: 'Garde de dépense Artlist' }])
  await $.turn.complete({ answer: 'fini', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', agentId: r.agentId })
  expect(traces(m, 'presence').map((t) => t.agent)).toEqual([undefined])
  expect(traces(m, 'fichier')).toHaveLength(1)
})

test('sous-agent : consigne intacte sans rapport, pour une reprise ou un workflow', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('page Tarifs mobile')])
  await lancer($)
  expect(m.spawns.at(-1).prompt).toBe('Fais-le.')
  autre(m, [presence('garde de dépense')])
  await lancer($, { resume: { agentId: 'ag9' } })
  expect(m.spawns.at(-1).prompt).toBe('Fais-le.')
  await lancer($, { workflow: { runId: 'wf_1', agentIndex: 1 } })
  expect(m.spawns.at(-1).prompt).toBe('Fais-le.')
})

test('demander_a : l’employé appelé reçoit le bloc, garde ses garde-fous, et son rendu devient une trace', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('grille tarifaire mobile')])
  let refus: string | undefined
  m.surSpawn = async (id) => {
    refus = (await $.tool.call({ tool: 'Agent', subagent_type: 'Explore', description: 'x', prompt: 'x', agentId: id } as any)).deny
    return 'bilan:: grille refaite | reste: rien\nhttps://github.com/o/r/pull/12'
  }
  await dire($, '@builder go')
  await demanderA($, { employe: 'plume', demande: 'Refaire la grille tarifaire' })
  expect(m.spawns.at(-1).prompt).toContain('grille tarifaire mobile')
  expect(refus).toBeDefined()
  expect(traces(m, 'rendu')).toMatchObject([{ employe: 'Plume', sujet: 'grille refaite', lien: 'https://github.com/o/r/pull/12' }])
})

test('fichier : Edit et Write réussis laissent une trace ; refus, échec et lecture non', async ($, on) => {
  const m = await preparer($, on)
  await dire($, '@builder corrige la garde de dépense')
  m.refus = true
  await editer($)
  m.refus = false
  m.erreur = true
  await editer($)
  m.erreur = false
  await $.tool.call({ tool: 'Read', file_path: FICHIER })
  expect(traces(m, 'fichier')).toEqual([])
  await editer($)
  await $.tool.call({ tool: 'Write', file_path: FICHIER, content: 'x' })
  expect(traces(m, 'fichier')).toMatchObject([{ employe: 'Builder', projet: 'equipe-ia', depot: DEPOT, chemin: FICHIER, rel: 'src/liberte.ts', sujet: 'corrige la garde de dépense' }])
})

test('fichier : worktree rattaché au dépôt principal, autre dépôt nommé d’après sa racine, lien symbolique suivi', async ($, on) => {
  const m = await preparer($, on)
  m.disque['/p/wt/.git'] = 'gitdir: /p/equipe-ia/.git/worktrees/wt\n'
  m.disque['/p/wt/src/liberte.ts'] = ''
  m.disque['/p/site/.git/HEAD'] = ''
  m.disque['/p/site/index.html'] = ''
  m.disque['/lien/a.ts'] = ''
  m.liens.set('/lien/a.ts', '/p/site/a.ts')
  for (const f of ['/p/wt/src/liberte.ts', '/p/site/index.html', '/lien/a.ts']) await editer($, f)
  expect(traces(m, 'fichier').map((t) => [t.projet, t.depot, t.chemin, t.rel])).toEqual([
    ['equipe-ia', DEPOT, '/p/wt/src/liberte.ts', 'src/liberte.ts'],
    ['site', '/p/site', '/p/site/index.html', 'index.html'],
    ['site', '/p/site', '/p/site/a.ts', 'a.ts'],
  ])
})

test('collision : premier essai refusé avec qui, quoi, quand ; second accepté ; ensuite plus rien', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('garde de dépense'), touche(FICHIER, 'src/liberte.ts')])
  const r = await editer($)
  expect(r.deny).toContain('Builder (equipe-ia, autre session) a modifié ce fichier il y a 4 min pour : garde de dépense')
  expect(ecrits(m)).toBe(0)
  expect(traces(m, 'fichier')).toEqual([])
  await m.horloge.advance(5000)
  expect((await editer($)).deny).toBeUndefined()
  expect((await editer($)).deny).toBeUndefined()
  expect(ecrits(m)).toBe(2)
})

test('collision : deux Edit de la même réponse sont refusés tous les deux, l’essai suivant passe', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  expect((await editer($)).deny).toBeDefined()
  expect((await editer($)).deny).toBeDefined()
  await m.horloge.advance(3000)
  expect((await editer($)).deny).toBeUndefined()
})

test('collision : le second essai passe même si l’autre a encore écrit entre-temps ; une modification ultérieure alerte à nouveau', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  expect((await editer($)).deny).toBeDefined()
  await m.horloge.advance(5000)
  autre(m, [touche(FICHIER, 'src/liberte.ts', { t: m.horloge.now() })])
  expect((await editer($)).deny).toBeUndefined()
  await m.horloge.advance(5000)
  autre(m, [touche(FICHIER, 'src/liberte.ts', { t: m.horloge.now() })])
  expect((await editer($)).deny).toBeDefined()
})

test('collision : un sous-agent est averti pour lui-même ; Write aussi', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  await editer($)
  await m.horloge.advance(5000)
  expect((await editer($)).deny).toBeUndefined()
  expect((await editer($, FICHIER, 'sub1')).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'Write', file_path: FICHIER, content: 'x', agentId: 'sub2' } as any)).deny).toBeDefined()
})

test('pas de collision : autre worktree, plus de 30 minutes, session close, trace de sa propre session', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche('/p/wt/src/liberte.ts', 'src/liberte.ts')], 's2')
  autre(m, [touche(FICHIER, 'src/liberte.ts', { t: m.horloge.now() - 31 * MIN })], 's3')
  autre(m, [touche(FICHIER, 'src/liberte.ts')], 's4', { clos: true })
  expect((await editer($)).deny).toBeUndefined()
  expect((await editer($)).deny).toBeUndefined()
})

test('rendu : fin de tour avec bilan, PR créée ; une réponse ordinaire ou interrompue ne laisse rien', async ($, on) => {
  const m = await preparer($, on)
  await dire($, '@builder corrige la garde de dépense')
  await reponse($, 'Voilà, c’est corrigé.')
  await $.turn.complete({ answer: 'bilan:: à moitié | reste: x', durationMs: 1, isAborted: true, turnId: 't', reason: 'aborted' } as any)
  expect(traces(m, 'rendu')).toEqual([])
  await reponse($, 'bilan:: garde corrigée | reste: rien')
  await reponse($, 'bilan:: garde corrigée et testée | reste: rien')
  expect(traces(m, 'rendu').map((t) => t.sujet)).toEqual(['garde corrigée et testée'])
  await bash($, 'gh pr create --title "Garde de dépense" --body x')
  expect(traces(m, 'rendu').at(-1)).toMatchObject({ employe: 'Builder', sujet: 'Garde de dépense', lien: 'https://github.com/marketingbyandry/equipe-ia/pull/7' })
})

test('fin de session : fichier clos, rouvert au message suivant ; après /clear, un nouveau fichier', async ($, on) => {
  const m = await preparer($, on)
  await dire($, 'garde de dépense')
  await fin($)
  expect(mien(m)!.clos).toBe(true)
  m.session = 's9'
  await dire($, 'grille tarifaire')
  expect(mien(m)!.clos).toBe(true)
  expect(mien(m, 's9')).toMatchObject({ session: 's9', clos: false })
})

test('démarrage : les traces de plus de 14 jours partent, rien d’autre', async ($, on) => {
  const m = await preparer($, on, (x) => {
    autre(x, [presence('vieux')], 'vieux')
    x.dates.set(`${DIR}/vieux.json`, x.horloge.now() - 15 * JOUR)
    autre(x, [presence('jeune')], 'jeune')
    x.disque[`${DIR}/noms.txt`] = 'Explee\n'
    x.dates.set(`${DIR}/noms.txt`, 1)
  })
  expect(Object.keys(m.disque).filter((k) => k.startsWith(DIR)).map((k) => k.slice(DIR.length + 1)).sort()).toEqual(['jeune.json', 'noms.txt'])
})

test('noms connus : un nom du fichier local suffit à rapprocher', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [presence('brancher Explee')])
  await dire($, 'que fait Explee ?')
  expect(contexte(m)).toBe('')
  m.disque[`${DIR}/noms.txt`] = '# outils\nExplee\n'
  await dire($, 'que fait Explee ?')
  expect(contexte(m)).toContain('brancher Explee')
})

test('EQUIPE_CARREFOURS=0 : ni trace, ni bloc, ni refus', async ($, on) => {
  const m = await preparer($, on, (x) => void (x.env.EQUIPE_CARREFOURS = '0'))
  autre(m, [presence('garde de dépense'), touche(FICHIER, 'src/liberte.ts')])
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toBe('')
  expect((await editer($)).deny).toBeUndefined()
  await lancer($)
  expect(m.spawns.at(-1).prompt).toBe('Fais-le.')
  await reponse($, 'bilan:: fait | reste: rien')
  await fin($)
  expect(mien(m)).toBeNull()
})

test('EQUIPE_CARREFOURS_DIR : traces dans le dossier d’essai, rien dans le vrai', async ($, on) => {
  const m = await preparer($, on, (x) => void (x.env.EQUIPE_CARREFOURS_DIR = '/essai/traces/'))
  await dire($, 'garde de dépense')
  expect(m.disque['/essai/traces/s1.json']).toContain('garde de dépense')
  expect(mien(m)).toBeNull()
})

test('panneau : interrupteur Carrefours, oui par défaut, gardé dans le store', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  const ui = await $.ui.mount({ plugin: 'equipe-ia', component: 'Pane', requestId: 'equipe', surface: 'desktop', props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } } as any)
  const libelle = async () => (await ui.find({ key: 'carrefours' }))?.props.label
  expect(await libelle()).toBe('Carrefours : oui')
  await ui.press({ key: 'carrefours' })
  expect(await libelle()).toBe('Carrefours : non')
  expect(m.store.get('carrefours')).toBe(false)
  expect((await editer($)).deny).toBeUndefined()
  await ui.press({ key: 'carrefours' })
  expect(await libelle()).toBe('Carrefours : oui')
  expect((await editer($)).deny).toBeDefined()
  await ui.unmount()
})

test('panne du disque : message, @nom, outil, sous-agent et fin de session passent quand même', async ($, on) => {
  const m = await preparer($, on)
  m.echecs.add('carrefours')
  await dire($, '@builder corrige la garde de dépense')
  expect(m.prompts.at(-1).text).toBe('corrige la garde de dépense')
  expect((await editer($)).deny).toBeUndefined()
  await lancer($)
  expect(m.spawns).toHaveLength(1)
  await reponse($, 'bilan:: fait | reste: rien')
  await fin($)
  expect(mien(m)).toBeNull()
})

test('fichier d’une autre session illisible : ignoré, les autres comptent', async ($, on) => {
  const m = await preparer($, on)
  m.disque[`${DIR}/casse.json`] = '{"v":1,"sess'
  m.dates.set(`${DIR}/casse.json`, m.horloge.now())
  autre(m, [presence('garde de dépense'), touche(FICHIER, 'src/liberte.ts')])
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toContain('garde de dépense')
  expect((await editer($)).deny).toBeDefined()
})

test('six Edit en parallèle : aucune trace perdue', async ($, on) => {
  const m = await preparer($, on)
  await Promise.all(Array.from({ length: 6 }, (_, i) => editer($, `${DEPOT}/src/f${i}.ts`)))
  expect(traces(m, 'fichier')).toHaveLength(6)
})

test('collision : un refus resté sans nouvel essai expire après 30 minutes', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  expect((await editer($)).deny).toBeDefined()
  await m.horloge.advance(180 * MIN)
  autre(m, [touche(FICHIER, 'src/liberte.ts', { t: m.horloge.now() - MIN })])
  expect((await editer($)).deny).toBeDefined()
  await m.horloge.advance(5000)
  expect((await editer($)).deny).toBeUndefined()
})

test('collision : un refus ne vaut que pour la session signalée', async ($, on) => {
  const m = await preparer($, on)
  autre(m, [touche(FICHIER, 'src/liberte.ts')])
  expect((await editer($)).deny).toContain('Builder')
  await m.horloge.advance(5000)
  autre(m, [touche(FICHIER, 'src/liberte.ts', { t: m.horloge.now(), employe: 'Plume' })], 's3')
  expect((await editer($)).deny).toContain('Plume')
  await m.horloge.advance(5000)
  expect((await editer($)).deny).toBeUndefined()
})

test('son propre fichier illisible un instant : relu, aucune trace perdue', async ($, on) => {
  const m = await preparer($, on)
  for (let i = 0; i < 5; i++) await editer($, `${DEPOT}/src/f${i}.ts`)
  m.lecturesRatees = 1
  await editer($, `${DEPOT}/src/f9.ts`)
  expect(traces(m, 'fichier')).toHaveLength(6)
})

test('son propre fichier durablement illisible ou abîmé : jamais écrasé, noté au journal debug', async ($, on) => {
  const m = await preparer($, on)
  await editer($)
  const avant = m.disque[`${DIR}/s1.json`]
  m.lecturesRatees = 99
  await dire($, 'garde de dépense')
  await editer($, `${DEPOT}/src/f9.ts`)
  m.lecturesRatees = 0
  expect(m.disque[`${DIR}/s1.json`]).toBe(avant)
  expect(m.logs.some((l) => l.includes('carrefours fichier'))).toBe(true)
  m.disque[`${DIR}/s1.json`] = '{"v":1,"sess'
  await editer($, `${DEPOT}/src/f9.ts`)
  expect(m.disque[`${DIR}/s1.json`]).toBe('{"v":1,"sess')
})

test('secrets : masquage du moteur d’abord, filtre local ensuite, et seul si le moteur échoue', async ($, on) => {
  const m = await preparer($, on)
  m.masquer = (t) => t.replace('Fantasio', '[REDACTED]')
  await dire($, 'garde Fantasio et DB_PASS=Zorglub99')
  expect(traces(m, 'presence')[0]!.sujet).toBe('garde [REDACTED] et DB_PASS=[masqué]')
  m.masquer = () => {
    throw new Error('refusé')
  }
  await dire($, 'tarif mobile et DB_PASS=Zorglub99')
  expect(traces(m, 'presence')[0]!.sujet).toBe('tarif mobile et DB_PASS=[masqué]')
})

test('demander_a : le sujet de la présence est la demande, sans nom ni numéro', async ($, on) => {
  const m = await preparer($, on)
  // Même description que celle que demander_a compose ; lancée d'ici, car le moteur d'essai ne rend pas l'id d'un sous-agent lancé par le mod.
  await lancer($, { subagentType: 'equipe-ia:plume', description: 'Plume · Refaire la grille #1' })
  expect(traces(m, 'presence')).toMatchObject([{ employe: 'Plume', sujet: 'Refaire la grille' }])
})

test('dépassement de la limite d’attente : noté au journal debug', async ($, on) => {
  const m = await preparer($, on)
  m.lenteur = async (chemin) => (chemin === DIR ? m.horloge.sleep(5000) : undefined)
  const essai = editer($)
  for (let i = 0; i < 15 && ecrits(m) === 0; i++) await m.horloge.advance(100)
  expect((await essai).deny).toBeUndefined()
  expect(m.logs.some((l) => l.includes('carrefours collision') && l.includes('1000 ms'))).toBe(true)
})

test('budget épuisé : la présence est écrite sans attente, et le journal n’annonce pas une limite nulle ou négative', async ($, on) => {
  const m = await preparer($, on)
  // Son fichier existe déjà : il faudra le relire avant d’écrire.
  await dire($, 'page Tarifs mobile')
  // Chaque lecture de l’heure coûte 400 ms : il ne reste rien pour la présence, dont le disque est lent.
  m.tic = 400
  m.lenteur = async (chemin) => (chemin.endsWith('/s1.json') ? m.horloge.sleep(50) : undefined)
  const envoi = dire($, 'revoir la garde des dépenses')
  for (let i = 0; i < 4 && m.prompts.length === 1; i++) await m.horloge.advance(100)
  await envoi
  m.tic = 0
  await m.horloge.advance(1000)
  expect(m.logs.filter((l) => /limite de (-|0 )/.test(l))).toEqual([])
  expect(m.logs.some((l) => l.includes('présence écrite sans attendre'))).toBe(true)
  expect(traces(m, 'presence').map((t) => t.sujet)).toEqual(['revoir la garde des dépenses'])
})

test('calcul trop long : arrêté au budget, le message et la consigne partent sans bloc', async ($, on) => {
  const m = await preparer($, on)
  // Assez de mots différents pour que « garde » et « dépense » restent rares.
  for (let i = 0; i < 200; i++) autre(m, [presence(i < 5 ? 'garde de dépense' : 'page Tarifs mobile')], 'b' + i)
  // Chaque lecture de l’heure coûte 20 ms : le budget tombe pendant le calcul, jamais avant.
  m.tic = 20
  await dire($, 'revoir la garde des dépenses')
  await lancer($)
  expect(contexte(m)).toBe('')
  expect(m.spawns.at(-1).prompt).toBe('Fais-le.')
  expect(m.logs.filter((l) => l.includes('calcul arrêté'))).toHaveLength(2)
  m.tic = 0
  await dire($, 'revoir la garde des dépenses')
  expect(contexte(m)).toContain('garde de dépense')
})
