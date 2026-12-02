import { expect, test } from 'claude-code/testing'
import { anciennete, compterRestes } from '../src/affichage'

test('anciennete', () => {
  expect(anciennete('', '2026-12-02')).toBe('jamais')
  expect(anciennete('2026-12-02', '2026-12-02')).toBe("aujourd'hui")
  expect(anciennete('2026-12-01', '2026-12-02')).toBe('hier')
  expect(anciennete('2026-11-22', '2026-12-02')).toBe('il y a 10 j')
  expect(anciennete('pas une date', '2026-12-02')).toBe('jamais')
})

test('compterRestes : lignes - R- de la section Ouverts seulement', () => {
  const md = '# Restes\n\n## Ouverts\n- R-001 | a\n- R-002 | b\nautre\n\n## Clos\n- R-003 | c\n'
  expect(compterRestes(md)).toBe(2)
  expect(compterRestes('# Restes\n')).toBe(0)
  expect(compterRestes('## Ouverts\n- R-001 | a\n')).toBe(1)
})
