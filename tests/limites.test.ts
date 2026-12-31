import { expect, test } from 'claude-code/testing'
import { coutAppel, fenetres5h, fusionner, lireLigne, parSemaine, resumeFenetres, trouverLimites, type Appel } from '../src/limites'

// pas de toBeCloseTo dans le harnais : arrondi à 9 décimales
const r = (v?: number | null) => Math.round((v ?? Number.NaN) * 1e9) / 1e9
const ligne = (o: unknown) => JSON.stringify(o)
const appel = (id: string, req: string, model: string, usage: Record<string, unknown>, ts = '2026-03-04T10:00:00Z') =>
  ligne({ type: 'assistant', timestamp: ts, requestId: req, message: { id, model, usage } })
const limite = (texte: string, ts: string, extra: Record<string, unknown> = {}) =>
  ligne({ type: 'assistant', timestamp: ts, isApiErrorMessage: true, message: { id: 'x' + ts, model: '<synthetic>', content: [{ type: 'text', text: texte }] }, ...extra })
const mini = (t: string, cout: number): Appel => ({ cle: t, t: Date.parse(t), model: 'claude-sonnet-5-5', cout, inconnu: false })

test('lecture : appel avec usage lu, synthétique et lignes illisibles ignorés', () => {
  const a = lireLigne(appel('m1', 'r1', 'claude-sonnet-5-5', { input_tokens: 1000, output_tokens: 100 }))
  expect(a?.type).toBe('appel')
  expect(lireLigne(appel('m2', 'r2', '<synthetic>', { input_tokens: 5 }))).toBeNull()
  expect(lireLigne('pas du json')).toBeNull()
  expect(lireLigne(ligne({ type: 'user', message: { content: 'x' } }))).toBeNull()
})

test('coût : tarifs par million, cache 5 min / 1 h / lecture', () => {
  const u = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_creation_input_tokens: 2_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000 }, cache_read_input_tokens: 1_000_000 }
  // sonnet-5-5 : 2 + 10 + 1 M à 2,5 (5 min) + 1 M à 4 (1 h) + 0,10 ; pas de palier long pour ce modèle
  expect(r(coutAppel('claude-sonnet-5-5-20261201', u)?.cout)).toBe(r(2 + 10 + 2.5 + 4 + 0.1))
})

test('coût : palier long de Haiku 5.5 seulement, au-delà de 100 000 exactement', () => {
  expect(r(coutAppel('claude-haiku-5-5', { input_tokens: 100_000 })?.cout)).toBe(r(0.01))
  expect(r(coutAppel('claude-haiku-5-5', { input_tokens: 100_001 })?.cout)).toBe(r(0.0100001 * 5))
  expect(r(coutAppel('claude-opus-5-5', { input_tokens: 200_000 })?.cout)).toBe(r(0.8))
})

test('coût : préfixe le plus long (sonnet-5-5 et non sonnet-5), modèle inconnu signalé', () => {
  expect(r(coutAppel('claude-sonnet-5-5', { read: 0, cache_read_input_tokens: 1_000_000 })?.cout)).toBe(r(0.1))
  expect(r(coutAppel('claude-sonnet-5', { cache_read_input_tokens: 1_000_000 })?.cout)).toBe(r(0.2))
  expect(coutAppel('modele-inventé', { input_tokens: 5 })).toBeNull()
  const e = lireLigne(appel('m', 'r', 'modele-inventé', { input_tokens: 5 }))
  expect(e?.type === 'appel' && e.appel.inconnu).toBe(true)
})

// Page tarifs officielle relevée le 31/12/2026 : sans ces lignes, ces modèles étaient comptés à 0 $.
test('coût : Opus 5 et 5.6, Sonnet 5.6', () => {
  const u = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_creation_input_tokens: 2_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000 }, cache_read_input_tokens: 1_000_000 }
  expect(r(coutAppel('claude-opus-5', u)?.cout)).toBe(r(5 + 25 + 6.25 + 10 + 0.5))
  expect(r(coutAppel('claude-opus-5-6', u)?.cout)).toBe(r(4 + 20 + 5 + 8 + 0.2))
  expect(r(coutAppel('claude-sonnet-5-6', u)?.cout)).toBe(r(2 + 10 + 2.5 + 4 + 0.1))
})

test('dédoublonnage : message.id + requestId, la plus chère gagne, entre fichiers aussi', () => {
  const m = new Map<string, Appel>()
  for (const l of [appel('m1', 'r1', 'claude-haiku-4-5', { output_tokens: 10 }), appel('m1', 'r1', 'claude-haiku-4-5', { output_tokens: 500 }), appel('m1', 'r2', 'claude-haiku-4-5', { output_tokens: 20 })]) {
    const e = lireLigne(l)
    if (e?.type === 'appel') fusionner(m, e.appel)
  }
  expect(m.size).toBe(2)
  expect(r(m.get('m1|r1')?.cout)).toBe(r(500 * 5 / 1e6))
})

