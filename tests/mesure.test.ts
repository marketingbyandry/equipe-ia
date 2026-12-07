import { expect, test } from 'claude-code/testing'
import { medianesParType, tokensPremierAppel } from '../src/mesure'

const ligne = (o: unknown) => JSON.stringify(o)
const assistant = (input: number, creation: number, lecture: number) => ligne({ type: 'assistant', message: { id: 'm1', usage: { input_tokens: input, cache_creation_input_tokens: creation, cache_read_input_tokens: lecture, output_tokens: 9 } } })

test('premier appel : input + cache_creation + cache_read de la première réponse de l assistant', () => {
  const jsonl = [ligne({ type: 'user', message: { content: 'x' } }), assistant(2, 52007, 0), assistant(1, 10, 52007)].join('\n')
  expect(tokensPremierAppel(jsonl)).toBe(52009)
})

test('sans réponse exploitable : null (ligne illisible ignorée)', () => {
  expect(tokensPremierAppel('pas du json\n' + ligne({ type: 'user' }))).toBeNull()
  expect(tokensPremierAppel('')).toBeNull()
})

test('médianes par type d agent : impair, pair, null ignoré', () => {
  const r = medianesParType([
    { type: 'general-purpose', tokens: 60000 },
    { type: 'general-purpose', tokens: 62000 },
    { type: 'general-purpose', tokens: 100000 },
    { type: 'equipe-ia:builder', tokens: 10000 },
    { type: 'equipe-ia:builder', tokens: 20000 },
    { type: 'x', tokens: null },
  ])
  expect(r).toEqual([
    { type: 'equipe-ia:builder', n: 2, mediane: 15000 },
    { type: 'general-purpose', n: 3, mediane: 62000 },
  ])
})
