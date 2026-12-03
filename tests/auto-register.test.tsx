import { expect, test } from 'claude-code/testing'
import { aujourdhui, brancher, demarrer, dire, note } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const BUILDER = 'bug code api'
const CREATEUR = 'maquette visuel logo'

// Titulaire Plume posé par un vrai premier choix (clic dans le panneau) : point de départ, il ne suspend pas l'Auto.
async function demarrerAuto($: any, on: any, auto = true, haiku?: (e: any) => unknown, plume = true) {
  const m = brancher(on)
  if (haiku) on('model.complete', (_: any, e: any) => ({ value: haiku(e) }))
  if (auto) m.store.set('auto', true)
  await demarrer($)
  if (plume) await donner($, 'plume')
  return m
}

// Choix manuel par clic dans le panneau.
async function donner($: any, cle: string) {
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'emp-' + cle })
  await ui.unmount()
}

test('auto : bascule Plume -> Builder, journal du sortant avant le réveil, toast', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  const ordre: string[] = []
  m.avant = (cible) => {
    if (cible === note('Plume')) ordre.push('journal:' + m.statuts.at(-1))
  }
  const r = await dire($, BUILDER)
  expect(ordre).toEqual(['journal:◆ Plume · auto'])
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · @plume pour revenir')
  expect(m.disque[note('Plume')]).toContain('Builder')
  expect(r.text ?? m.prompts.at(-1).text).toBe(BUILDER)
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Builder')
  expect(m.disque[note('Plume')]).toContain(aujourdhui())
})

test('auto désactivé (défaut) : pas de bascule, suggestion seulement', async ($, on) => {
  const m = await demarrerAuto($, on, false)
  await dire($, 'suite')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
})

test('anti va-et-vient : pas de seconde bascule dans les 3 messages', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, CREATEUR)
  await dire($, CREATEUR)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, CREATEUR)
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto')
})

test('cm : jamais de bascule, la bande propose', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  await dire($, 'publier post instagram linkedin')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('@nom à la main : auto suspendu pour la session', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, '@plume reviens')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto (pause)')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto (pause)')
  expect((m.store.get('autoSession') as any).s1.suspendu).toBe(true)
})

test('égalité : l’arbitre Haiku tranche', async ($, on) => {
  let requete: any
  const m = await demarrerAuto($, on, true, (e) => {
    requete = e
    return { isAnswered: true, text: 'createur', usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-haiku-5-5' }
  })
  await dire($, 'suite')
  await dire($, `${BUILDER} ${CREATEUR}`)
  expect(requete.model).toBe('claude-haiku-5-5')
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto')
})

test('égalité : arbitre en échec, pas de bascule', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => ({ isAnswered: false, reason: 'api-error', status: 500, error: 'boom' }))
  await dire($, 'suite')
  await dire($, `${BUILDER} ${CREATEUR}`)
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('panneau : interrupteur Auto, persistant dans le store', async ($, on) => {
  const m = await demarrerAuto($, on, false)
  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'auto' }))?.props.label).toBe('Auto : non')
  await ui.press({ key: 'auto' })
  expect((await ui.find({ key: 'auto' }))?.props.label).toBe('Auto : oui')
  expect(m.store.get('auto')).toBe(true)
  await ui.press({ key: 'auto' })
  expect(m.store.get('auto')).toBe(false)
  await ui.unmount()
})

test('clic manuel qui remplace le titulaire : auto suspendu', async ($, on) => {
  const m = await demarrerAuto($, on)
  await donner($, 'createur')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto (pause)')
})

test('premier @nom de la session : point de départ, l’Auto bascule ensuite', async ($, on) => {
  const m = await demarrerAuto($, on, true, undefined, false)
  await dire($, '@plume ecris')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
})
