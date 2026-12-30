import { expect, test } from 'claude-code/testing'
import { PLAFOND_RELECTURE_MS } from '../src/relecture'
import { proc } from '../hooks/actions'
import { HOME, brancher, demanderA, demarrer, dire, finirSousAgent, reponse } from './moteur'
import type { Moteur } from './moteur'

// Relecture concurrente (0.9.2) : à la fin d'un tour d'un employé qui produit, un tri par Haiku part seul ;
// lui seul réveille un Relecteur, dont le verdict reste dans le panneau sauf s'il bloque.

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const DEPOT = '/p/equipe-ia'
const FICHIER = DEPOT + '/src/liberte.ts'
const NOTE = DEPOT + '/README.md'
const TYPE = 'equipe-ia:relecteur-lecture-seule'
const USAGE = { input_tokens: 150, output_tokens: 20 }
const tri = (relire: boolean, raison = 'garde de dépense touchée') => ({ isAnswered: true, text: JSON.stringify({ relire, raison }), usage: USAGE, model: 'claude-haiku-5-5' })

// `haiku` répond au tri ; sans lui, aucun appel de modèle n'est servi (un tri lancé serait une panne, visible dans le journal).
async function preparer($: any, on: any, haiku?: (e: any) => unknown): Promise<Moteur> {
  const m = brancher(on)
  if (haiku) on('model.complete', async (_: any, e: any) => ({ value: await haiku(e) }))
  // Le Relecteur lancé travaille jusqu'à ce que l'essai le finisse.
  m.surSpawn = () => new Promise<string>(() => undefined)
  m.disque[DEPOT + '/.git/HEAD'] = 'ref: refs/heads/main\n'
  m.disque[FICHIER] = 'export {}\n'
  m.disque[NOTE] = '# titre\n'
  await demarrer($)
  return m
}

// Un sous-agent ordinaire du modèle (une délégation du Builder), pas un appelé du mod.
const lancer = ($: any) => $.agent.spawn({ prompt: 'Corrige.', description: 'dev-builder · garde', subagentType: 'dev-builder' })
const editer = ($: any, file_path = FICHIER, agentId?: string) => $.tool.call({ tool: 'Edit', file_path, old_string: 'a', new_string: 'b', ...(agentId ? { agentId } : {}) })
// Le moteur nomme le type `subagent_type` dans l'événement agent.spawn.
const relectures = (m: Moteur) => m.spawns.filter((s: any) => s.subagent_type === TYPE)
const journal = (m: Moteur) => m.logs.filter((l) => l.startsWith('equipe-ia: relecture '))
const messages = (m: Moteur) => m.prompts.filter((p: any) => p.origin?.kind === 'plugin').map((p: any) => p.text as string)
const pastille = async ($: any) => {
  const ui = await $.ui.mount(PANE)
  const lignes = (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string)
  await ui.unmount()
  return lignes.find((l: string) => l.includes('relecture ')) ?? null
}

// Un tour du Builder qui touche `fichiers`, puis sa réponse : le tri part après le retour du hook (settle).
async function tour($: any, m: Moteur, fichiers = [FICHIER], bilan = 'bilan:: garde corrigée'): Promise<void> {
  for (const f of fichiers) await editer($, f)
  await reponse($, bilan)
  await m.horloge.settle()
}

test('déclencheur : le tri part seul à la fin d’un tour du Builder qui a touché du code', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  await dire($, '@builder corrige la garde de dépense')
  await editer($)
  await reponse($, 'bilan:: garde corrigée')
  // Rien pendant le tour : ni tri ni Relecteur n'ont attendu le fil d'Antoine.
  expect(tris.length).toBe(0)
  await m.horloge.settle()
  expect(tris.length).toBe(1)
  expect(tris[0].model).toBe('claude-haiku-5-5')
  expect(tris[0].prompt).toContain('src/liberte.ts')
  expect(tris[0].prompt).toContain('Builder')
  expect(tris[0].prompt).toContain('garde corrigée')
  expect(relectures(m).length).toBe(1)
  expect(relectures(m)[0].prompt).toContain('src/liberte.ts')
  expect(relectures(m)[0].prompt).toContain('garde de dépense touchée')
  expect(journal(m).join('\n')).toContain('tri builder 1 fichiers 150 jetons en entrée 20 en sortie')
  expect(await pastille($)).toContain('relecture Builder : en cours — garde de dépense touchée')
})

test('non-récursion : un sous-agent qui a touché du code ne déclenche aucun tri', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  await dire($, '@builder délègue')
  const lance = await lancer($)
  await editer($, FICHIER, lance.agentId)
  // Fin du sous-agent : son turn.complete porte un agentId, il ne relance rien.
  await finirSousAgent(m, lance.agentId!, 'dev-builder', 'bilan:: garde corrigée')
  await m.horloge.settle()
  expect(tris.length).toBe(0)
  expect(relectures(m).length).toBe(0)
})

