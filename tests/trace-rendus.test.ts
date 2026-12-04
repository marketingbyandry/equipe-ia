import { expect, test } from 'claude-code/testing'
import { MAX_RENDUS, ajouterRendu, ligneRendu, ligneTrace, nomRendu, noteRendu, segmentAppeles, toastRendus } from '../src/commande'
import type { Rendu } from '../types'

const r = (n: number, issue: Rendu['issue'] = 'livré'): Rendu => ({ appele: 'Marketeur', demandeur: 'Conseiller', courte: 'demande ' + n, heure: '20:38', issue, texte: null, note: null })

test('ligneTrace : rendu livré', () => {
  expect(ligneTrace(r(1))).toBe('rendu 20:38 · Marketeur → pour Conseiller : demande 1')
})

test('ligneTrace : échec = « sans rendu » avec la raison', () => {
  expect(ligneTrace(r(1, 'pas rendu à temps'))).toBe('sans rendu 20:38 · Marketeur → pour Conseiller : demande 1 (pas rendu à temps)')
  expect(ligneTrace(r(1, 'interrompu'))).toContain('sans rendu 20:38')
})

test('ajouterRendu : le plus récent d’abord, 3 au plus', () => {
  let l: Rendu[] = []
  for (let i = 1; i <= 5; i++) l = ajouterRendu(l, r(i))
  expect(MAX_RENDUS).toBe(3)
  expect(l.map((x) => x.courte)).toEqual(['demande 5', 'demande 4', 'demande 3'])
})

test('nomRendu et noteRendu : nom daté, suffixe de collision, frontmatter JSON', () => {
  const o = { date: '2026-12-04', heure: '20:38', appele: 'Marketeur', demandeur: 'Conseiller' }
  expect(nomRendu(o)).toBe('2026-12-04 2038 Marketeur pour Conseiller')
  expect(nomRendu(o, 2)).toBe('2026-12-04 2038 Marketeur pour Conseiller 2')
  const n = noteRendu({ ...o, demande: 'dis "oui": ok', issue: 'livré', texte: 'Le texte' })
  expect(n).toContain('demande: "dis \\"oui\\": ok"')
  expect(n.endsWith('Le texte\n')).toBe(true)
})

test('ligneRendu : lien vers la note archivée', () => {
  expect(ligneRendu({ date: 'd', projet: 'p', demandeur: 'B', demande: 'x', livrables: [], note: 'N' })).toBe('- d · p · rendu pour B : x · [[N]]')
})

test('toastRendus et segmentAppeles', () => {
  expect(toastRendus([{ appele: 'A', demandeur: 'B' }])).toBe('✓ A a rendu pour B')
  expect(toastRendus([{ appele: 'A', demandeur: 'B' }, { appele: 'C', demandeur: 'B' }])).toBe('2 rendus arrivés : A, C')
  expect(segmentAppeles([])).toBe('')
  expect(segmentAppeles(['A → pour B', 'C → pour B', 'A → pour B'])).toBe(' · ↪ A, C')
})
