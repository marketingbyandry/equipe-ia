import { mock } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'

export const HOME = '/Users/andry'
export const EQ = HOME + '/Documents/Obsidian Vault/Agents HQ/Équipe'
export const note = (nom: string) => `${EQ}/${nom}.md`
export const origin = { kind: 'composer' } as const
export const aujourdhui = () => new Intl.DateTimeFormat('sv-SE').format(new Date())

export const fiche = (e: (typeof EMPLOYES)[number]) =>
  `---\ntype: employe\nnom: ${e.nom}\ncle: ${e.cle}\nliberte: ${e.liberte}\nmots_cles: [${e.motsCles.join(', ')}]\noutils: [outil-${e.cle}]\ninterventions: 0\nderniere: ""\n---\n\n# ${e.nom}\n\n## Fiche\nFiche de ${e.nom}.\n\n## Règles apprises\n\n## Journal\n<!-- equipe:journal -->\n`

declare function setTimeout(fn: () => void, ms?: number): unknown
export const attendre = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))

export type Moteur = {
  disque: Record<string, string>
  store: Map<string, unknown>
  env: Record<string, string>
  statuts: (string | undefined)[]
  toasts: string[]
  // Lignes de `$.ui.log` (transcript ou debug).
  logs: string[]
  appels: any[]
  prompts: any[]
  echecs: Set<string>
  ouverts: string[]
  fermes: string[]
  // Versions des fichiers et des clés du store (absent : 1 si présent, 0 sinon), comme `ifVersion` les lit.
  versions: Map<string, number>
  // Appelé juste avant chaque écriture : simule un autre écrivain qui passe entre la lecture et l'écriture.
  avant?: (cible: string) => void
  // Le moteur refuse les appels d'outil (hors le mod) : une délégation refusée ne doit rien journaliser.
  refus?: boolean
  // L'outil s'exécute et échoue.
  erreur?: boolean
  // Fait attendre la lecture d'un dossier ou d'un fichier, et l'écriture d'un fichier (une fin d'appel reste en route pendant que l'horloge avance).
  lenteur?: (chemin: string) => Promise<void>
  // Millisecondes que coûte chaque lecture de l'heure (`clock.now`) : un calcul long, sans attendre pour de vrai.
  tic: number
  session: string
  // Nombre de lectures du fichier de traces de s1 qui échouent.
  lecturesRatees: number
  // Ce que `$.session.redact` rend.
  masquer: (texte: string) => string
  // Dates de modification des fichiers (défaut : le numéro de version) et liens symboliques suivis par `resolve`.
  dates: Map<string, number>
  liens: Map<string, string>
  // Sous-agents lancés par le mod ; `surSpawn` joue leur vie (appels d'outils, réponse finale) une fois l'id rendu.
  spawns: any[]
  surSpawn?: (id: string, spawn: any) => Promise<Vie | void> | Vie | void
  // Fin d'un run de sous-agent : le moteur ne lève pas agent.report (non vérifié : le run tenu par un travail en arrière-plan, index.d.ts:919), ou le lève après turn.complete (voir finirSousAgent).
  sansRapport?: boolean
  rapportApres?: boolean
  // Avertissement de la revue d'auto mode sur les rapports (index.d.ts:509).
  avertissement?: string
  // Réponses des hooks à agent.report, et rapports non consommés, que le moteur livrerait (voir finirSousAgent).
  rapports?: any[]
  livraisonsMoteur?: string[]
  // Remise du mod refusée : message (`$.prompt.submit` d'un plugin), note (`$.session.append`).
  messageRefuse?: boolean
  // Millisecondes d'attente d'un message du mod avant d'entrer (ou d'être refusé) : avec `wait: false`, il passe après les outils en cours et l'appel ne se résout qu'à son entrée (index.d.ts:14168-14179).
  envoiLent?: number
  noteRefusee?: boolean
  // Notes ajoutées par le mod (`$.session.append`).
  notes?: any[]
  agents: any[]
  agentsEnPanne?: boolean
  // Lectures de la liste des agents (`agent.list`).
  listes: number
  horloge: ReturnType<typeof mock.clock>
  outilsDeclares: any[]
  // Types d'agents enregistrés par le mod (nom complet -> spec) et noms des outils que `tool.list` rend.
  types: Map<string, any>
  outilsListe: string[]
  // Événements dont le mod a demandé une nouvelle réponse (`$.ui.invalidate`).
  invalidations: string[]
}

