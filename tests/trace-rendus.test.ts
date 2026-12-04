import { expect, test } from 'claude-code/testing'
import { MAX_RENDUS, ajouterRendu, ligneTrace } from '../src/commande'
import type { Rendu } from '../types'

const r = (n: number, issue: Rendu['issue'] = 'livré'): Rendu => ({ appele: 'Marketeur', demandeur: 'Conseiller', courte: 'demande ' + n, heure: '20:38', issue })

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