test('non-récursion : le Relecteur lancé automatiquement ne relance ni tri ni relecture', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  const id: string = m.agents.at(-1).id
  expect(tris.length).toBe(1)
  // Le Relecteur finit : son verdict est traité, et son propre turn.complete ne déclenche rien.
  await finirSousAgent(m, id, TYPE, 'verdict:: ok — rien vu')
  await m.horloge.settle()
  expect(tris.length).toBe(1)
  expect(relectures(m).length).toBe(1)
  // Et le tour suivant du Builder sur les mêmes fichiers ne repart pas non plus : c'est la correction demandée.
  await tour($, m)
  expect(tris.length).toBe(1)
  expect(relectures(m).length).toBe(1)
  // Un autre fichier, en revanche, est un nouveau travail.
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(tris.length).toBe(2)
})

test('verdict ok : il reste dans le panneau, rien n’entre dans le fil', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'Analyse.\nverdict:: ok — tests verts, rien vu')
  await m.horloge.settle()
  expect(messages(m)).toEqual([])
  expect(m.notes ?? []).toEqual([])
  expect(await pastille($)).toContain('relecture Builder : ok — tests verts, rien vu')
})

test('verdict bloquant : il entre dans le fil une fois, et la pastille le porte', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'Le jeton part dans le journal.\nverdict:: bloquant — jeton écrit en clair')
  await m.horloge.settle()
  expect(messages(m).length).toBe(1)
  expect(messages(m)[0]).toContain('verdict bloquant')
  expect(messages(m)[0]).toContain("pas un message d'Antoine")
  expect(messages(m)[0]).toContain('Le jeton part dans le journal.')
  expect(await pastille($)).toContain('⚠ relecture Builder : bloquant — jeton écrit en clair')
})

test('verdict bloquant, message refusé : une note, jamais rien de perdu', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  m.messageRefuse = true
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: bloquant — jeton écrit en clair')
  await m.horloge.settle()
  expect((m.notes ?? []).map((n: any) => n.message.content[0].text as string).join('')).toContain('verdict bloquant')
})

// Sans --debug, « tri parti, verdict non » et « tri jamais parti » étaient indiscernables : la pastille, une seule ligne remplacée, le dit.
test('tri négatif : aucun Relecteur, mais la pastille dit que le tri est passé', async ($, on) => {
  const m = await preparer($, on, () => tri(false, 'renommage seulement'))
  await dire($, '@builder renomme une variable')
  await tour($, m)
  expect(relectures(m).length).toBe(0)
  expect(journal(m).join('\n')).toContain('rien à relire : renommage seulement')
  expect(await pastille($)).toBe('relecture Builder : rien à relire — renommage seulement')
})

test('ni code touché, ni employé concerné, ni tour interrompu : pas de tri', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  // Une note seule n'est pas du code.
  await dire($, '@builder écris le README')
  await tour($, m, [NOTE])
  expect(tris.length).toBe(0)
  // Le Chef n'est pas concerné, même en touchant du code.
  await dire($, '@chef organise')
  await tour($, m)
  expect(tris.length).toBe(0)
  // Tour interrompu par Antoine : on ne relance rien derrière lui.
  await dire($, '@builder corrige')
  await editer($)
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: true, turnId: 't', reason: 'aborted' })
  await m.horloge.settle()
  expect(tris.length).toBe(0)
})

for (const cle of ['plume', 'createur']) {
  test(`${cle} est concerné aussi`, async ($, on) => {
    const tris: any[] = []
    const m = await preparer($, on, (e) => (tris.push(e), tri(false)))
    await dire($, `@${cle} travaille`)
    await tour($, m)
    expect(tris.length).toBe(1)
  })
}

test('tri en panne ou illisible : aucun Relecteur, la panne reste dans le journal', async ($, on) => {
  const m = await preparer($, on, () => ({ isAnswered: false, reason: 'timeout', usage: USAGE }))
  await dire($, '@builder corrige')
  await tour($, m)
  expect(relectures(m).length).toBe(0)
  expect(journal(m).join('\n')).toContain('tri sans réponse exploitable (timeout)')
})

test('une seule relecture à la fois par session', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  await dire($, '@builder corrige')
  await tour($, m)
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(tris.length).toBe(1)
  expect(relectures(m).length).toBe(1)
})

