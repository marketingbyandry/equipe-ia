import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { parseFiche } from '../src/fiche'
import type { Fiche } from '../src/fiche'
import { MAX_SECTION, construireSection } from '../src/reveil'

const createur = EMPLOYES.find((e) => e.cle === 'createur')!
const base = (surcharge: Partial<Fiche> = {}): Fiche => ({
  ...parseFiche('', createur),
  fiche: 'Il travaille en silence.',
  regles: '- Toujours une palette',
  journal: ['- j1', '- j2', '- j3', '- j4', '- j5', '- j6', '- j7'],
  outils: ['impeccable', 'Savee'],
  agents: ['UI Designer'],
  manager: 'Marketeur',
  lisible: true,
  ...surcharge,
})

test('la section contient identite, rappels, fiche, regles et 5 lignes de journal', () => {
  const s = construireSection(base())
  for (const x of ['Créateur', createur.mission, 'autonome', 'Marketeur', 'bilan::', 'Employé: Créateur', '[Créateur]', 'impeccable', 'UI Designer', 'ToolSearch', 'Il travaille en silence.', '- Toujours une palette'])
    expect(s).toContain(x)
  for (const j of ['- j1', '- j5']) expect(s).toContain(j)
  for (const j of ['- j6', '- j7']) expect(s).not.toContain(j)
})

test('fiche de 20 000 caracteres : plafond respecte, outils et rappels conserves', () => {
  const s = construireSection(base({ fiche: 'x'.repeat(20000), regles: 'r'.repeat(20000) }))
  expect(s.length).toBeLessThanOrEqual(MAX_SECTION)
  expect(s).toContain('impeccable')
  expect(s).toContain('bilan::')
  expect(s).toContain('Employé: Créateur')
})

test('la fiche est tronquee en dernier (apres les regles)', () => {
  const s = construireSection(base({ fiche: 'f'.repeat(3000), regles: 'r'.repeat(20000) }))
  expect(s.length).toBeLessThanOrEqual(MAX_SECTION)
  expect(s).toContain('f'.repeat(3000))
})

test('combinaison 7, maillon 2 : Createur courant, Community manager ensuite', () => {
  const s = construireSection(base(), { id: '7', index: 2 })
  expect(s).toContain('Contenu → réseaux')
  expect(s).toMatch(/Plume → \[Créateur\] \(maillon courant\) → Community manager/)
})

test('sans combinaison : pas de ligne de chaine', () => {
  expect(construireSection(base())).not.toContain('maillon courant')
})

test('annuaire : une ligne, les 13 clés avec leur spécialité lue dans les fiches, consigne demander_a, ≤ 520 caractères (~210 tokens mesurés)', () => {
  const annuaire = EMPLOYES.map((e) => ({ cle: e.cle, specialite: e.cle === 'builder' ? 'spécialité de fiche' : e.specialite }))
  const s = construireSection(base(), undefined, annuaire)
  const ligne = s.split('\n').find((l) => l.startsWith('Annuaire'))!
  expect(ligne).toBeDefined()
  for (const e of EMPLOYES) expect(ligne).toContain(`${e.cle}: `)
  expect(ligne).toContain('builder: spécialité de fiche')
  expect(ligne).toContain('demander_a(clé, …)')
  expect(ligne.length).toBeLessThanOrEqual(520)
})

test('annuaire par défaut : spécialités du registre', () => {
  const ligne = construireSection(base()).split('\n').find((l) => l.startsWith('Annuaire'))!
  for (const e of EMPLOYES) expect(ligne).toContain(`${e.cle}: ${e.specialite}`)
})

test('annuaire : jamais tronqué, même avec une fiche énorme', () => {
  const s = construireSection(base({ fiche: 'x'.repeat(20000), regles: 'r'.repeat(20000) }))
  expect(s.length).toBeLessThanOrEqual(MAX_SECTION)
  expect(s).toContain('service-client: ')
  expect(s).toContain('demander_a(clé, …)')
})

test('memo : ce qui etait en cours apparait dans la section, avant la fiche', () => {
  const s = construireSection(base(), undefined, undefined, 'refonte du hero Oussa')
  expect(s).toContain('### Mémo')
  expect(s).toContain('refonte du hero Oussa')
  expect(s.indexOf('### Mémo')).toBeLessThan(s.indexOf('### Fiche'))
})

test('memo absent : aucune section Memo', () => {
  expect(construireSection(base())).not.toContain('### Mémo')
  expect(construireSection(base(), undefined, undefined, null)).not.toContain('### Mémo')
})

test('memo : jamais tronque, meme avec une fiche enorme', () => {
  const s = construireSection(base({ fiche: 'x'.repeat(20000), regles: 'r'.repeat(20000) }), undefined, undefined, 'refonte du hero')
  expect(s.length).toBeLessThanOrEqual(MAX_SECTION)
  expect(s).toContain('refonte du hero')
})
