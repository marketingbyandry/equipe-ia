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

test('annuaire : une ligne par autre employé (clé et spécialité), la consigne demander_a, environ 150 tokens', () => {
  const s = construireSection(base())
  const a = s.slice(s.indexOf('### Annuaire'), s.indexOf('### Rappels'))
  for (const e of EMPLOYES.filter((x) => x.cle !== 'createur')) expect(a).toMatch(new RegExp(`^- ${e.cle} : \\S`, 'm'))
  expect(a).not.toMatch(/^- createur :/m)
  expect(a).toContain('demander_a(clé, …)')
  expect(a.length).toBeLessThanOrEqual(800)
})

test('annuaire : jamais tronqué, même avec une fiche énorme', () => {
  const s = construireSection(base({ fiche: 'x'.repeat(20000), regles: 'r'.repeat(20000) }))
  expect(s.length).toBeLessThanOrEqual(MAX_SECTION)
  expect(s).toContain('- service-client : ')
  expect(s).toContain('demander_a(clé, …)')
})
