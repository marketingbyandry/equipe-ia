import { expect, test } from 'claude-code/testing'
import { insererJournal, majCompteurs, parseFiche } from '../src/fiche'

const MARQUEUR = '<!-- equipe:journal -->'
const COMPLETE = `---
type: employe
nom: Créateur
cle: createur
alias: [créa]
niveau: technicien          # manager | technicien
manager: Marketeur
mission: "S'inspire de tout visuellement : et le transforme"
liberte: autonome
mots_cles: [maquette, visuel, design]
outils: [impeccable, "ui-ux-pro-max:*", Savee]
agents: [UI Designer, UX Researcher]
interventions: 3
derniere: "2026-11-30"
---

# Créateur

## Fiche
Comment il travaille.

## Règles apprises
- Toujours une palette

## Journal
${MARQUEUR}
- 2026-12-01 · a · b · c
- 2026-11-30 · a · b · c
`

test('frontmatter complet : tous les champs', () => {
  const f = parseFiche(COMPLETE, {})
  expect(f.lisible).toBe(true)
  expect(f.nom).toBe('Créateur')
  expect(f.cle).toBe('createur')
  expect(f.alias).toEqual(['créa'])
  expect(f.niveau).toBe('technicien')
  expect(f.manager).toBe('Marketeur')
  expect(f.mission).toBe("S'inspire de tout visuellement : et le transforme")
  expect(f.liberte).toBe('autonome')
  expect(f.motsCles).toEqual(['maquette', 'visuel', 'design'])
  expect(f.outils).toEqual(['impeccable', 'ui-ux-pro-max:*', 'Savee'])
  expect(f.agents).toEqual(['UI Designer', 'UX Researcher'])
  expect(f.interventions).toBe(3)
  expect(f.derniere).toBe('2026-11-30')
  expect(f.fiche).toBe('Comment il travaille.')
  expect(f.regles).toBe('- Toujours une palette')
  expect(f.journal).toEqual(['- 2026-12-01 · a · b · c', '- 2026-11-30 · a · b · c'])
})

test('liste YAML en bloc', () => {
  const md = '---\nnom: Plume\noutils:\n  - impeccable\n  - "x:*"\nagents:\n  - Content Creator\n---\n'
  const f = parseFiche(md, {})
  expect(f.lisible).toBe(true)
  expect(f.outils).toEqual(['impeccable', 'x:*'])
  expect(f.agents).toEqual(['Content Creator'])
})

test('champ liberte absent : valeur de defaut', () => {
  const f = parseFiche('---\nnom: Community manager\n---\n', { liberte: 'demande-d-abord', mission: 'm' })
  expect(f.lisible).toBe(true)
  expect(f.liberte).toBe('demande-d-abord')
  expect(f.mission).toBe('m')
})

test('liberte inconnue : valeur de defaut, pas de crash', () => {
  const f = parseFiche('---\nliberte: n-importe-quoi\n---\n', { liberte: 'lecture-seule' })
  expect(f.liberte).toBe('lecture-seule')
})

test('frontmatter non ferme : illisible, defauts', () => {
  const f = parseFiche('---\nnom: X\nmission: y\n', { nom: 'Défaut', liberte: 'autonome' })
  expect(f.lisible).toBe(false)
  expect(f.nom).toBe('Défaut')
})

test('aucun frontmatter : illisible', () => {
  expect(parseFiche('# juste du texte\n', {}).lisible).toBe(false)
})

test('insererJournal sans marqueur : marqueur cree sous ## Journal', () => {
  const md = '---\nnom: X\n---\n\n## Fiche\nf\n\n## Journal\n'
  const r = insererJournal(md, '- 2026-12-02 · p · fait')
  expect(r.md).toContain(`## Journal\n${MARQUEUR}\n- 2026-12-02 · p · fait`)
  expect(r.archive).toEqual([])
})

test('insererJournal sans section Journal : section creee en fin', () => {
  const r = insererJournal('---\nnom: X\n---\n\n## Fiche\nf\n', '- l')
  expect(r.md.endsWith(`## Journal\n${MARQUEUR}\n- l\n`)).toBe(true)
})

test('insererJournal avec marqueur : ligne juste sous le marqueur', () => {
  const r = insererJournal(COMPLETE, '- 2026-12-02 · p · fait')
  expect(r.md).toContain(`${MARQUEUR}\n- 2026-12-02 · p · fait\n- 2026-12-01 · a · b · c`)
  expect(r.md.startsWith(COMPLETE.slice(0, COMPLETE.indexOf(MARQUEUR)))).toBe(true)
})

test('61e ligne : la plus ancienne part en archive', () => {
  let md = '---\nnom: X\n---\n\n## Journal\n'
  for (let i = 0; i < 60; i++) md = insererJournal(md, `- ligne ${i}`).md
  expect(parseFiche(md, {}).journal).toHaveLength(60)
  const r = insererJournal(md, '- ligne 60')
  expect(r.archive).toEqual(['- ligne 0'])
  const j = parseFiche(r.md, {}).journal
  expect(j).toHaveLength(60)
  expect(j[0]).toBe('- ligne 60')
  expect(r.md).not.toContain('- ligne 0\n')
})

test('majCompteurs : +1, date, corps inchange octet pour octet', () => {
  const r = majCompteurs(COMPLETE, '2026-12-02')
  expect(r).toContain('interventions: 4\n')
  expect(r).toContain('derniere: "2026-12-02"\n')
  const corps = (s: string) => s.slice(s.indexOf('\n---\n') + 5)
  expect(corps(r)).toBe(corps(COMPLETE))
  expect(parseFiche(r, {}).interventions).toBe(4)
})

test('majCompteurs : champs absents ajoutes dans le frontmatter', () => {
  const r = majCompteurs('---\nnom: X\n---\ncorps\n', '2026-12-02')
  expect(r).toBe('---\nnom: X\ninterventions: 1\nderniere: "2026-12-02"\n---\ncorps\n')
})

test('majCompteurs : une date plus ancienne ne fait pas reculer derniere', () => {
  const r = majCompteurs(COMPLETE, '2026-11-01')
  expect(r).toContain('derniere: "2026-11-30"\n')
  expect(r).toContain('interventions: 4\n')
})

test('emprunts : liste de la fiche, vide par défaut', () => {
  expect(parseFiche('---\nnom: Plume\nemprunts: ["mcp__x__get_*", y]\n---\n', {}).emprunts).toEqual(['mcp__x__get_*', 'y'])
  expect(parseFiche('---\nnom: Plume\n---\n', {}).emprunts).toEqual([])
})

test('specialite : lue dans la fiche, sinon défaut, sinon trois premiers éléments de la mission', () => {
  expect(parseFiche('---\nnom: X\nspecialite: "a, b, c"\n---\n', { specialite: 'd' }).specialite).toBe('a, b, c')
  expect(parseFiche('---\nnom: X\n---\n', { specialite: 'd' }).specialite).toBe('d')
  expect(parseFiche('---\nnom: X\nmission: "un, deux, trois, quatre ; suite"\n---\n', {}).specialite).toBe('un, deux, trois')
})
