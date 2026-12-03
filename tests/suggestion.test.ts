import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { estPassage, suggerer } from '../src/suggestion'

test('deux mots-cles : suggestion', () => {
  expect(suggerer('fais-moi une maquette et un visuel', EMPLOYES, [], null)).toBe('createur')
})

test('un seul mot-cle : rien', () => {
  expect(suggerer('fais-moi une maquette', EMPLOYES, [], null)).toBeNull()
})

test('accents et majuscules ignores', () => {
  expect(suggerer('Une VIDEO et une Animation', EMPLOYES, [], null)).toBe('createur')
})

test('egalite 2-2 : rien', () => {
  const f = [
    { cle: 'a', motsCles: ['un', 'deux'] },
    { cle: 'b', motsCles: ['trois', 'quatre'] },
  ]
  expect(suggerer('un deux trois quatre', f, [], null)).toBeNull()
  expect(suggerer('un deux trois', f, [], null)).toBe('a')
})

test('employe ignore ou deja titulaire : rien', () => {
  expect(suggerer('une maquette et un visuel', EMPLOYES, ['createur'], null)).toBeNull()
  expect(suggerer('une maquette et un visuel', EMPLOYES, [], 'createur')).toBeNull()
})

test('estPassage', () => {
  expect(estPassage('Fini !')).toBe(true)
  expect(estPassage(' suivant ')).toBe(true)
  expect(estPassage('OK.')).toBe(true)
  expect(estPassage('ok publie')).toBe(false)
  expect(estPassage('c\'est fini pour moi')).toBe(false)
})

test('mots entiers : « contexte » ne suggere pas Plume, « rediger » compte une fois', () => {
  expect(suggerer('rédiger le contexte', EMPLOYES, [], null)).toBeNull()
  expect(suggerer('rédiger un document', EMPLOYES, [], null)).toBe('plume')
})