test('deux tours qui finissent pendant le même tri : un seul Relecteur', async ($, on) => {
  const tris: any[] = []
  // Le tri met 1 s à répondre : le second tour finit avant lui.
  let lent: Moteur
  const m = await preparer($, on, async (e) => (tris.push(e), await lent.horloge.sleep(1000), tri(true)))
  lent = m
  await dire($, '@builder corrige')
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m)
  await tour($, m, [DEPOT + '/src/auto.ts'])
  await m.horloge.advance(1001)
  expect(tris.length).toBe(1)
  expect(relectures(m).length).toBe(1)
})

test('plafond : le Relecteur qui ne finit pas est arrêté, la session peut en relancer un', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  await m.horloge.advance(PLAFOND_RELECTURE_MS + 1)
  expect(m.appels.some((a: any) => a.tool === 'TaskStop')).toBe(true)
  expect(await pastille($)).toBeNull()
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(relectures(m).length).toBe(2)
})

test('le Relecteur automatique est en lecture seule et n’est pas remis à demander_a', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  const id = m.agents.at(-1).id as string
  const r = await editer($, FICHIER, id)
  expect(r.deny).toBeDefined()
  // Un appel détaché court en même temps : la fin du Relecteur ne lui est pas remise.
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.advance(5001)
  await appel
  await finirSousAgent(m, id, TYPE, 'verdict:: ok — rien vu')
  await m.horloge.settle()
  expect(messages(m)).toEqual([])
})

// B1 (PR #30) : `initialiser` repasse à chaque rechargement du mod (fichier du mod modifié, changement de branche) et la mémoire du mod repart à vide,
// alors que l'état tenu par le moteur ($.state) et le sous-agent déjà lancé, eux, survivent. `demarrer` rejoue ce chemin : session.start -> initialiser.
test('rechargement du mod pendant une relecture : le Relecteur en vol est arrêté avant d’être oublié', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  const id = m.agents.at(-1).id as string
  expect(relectures(m).length).toBe(1)
  await demarrer($)
  await m.horloge.settle()
  expect(m.appels.some((a: any) => a.tool === 'TaskStop' && a.task_id === id)).toBe(true)
  // La pastille ne montre plus « en cours » pour un mort, et le verdict de l'orphelin n'est plus attendu.
  expect(await pastille($)).toBeNull()
  await finirSousAgent(m, id, TYPE, 'verdict:: bloquant — trop tard')
  await m.horloge.settle()
  expect(messages(m)).toEqual([])
  // La place n'est rendue qu'une fois l'orphelin arrêté : un nouveau lot repart, jamais deux Relecteurs en vol.
  await dire($, '@builder corrige encore')
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(relectures(m).length).toBe(2)
})

test('rechargement du mod, Relecteur impossible à arrêter : la place reste prise (une session sans relecture plutôt qu’une qui en paie deux)', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  // Le moteur refuse l'arrêt : l'orphelin court toujours, on ne lui donne pas de successeur.
  m.refus = true
  await demarrer($)
  m.refus = false
  expect(journal(m).join('\n')).toContain('Relecteur orphelin non arrêté')
  await dire($, '@builder corrige encore')
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(relectures(m).length).toBe(1)
})

// B2 (PR #30) : une correction qui ne touche qu'une partie du lot reproché n'est pas le même lot, donc elle repart au tri. Seul un plafond borne la boucle.
test('verdict bloquant suivi d’un tour de correction partielle : 3 relectures au plus par session', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m, [FICHIER, DEPOT + '/src/auto.ts'])
  // Chaque verdict bloquant est suivi d'une correction partielle : le lot diffère, le tri repart.
  for (const lot of [[FICHIER], [DEPOT + '/src/auto.ts'], [FICHIER]]) {
    await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: bloquant — jeton écrit en clair')
    await m.horloge.settle()
    // Une minute plus tard : les fichiers du tour précédent ne sont plus dans la fenêtre, la correction partielle est bien un autre lot.
    await m.horloge.advance(60_000)
    await tour($, m, lot)
  }
  expect(relectures(m).length).toBe(3)
  // Le quatrième tour n'est même pas trié : le plafond est atteint avant la dépense.
  expect(tris.length).toBe(3)
  expect(journal(m).join('\n')).toContain('tour écarté : plafond')
  expect(await pastille($)).toContain('plafond atteint (3)')
})

// Note de B2 : deux tours de suite sur les mêmes fichiers ne paient qu'un tri, même quand le premier n'a lancé personne.
test('tri négatif puis même lot : un seul tri payé', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(false, 'renommage seulement')))
  await dire($, '@builder renomme')
  await tour($, m)
  await m.horloge.advance(60_000)
  await tour($, m)
  expect(tris.length).toBe(1)
  expect(journal(m).join('\n')).toContain('tour écarté : même lot')
})

