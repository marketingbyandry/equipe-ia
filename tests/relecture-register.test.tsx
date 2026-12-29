import { expect, test } from 'claude-code/testing'
import { PLAFOND_RELECTURE_MS } from '../src/relecture'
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

test('tri négatif : aucun Relecteur, et le panneau reste muet', async ($, on) => {
  const m = await preparer($, on, () => tri(false, 'renommage seulement'))
  await dire($, '@builder renomme une variable')
  await tour($, m)
  expect(relectures(m).length).toBe(0)
  expect(journal(m).join('\n')).toContain('rien à relire : renommage seulement')
  expect(await pastille($)).toBeNull()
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
