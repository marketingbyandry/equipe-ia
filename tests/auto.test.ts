import { expect, test } from 'claude-code/testing'
import { choisirAuto, trancherEgalite } from '../src/auto'

const f = (cle: string, motsCles: string[], liberte = 'autonome') => ({ cle, motsCles, liberte }) as any
const fiches = [
  f('titu', ['t1', 't2', 't3']),
  f('a', ['a1', 'a2', 'a3', 'a4', 'a5']),
  f('b', ['b1', 'b2', 'b3', 'b4', 'b5']),
  f('cm', ['c1', 'c2', 'c3', 'c4']),
  f('dda', ['d1', 'd2', 'd3', 'd4'], 'demande-d-abord'),
]
const libre = { depuisBascule: 3, suspendu: false }

test('seuil : 2 mots-cles ne suffisent pas, 3 oui', () => {
  expect(choisirAuto('a1 a2', fiches, 'titu', libre)).toBeNull()
  expect(choisirAuto('a1 a2 a3', fiches, 'titu', libre)).toEqual({ cle: 'a' })
})

test('marge : 4 contre 2 passe, 4 contre 3 non (le score du titulaire compte)', () => {
  expect(choisirAuto('a1 a2 a3 a4 t1 t2', fiches, 'titu', libre)).toEqual({ cle: 'a' })
  expect(choisirAuto('a1 a2 a3 a4 t1 t2 t3', fiches, 'titu', libre)).toBeNull()
})

test('sans titulaire : pas de bascule', () => {
  expect(choisirAuto('a1 a2 a3', fiches, null, libre)).toBeNull()
})

test('anti va-et-vient : pas avant 3 messages depuis la derniere bascule', () => {
  expect(choisirAuto('a1 a2 a3', fiches, 'titu', { depuisBascule: 2, suspendu: false })).toBeNull()
  expect(choisirAuto('a1 a2 a3', fiches, 'titu', { depuisBascule: 3, suspendu: false })).toEqual({ cle: 'a' })
})

test('jamais vers cm ni vers un employe demande-d-abord', () => {
  expect(choisirAuto('c1 c2 c3 c4', fiches, 'titu', libre)).toBeNull()
  expect(choisirAuto('d1 d2 d3 d4', fiches, 'titu', libre)).toBeNull()
})

test('auto suspendu : rien', () => {
  expect(choisirAuto('a1 a2 a3', fiches, 'titu', { depuisBascule: 9, suspendu: true })).toBeNull()
})

test('egalite entre deux candidats a 3 mots-cles ou plus', () => {
  expect(choisirAuto('a1 a2 a3 b1 b2 b3', fiches, 'titu', libre)).toEqual({ egalite: ['a', 'b'] })
  expect(choisirAuto('a1 a2 b1 b2', fiches, 'titu', libre)).toBeNull()
})

test('egalite avec un candidat exclu : rien', () => {
  expect(choisirAuto('a1 a2 a3 c1 c2 c3', fiches, 'titu', libre)).toBeNull()
})

test('trancherEgalite : une cle parmi les deux, sinon null', async () => {
  expect(await trancherEgalite('m', ['a', 'b'], async () => ' B. ')).toBe('b')
  expect(await trancherEgalite('m', ['a', 'b'], async () => 'a et b')).toBeNull()
  expect(await trancherEgalite('m', ['a', 'b'], async () => 'zut')).toBeNull()
  expect(
    await trancherEgalite('m', ['a', 'b'], async () => {
      throw new Error('timeout')
    }),
  ).toBeNull()
})