test('limites : 5 h, ancien nom « session », hebdomadaire, date explicite, autre limite', () => {
  const l = trouverLimites([
    limite("You've hit your 5-hour limit · resets 7:30pm (Europe/Paris)", '2026-03-04T15:00:00Z'),
    limite("You've hit your session limit · resets 7:30pm (Europe/Paris)", '2026-03-04T15:01:00Z'),
    limite("You've hit your weekly limit · resets 4am (Europe/Paris)", '2026-03-05T10:00:00Z'),
    limite("You've hit your weekly limit · resets Mar 20 at 4am (Europe/Paris)", '2026-03-10T10:00:00Z'),
    limite("You've hit your Fable limit · resets 9am (Europe/Paris)", '2026-03-10T10:00:00Z'),
  ], [mini('2026-03-04T14:00:00Z', 1.5), mini('2026-03-04T10:00:00Z', 4), mini('2026-03-04T13:59:00Z', 2)])
  expect(l.length).toBe(4) // les deux 5 h ont la même réinitialisation
  const h5 = l.find((x) => x.genre === '5h')!
  // 19:30 Paris = 18:30 UTC (hiver), début 13:30 UTC : seuls les appels de 14:00 et 13:59 comptent
  expect(h5.debut).toBe(Date.parse('2026-03-04T13:30:00Z'))
  expect(r(h5.cout)).toBe(r(3.5))
  const sem = l.filter((x) => x.genre === '7j')
  expect(sem.map((x) => x.reset).sort()).toEqual([Date.parse('2026-03-06T03:00:00Z'), Date.parse('2026-03-20T03:00:00Z')].sort())
  expect(l.find((x) => x.genre === 'autre')?.cout).toBeNull()
})

test('limites : changement d heure (Paris passe à l heure d été le 29/03/2026)', () => {
  const l = trouverLimites([limite("You've hit your 5-hour limit · resets 7:30pm (Europe/Paris)", '2026-03-29T15:00:00Z')], [])
  expect(l[0]?.reset).toBe(Date.parse('2026-03-29T17:30:00Z'))
})

test('limites : citation dans un message utilisateur ou un résultat d outil ignorée', () => {
  const texte = "You've hit your 5-hour limit · resets 7:30pm (Europe/Paris)"
  const l = trouverLimites([
    ligne({ type: 'user', timestamp: '2026-03-04T15:00:00Z', message: { content: texte } }),
    ligne({ type: 'user', timestamp: '2026-03-04T15:00:00Z', message: { content: [{ type: 'tool_result', content: texte }] } }),
    ligne({ type: 'assistant', timestamp: '2026-03-04T15:00:00Z', message: { model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'Voici : ' + texte }] } }),
  ], [])
  expect(l.length).toBe(0)
})

test('semaines (lundi UTC) et fenêtres de 5 h', () => {
  const a = [mini('2026-03-02T10:00:00Z', 1), mini('2026-03-08T23:00:00Z', 2), mini('2026-03-09T00:30:00Z', 4)]
  expect(parSemaine(a)).toEqual([{ semaine: '2026-03-02', cout: 3, appels: 2 }, { semaine: '2026-03-09', cout: 4, appels: 1 }])
  const f = fenetres5h([mini('2026-03-02T10:00:00Z', 1), mini('2026-03-02T14:59:00Z', 2), mini('2026-03-02T15:00:00Z', 4), mini('2026-03-02T16:00:00Z', 1)])
  expect(f.map((x) => x.cout)).toEqual([3, 5])
  expect(resumeFenetres(f)).toEqual({ n: 2, mediane: 4, max: 5 })
  expect(resumeFenetres([])).toEqual({ n: 0, mediane: 0, max: 0 })
})

test('limites : messages lus dans le désordre, le plus ancien de la fenêtre fait foi ; sans appel, pas de coût', () => {
  const tot = limite("You've hit your 5-hour limit · resets 7:30pm (Europe/Paris)", '2026-03-04T15:00:00Z')
  const tard = limite("You've hit your 5-hour limit · resets 7:30pm (Europe/Paris)", '2026-03-04T15:20:00Z')
  const appels = [mini('2026-03-04T14:00:00Z', 10), mini('2026-03-04T15:10:00Z', 5)]
  for (const lignes of [[tot, tard], [tard, tot]]) {
    const l = trouverLimites(lignes, appels)
    expect(l.length).toBe(1)
    expect(l[0]!.cout).toBe(10)
  }
  expect(trouverLimites([tot], [])[0]!.cout).toBeNull()
})