// B3 (PR #30) : le Relecteur est la vraie dépense (jusqu'à 15 min d'agent) ; le moteur en donne le compte sur turn.complete.
test('coût du Relecteur : les jetons de son tour vont au journal, comme ceux du tri', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: ok — rien vu')
  await m.horloge.settle()
  expect(journal(m)).toContain('equipe-ia: relecture Relecteur Builder 1200 jetons en entrée 340 en sortie 45000 lus en cache')
  // Tour interrompu : le moteur ne compte rien (index.d.ts:22021-22027), le journal le dit au lieu d'inventer.
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, { answer: '', reason: 'aborted' })
  await m.horloge.settle()
  expect(journal(m)).toContain('equipe-ia: relecture Relecteur Builder coût inconnu (rien compté)')
})

// Le coût du Relecteur est la seule dépense qui compte ; le journal debug n'existe que sous `claude --debug`.
test('coût du Relecteur : la pastille du verdict le porte, lisible sans --debug', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige')
  await tour($, m)
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: ok — rien vu')
  await m.horloge.settle()
  expect(await pastille($)).toBe('relecture Builder : ok — rien vu · 47k jetons')
})

// Un /clear ouvre une autre conversation : le verdict d'un Relecteur en vol y tomberait en parlant de fichiers dont on ne discute plus.
test('/clear pendant une relecture : le Relecteur en vol est arrêté, la pastille effacée, son verdict n’entre plus', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  const id = m.agents.at(-1).id as string
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  await m.horloge.settle()
  expect(m.appels.some((a: any) => a.tool === 'TaskStop' && a.task_id === id)).toBe(true)
  expect(await pastille($)).toBeNull()
  await finirSousAgent(m, id, TYPE, 'verdict:: bloquant — trop tard')
  await m.horloge.settle()
  expect(messages(m)).toEqual([])
  // Et la place est rendue : la conversation suivante peut en lancer un.
  await dire($, '@builder corrige encore')
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  await tour($, m, [DEPOT + '/src/auto.ts'])
  expect(relectures(m).length).toBe(2)
})

// M11 (PR #30) : le garde de `rendreRelecture` est bien l'identité du Relecteur, pas « une relecture court ».
test('un employé appelé qui finit pendant une relecture : son rendu revient à demander_a', async ($, on) => {
  const m = await preparer($, on, () => tri(true))
  // Le Relecteur travaille sans fin ; un employé appelé, lui, rend tout de suite.
  m.surSpawn = (_id: string, e: any) => (e.subagent_type === TYPE ? new Promise<string>(() => undefined) : 'Palette : #111\nbilan:: palette rendue')
  await dire($, '@builder corrige')
  await tour($, m)
  expect(relectures(m).length).toBe(1)
  const appel = demanderA($, { employe: 'createur', demande: 'palette' })
  await m.horloge.settle()
  // Au-delà de l'attente de demander_a : un rendu avalé par la relecture ne reviendrait plus.
  await m.horloge.advance(5001)
  const r: any = await appel
  expect((r.text ?? r.result) as string).toContain('bilan:: palette rendue')
  // Et la relecture reste celle du Builder : le rendu du Créateur n'est pas devenu un verdict.
  expect(await pastille($)).toContain('relecture Builder : en cours')
})

// Le plafond borne une conversation, pas le processus : sans remise à zéro, une session restait muette jusqu'à la fin du processus, /clear compris.
test('plafond : un /clear le remet à zéro, la conversation suivante est triée', async ($, on) => {
  const tris: any[] = []
  const m = await preparer($, on, (e) => (tris.push(e), tri(true)))
  m.disque[DEPOT + '/src/auto.ts'] = 'export {}\n'
  m.disque[DEPOT + '/src/journal.ts'] = 'export {}\n'
  await dire($, '@builder corrige la garde de dépense')
  await tour($, m)
  for (const lot of [[DEPOT + '/src/auto.ts'], [DEPOT + '/src/journal.ts']]) {
    await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: ok — rien vu')
    await m.horloge.settle()
    await m.horloge.advance(60_000)
    await tour($, m, lot)
  }
  // Le troisième Relecteur rend aussi : la place est libre, seul le plafond tient encore la session muette.
  await finirSousAgent(m, m.agents.at(-1).id, TYPE, 'verdict:: ok — rien vu')
  await m.horloge.settle()
  expect(relectures(m).length).toBe(3)
  expect(await pastille($)).toContain('plafond atteint (3)')
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  await dire($, '@builder corrige autrement')
  await m.horloge.advance(60_000)
  await tour($, m)
  expect(tris.length).toBe(4)
  expect(relectures(m).length).toBe(4)
})