// Le moteur sous le mod : disque et store en mémoire ; l'état des atomes est celui du kit.
export function brancher(on: any): Moteur {
  const horloge = mock.clock(((evenement: string, fn: any) =>
    on(evenement, evenement !== 'clock.now' ? fn : async (...args: any[]) => {
      if (m.tic > 0) await horloge.advance(m.tic)
      return fn(...args)
    })) as any)
  const m: Moteur = { disque: {}, store: new Map(), env: {}, statuts: [], toasts: [], logs: [], appels: [], prompts: [], echecs: new Set(), ouverts: [], fermes: [], versions: new Map(), spawns: [], agents: [], listes: 0, outilsDeclares: [], types: new Map(), outilsListe: [], invalidations: [], tic: 0, session: 's1', lecturesRatees: 0, masquer: (t) => t, dates: new Map(), liens: new Map(), horloge }
  for (const e of EMPLOYES) m.disque[note(e.nom)] = fiche(e)
  // Boîte réelle du Marketeur (HubSpot CRM, comme dans le coffre) : son e-mailing HubSpot est dans sa boîte, hors de celle des autres (garde hors boîte de la PR #20).
  m.disque[note('Marketeur')] = m.disque[note('Marketeur')]!.replace('outils: [outil-marketeur]', 'outils: [outil-marketeur, "HubSpot CRM"]')
  on('fs.exists', (_: any, e: any) => ({ value: e.path in m.disque }))
  on('session.redact', (_: any, e: any) => ({ value: m.masquer(e.text) }))
  on('fs.read', async (_: any, e: any) => {
    await m.lenteur?.(e.path)
    if (m.lecturesRatees > 0 && e.path.endsWith('/s1.json')) {
      m.lecturesRatees--
      throw new Error('EIO')
    }
    if (e.path in m.disque) return { value: m.disque[e.path] }
    throw new Error('ENOENT ' + e.path)
  })
  const version = (k: string) => (k in m.disque ? (m.versions.get(k) ?? 1) : 0)
  on('fs.stat', (_: any, e: any) => {
    if (!(e.path in m.disque)) {
      if (Object.keys(m.disque).some((k) => k.startsWith(e.path + '/'))) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, ...(e.resolve ? { realPath: e.path } : {}) } }
      throw new Error('ENOENT ' + e.path)
    }
    return { value: { kind: 'file', size: m.disque[e.path]!.length, mtimeMs: 0, isLink: false, version: version(e.path), ...(e.resolve ? { realPath: m.liens.get(e.path) ?? e.path } : {}) } }
  })
  on('fs.write', async (_: any, e: any) => {
    await m.lenteur?.(e.path)
    m.avant?.(e.path)
    if ([...m.echecs].some((x) => e.path.includes(x))) throw new Error('EACCES')
    if (e.ifVersion !== undefined && version(e.path) !== e.ifVersion) return { value: { isSet: false, version: version(e.path) } }
    const v = version(e.path) + 1
    m.disque[e.path] = e.text
    m.versions.set(e.path, v)
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: v } }
  })
  on('fs.remove', (_: any, e: any) => {
    if (!(e.path in m.disque)) throw new Error('ENOENT ' + e.path)
    delete m.disque[e.path]
    return { value: undefined }
  })
  // Entrées directes d'un dossier : fichiers et sous-dossiers (premier segment du chemin restant).
  on('fs.list', async (_: any, e: any) => {
    await m.lenteur?.(e.path)
    if ([...m.echecs].some((x) => e.path.includes(x))) throw new Error('EACCES')
    const noms = new Map<string, string>()
    for (const k of Object.keys(m.disque)) {
      if (!k.startsWith(e.path + '/')) continue
      const [premier, ...suite] = k.slice(e.path.length + 1).split('/')
      noms.set(premier!, suite.length > 0 ? 'dir' : 'file')
    }
    return { value: [...noms].map(([name, kind]) => ({ name, kind, size: 0, mtimeMs: kind === 'file' ? (m.dates.get(`${e.path}/${name}`) ?? m.versions.get(`${e.path}/${name}`) ?? 0) : 0, isLink: false })) }
  })
  const versionStore = (k: string) => (m.store.has(k) ? (m.versions.get('store:' + k) ?? 1) : 0)
  on('store.get', (_: any, e: any) => ({ value: m.store.get(e.key), version: versionStore(e.key) }))
  on('store.set', (_: any, e: any) => {
    m.avant?.('store:' + e.key)
    if (e.ifVersion !== undefined && versionStore(e.key) !== e.ifVersion) return { value: { isSet: false, version: versionStore(e.key) } }
    const v = versionStore(e.key) + 1
    m.store.set(e.key, structuredClone(e.value))
    m.versions.set('store:' + e.key, v)
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: v } }
  })
  on('ui.status', (_: any, e: any) => {
    m.statuts.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_: any, e: any) => {
    m.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.log', (_: any, e: any) => {
    m.logs.push(e.text)
    return { value: undefined }
  })
  on('ui.open', (_: any, e: any) => {
    m.ouverts.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_: any, e: any) => {
    m.fermes.push(e.id)
    return { value: undefined }
  })
  on('env.get', (_: any, e: any) => ({ value: e.name === 'HOME' ? HOME : m.env[e.name] }))
  on('session.id', () => ({ value: m.session }))
  on('session.cwd', () => ({ value: '/p/equipe-ia' }))
  on('session.repo', () => ({ value: { root: '/p/equipe-ia', remote: 'git@github.com:marketingbyandry/equipe-ia.git', internal: false, name: null } }))
  on('command.register', (_: any, e: any) => ({ value: { command: e.name } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('prompt.submit', async (_: any, e: any) => {
    if (m.envoiLent !== undefined && e.origin?.kind === 'plugin') await m.horloge.sleep(m.envoiLent)
    m.prompts.push(e)
    if (m.messageRefuse && e.origin?.kind === 'plugin') return { drop: 'refusé' }
    return { text: e.text, context: e.context }
  })
  on('prompt.compose', () => ({ sections: [{ id: 'base', text: 'base', scope: 'shared' }] }))
  on('tool.call', (_: any, e: any) => {
    m.appels.push(e)
    if (m.refus) return { deny: 'refusé' }
    if (m.erreur) return { result: undefined, isError: true, text: 'échec' }
    return { result: { stdout: e.command?.includes('gh pr create') ? 'https://github.com/marketingbyandry/equipe-ia/pull/7\n' : '' } }
  })
  on('tool.register', (_: any, e: any) => {
    m.outilsDeclares.push(e)
    return { value: { tool: 'mcp__equipe-ia__' + e.name } }
  })
  on('agent.register', (_: any, e: any) => {
    m.types.set('equipe-ia:' + e.name, e)
    return { value: { agent: 'equipe-ia:' + e.name } }
  })
  on('tool.list', () => ({ value: m.outilsListe.map((name) => ({ name, description: '', mcp: name.startsWith('mcp__') })) }))
  on('agent.list', () => {
    m.listes++
    if (m.agentsEnPanne) throw new Error('liste illisible')
    return { value: m.agents }
  })
  // Un sous-agent du mod : le moteur d'essai le liste, joue sa vie (`surSpawn`) puis rend sa réponse par son turn.complete.
  on('agent.spawn', (_: any, e: any) => {
    m.spawns.push(e)
    const id = 'ag' + m.spawns.length
    m.agents.push({ id, description: e.description, type: e.subagent_type, status: 'running', spawnedBy: 'equipe-ia', kind: 'local_agent' })
    setTimeout(async () => finirSousAgent(m, id, e.subagent_type, (await m.surSpawn?.(id, e)) ?? ''), 0)
    return { model: 'sonnet', agentId: id }
  })
  on('agent.report', (_: any, e: any) => ({ text: e.text, review: m.avertissement ? 'flagged' : 'off', ...(m.avertissement ? { warning: m.avertissement } : {}) }))
  on('session.info', () => ({ value: { transcriptPath: '/t/s1.jsonl' } }))
  on('session.append', (_: any, e: any, next: any) => {
    if (m.noteRefusee) return { deny: 'refusé' }
    ;(m.notes ??= []).push(e)
    return next(e)
  })
  on('tool.offer', () => ({ isOffered: true }))
  on('agent.offer', () => ({ isOffered: true }))
  on('prompt.attachment', (_: any, e: any) => ({ text: e.text }))
  on('ui.invalidate', (_: any, e: any) => {
    m.invalidations.push(e.event)
    return { value: undefined }
  })
  on('turn.complete', () => ({ text: '' }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  return m
}

let testDollar: any

// Jetons d'un tour de sous-agent, comme le moteur les compte (TurnUsage).
export const USAGE_TOUR = { input_tokens: 1200, output_tokens: 340, cache_read_input_tokens: 45_000, cache_creation_input_tokens: 0, model: 'claude-opus-4-5' } as const

// Vie d'un sous-agent : son texte final, ou la fin d'un run interrompu (`aborted`) ou en échec (`error`).
export type Vie = string | { answer: string; reason: 'answer' | 'aborted' | 'error' }
export const PROVIDER = { plugin: 'equipe-ia', tier: 'user' } as const
const STATUTS = { answer: 'completed', aborted: 'stopped', error: 'failed' } as const

// Un rapport levé, et livré par le moteur s'il n'est pas consommé. Passé 10 s, le hook est absent : ce que `next` a répondu est livré, quoi que le hook rende ensuite
// (index.d.ts:7885-7916 ; l'horloge simulée compte, le kit ne lâchant une attente qu'en temps réel, 25029-25031).
// shortcut: compte aussi les appels `$` du hook, gratuits dans le vrai moteur ; à retirer du compte si un test en joue de plus de 10 s.
export async function leverRapport(m: Moteur, id: string, text: string, status: 'completed' | 'stopped' | 'failed' = 'completed', type = 'equipe-ia:createur'): Promise<any> {
  const r = await Promise.race([
    testDollar.agent.report({ agentId: id, subagentType: type, provider: PROVIDER, status, text }),
    m.horloge.sleep(10_000).then(() => ({ text })),
  ])
  ;(m.rapports ??= []).push(r)
  if (r.consumed === undefined) (m.livraisonsMoteur ??= []).push(r.text)
  return r
}

// Fin d'un run de sous-agent comme le moteur la mène. Essai du 16/12 : ~/.claude/essais/pr19/2026-12-16_170929/debug.log (moteur 2.1.348, mod 0.7.0). Sources :
// - texte du rapport : le message du hand-back, sinon le texte final, SubagentHandback n'étant pas offert à un appelé (index.d.ts:6364-6365 et 482-486) ;
// - ordre : agent.report puis turn.complete pour un hand-back (index.d.ts:21903 : la réponse du tour est le rapport revu). Non vérifié en texte simple :
//   dans l'essai du 16/12 (lignes 1671-1675), le turn.complete du Créateur part dès agent_completion, avant enqueueAgentNotification ; `rapportApres` joue cet ordre ;
// - livraison : un rapport non consommé est livré (index.d.ts:6146-6150), noté dans `livraisonsMoteur` ; le vrai moteur a pourtant sauté celui du Créateur
//   (même essai, ligne 1672 : « skipped … reason=already-notified ») : laisser un rapport au moteur peut le perdre.
export async function finirSousAgent(m: Moteur, id: string, type: string, vie: Vie): Promise<void> {
  const { answer, reason } = typeof vie === 'string' ? { answer: vie, reason: 'answer' as const } : vie
  // Coût du tour, que le moteur joint à turn.complete ; absent quand rien n'a compté : interruption, erreur d'API (index.d.ts:22021-22027).
  const usage = reason === 'answer' ? { usage: USAGE_TOUR } : {}
  const handback: string | undefined = m.appels.find((a) => a.tool === 'SubagentHandback' && a.agentId === id)?.message
  const rapport = async () => {
    if (m.sansRapport) return
    await leverRapport(m, id, handback ?? answer, STATUTS[reason], type)
  }
  if (!m.rapportApres) await rapport()
  await testDollar.turn.complete({ answer: handback ?? answer, durationMs: 1, isAborted: reason === 'aborted', turnId: 't', reason, agentId: id, ...usage })
  if (m.rapportApres) await rapport()
}

// Nouveau run d'un sous-agent fini, réveillé par un message (la fin d'un travail en arrière-plan) : son turn.start, puis sa fin (index.d.ts:22014 et 22027).
export async function reveillerSousAgent(m: Moteur, id: string, type: string, vie: Vie): Promise<void> {
  await testDollar.turn.start({ text: 'Travail en arrière-plan terminé.', turnId: 't2', agentId: id })
  await finirSousAgent(m, id, type, vie)
}

export const demarrer = ($: any) => ((testDollar = $), $.session.start({ cwd: '/p/equipe-ia', surface: 'terminal', isInteractive: true }))
export const dire = ($: any, text: string) => $.prompt.submit({ text, origin, wait: false })
export const fin = ($: any) => $.session.end({ reason: 'other', sessionId: 's1', resume: { id: 's1' } })
export const reponse = ($: any, answer: string) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
export const composer = async ($: any) => (await $.prompt.compose({ model: 'm', promptModel: 'm', surfaces: [], tools: [], outputStyle: null, traits: [] })).sections as { id: string; text: string }[]
export const bash = ($: any, command: string) => $.tool.call({ tool: 'Bash', command })
export const derniereCommande = (m: Moteur) => m.appels.at(-1).command as string


export const OUTIL = 'mcp__equipe-ia__demander_a'
// Un refus au tool.run revient en erreur avec son texte : on le relit comme un `deny`.
export const demanderA = async ($: any, input: Record<string, unknown>, agentId?: string) => {
  const r = await $.tool.call({ tool: OUTIL, ...input, ...(agentId ? { agentId } : {}) })
  return r.deny === undefined && r.isError === true ? { ...r, deny: r.text } : r
}
