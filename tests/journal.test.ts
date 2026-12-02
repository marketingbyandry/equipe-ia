import { expect, test } from 'claude-code/testing'
import { extraireFait, extrairePr, ligneDelegation, ligneSession, nomProjet } from '../src/journal'

test('extraireFait : la derniere ligne bilan::, partie avant | reste:', () => {
  expect(extraireFait('bilan:: Premier | reste: a | besoin: rien\ntexte\nbilan:: Fait X | reste: Y | besoin: rien')).toBe('Fait X')
  expect(extraireFait('bilan:: Fait X | reste: Y | besoin: rien')).toBe('Fait X')
  expect(extraireFait('bilan::   Seul fait  ')).toBe('Seul fait')
  expect(extraireFait('rien ici')).toBeNull()
  expect(extraireFait('bilan::   | reste: x')).toBeNull()
})

test('ligneSession', () => {
  const pr = 'https://github.com/a/b/pull/1'
  expect(ligneSession({ date: '2026-12-02', projet: 'equipe-ia', fait: 'Panneau', livrables: [pr] })).toBe(`- 2026-12-02 · equipe-ia · Panneau · ${pr}`)
  expect(ligneSession({ date: '2026-12-02', projet: 'equipe-ia', fait: 'Panneau', livrables: [] })).toBe('- 2026-12-02 · equipe-ia · Panneau')
  expect(ligneSession({ date: '2026-12-02', projet: 'p', fait: 'F', livrables: [], passationVers: 'Plume' })).toBe('- 2026-12-02 · p · F · passation → Plume')
  expect(ligneSession({ date: '2026-12-02', projet: 'p', fait: 'F', livrables: [pr], passationVers: 'Plume' })).toBe(`- 2026-12-02 · p · F · ${pr} · passation → Plume`)
})

test('ligneSession : une seule ligne meme si le fait en contient plusieurs', () => {
  expect(ligneSession({ date: 'd', projet: 'p', fait: 'a\nb', livrables: [] })).toBe('- d · p · a b')
})

test('ligneDelegation', () => {
  expect(ligneDelegation({ date: '2026-12-02', projet: 'p', par: 'Chef d\'orchestre', description: 'Corriger le bug' })).toBe("- 2026-12-02 · p · délégué par Chef d'orchestre · Corriger le bug")
})

test('extrairePr : premiere URL de PR', () => {
  expect(extrairePr('Creating pull request\nhttps://github.com/marketingbyandry/equipe-ia/pull/12\n')).toBe('https://github.com/marketingbyandry/equipe-ia/pull/12')
  expect(extrairePr('https://github.com/a/b/issues/3')).toBeNull()
  expect(extrairePr('')).toBeNull()
})

test('nomProjet : depot distant, sinon dossier', () => {
  expect(nomProjet('/x/y', 'git@github.com:marketingbyandry/equipe-ia.git')).toBe('equipe-ia')
  expect(nomProjet('/x/y', 'https://github.com/a/b')).toBe('b')
  expect(nomProjet('/x/y', null)).toBe('y')
  expect(nomProjet('/x/y/', null)).toBe('y')
})
