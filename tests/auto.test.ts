import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { choisirAuto, choisirParComprehension, comprendre, trancherEgalite } from '../src/auto'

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

test('trois candidats ex aequo : tous passent à l’arbitre', async () => {
  const f3 = [...fiches, f('c3', ['z1', 'z2', 'z3'])]
  expect(choisirAuto('a1 a2 a3 b1 b2 b3 z1 z2 z3', f3, 'titu', libre)).toEqual({ egalite: ['a', 'b', 'c3'] })
  let prompt = ''
  expect(await trancherEgalite('m', ['a', 'b', 'c3'], async (p) => ((prompt = p), 'c3'))).toBe('c3')
  expect(prompt).toContain('a ou b ou c3')
})

test('mots entiers : « contexte » ne déclenche pas « texte », « rédiger » compte une fois', () => {
  expect(choisirAuto('rédiger le contexte', EMPLOYES, 'builder', libre)).toBeNull()
  expect(choisirAuto('rédiger le contexte du document', EMPLOYES, 'builder', libre)).toBeNull() // rédiger + document = 2
  expect(choisirAuto('rédiger un document du chapitre', EMPLOYES, 'builder', libre)).toEqual({ cle: 'plume' })
})

test('« réveille » ne compte pas pour le Veilleur', () => {
  expect(choisirAuto('réveille la veille et surveiller', EMPLOYES, 'builder', libre)).toBeNull() // veille + surveiller = 2
  expect(choisirAuto('réveille veille scraping collecter', EMPLOYES, 'builder', libre)).toEqual({ cle: 'veilleur' })
})

const complets = EMPLOYES.map((e) => ({ ...e, fiche: 'Fiche de ' + e.nom })) as any
const json = (cle: string, confiance = 'haute', raison = 'demande de code') => JSON.stringify({ cle, confiance, raison })

test('comprendre : JSON valide, prompt avec missions, titulaire et messages', async () => {
  let prompt = ''
  const r = await comprendre('corrige ce bug', 'ecris un texte', 'plume', complets, async (p) => ((prompt = p), json('builder')))
  expect(r).toEqual({ cle: 'builder', confiance: 'haute', raison: 'demande de code' })
  for (const e of EMPLOYES) expect(prompt).toContain(e.mission)
  expect(prompt).toContain('ecris un texte')
  expect(prompt).toContain('corrige ce bug')
  expect(prompt).toContain('plume')
})

test('comprendre : JSON invalide, cle inconnue, confiance inconnue, echec : null', async () => {
  const f = complets
  for (const rep of ['bof', '{"cle":"inconnu","confiance":"haute","raison":"x"}', '{"cle":"builder","confiance":"sure","raison":"x"}', '{"cle":"builder"}']) {
    expect(await comprendre('m', null, 'plume', f, async () => rep)).toBeNull()
  }
  expect(await comprendre('m', null, 'plume', f, async () => { throw new Error('timeout') })).toBeNull()
})

test('comprendre : raison limitee a 6 mots, JSON entoure de texte toleré', async () => {
  const r = await comprendre('m', null, 'plume', complets, async () => 'Voici : ' + json('builder', 'haute', 'un deux trois quatre cinq six sept huit'))
  expect(r?.raison).toBe('un deux trois quatre cinq six')
})

test('choisirParComprehension : haute seulement, autre que le titulaire, espacement 1, exclusions, suspension', () => {
  const c = (cle: string, confiance: any = 'haute') => ({ cle, confiance, raison: 'r' })
  const ok = { depuisBascule: 1, suspendu: false }
  expect(choisirParComprehension(c('a'), 'titu', fiches, ok)).toBe('a')
  expect(choisirParComprehension(c('a', 'moyenne'), 'titu', fiches, ok)).toBeNull()
  expect(choisirParComprehension(c('a', 'basse'), 'titu', fiches, ok)).toBeNull()
  expect(choisirParComprehension(c('titu'), 'titu', fiches, ok)).toBeNull()
  expect(choisirParComprehension(c('cm'), 'titu', fiches, ok)).toBeNull()
  expect(choisirParComprehension(c('dda'), 'titu', fiches, ok)).toBeNull()
  expect(choisirParComprehension(c('a'), 'titu', fiches, { depuisBascule: 0, suspendu: false })).toBeNull()
  expect(choisirParComprehension(c('a'), 'titu', fiches, { depuisBascule: 5, suspendu: true })).toBeNull()
  expect(choisirParComprehension(c('a'), null, fiches, ok)).toBeNull()
})
