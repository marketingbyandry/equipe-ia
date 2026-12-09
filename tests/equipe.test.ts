import { expect, test } from 'claude-code/testing'
import { COMBINAISONS, EMPLOYES, employePourAgent, lireArobase, normaliser, resoudreNom } from '../src/equipe'

test('la table compte les 13 employes de la note v2', () => {
  expect(EMPLOYES.map((e) => e.cle)).toEqual(['chef', 'conseiller', 'marketeur', 'relecteur', 'builder', 'createur', 'plume', 'cm', 'veilleur', 'maintenance', 'enqueteur', 'analyste', 'service-client'])
  expect(EMPLOYES.filter((e) => e.liberte !== 'autonome').map((e) => [e.cle, e.liberte])).toEqual([
    ['cm', 'demande-d-abord'],
    ['veilleur', 'demande-d-abord'],
    ['enqueteur', 'demande-d-abord'],
    ['analyste', 'demande-d-abord'],
    ['service-client', 'demande-d-abord'],
  ])
})

test('normaliser : minuscules, sans accents, NFC', () => {
  expect(normaliser('Créateur')).toBe('createur')
  expect(normaliser('Créateur')).toBe('createur')
})

test('resoudreNom : cle, nom, alias', () => {
  expect(resoudreNom('Créateur')).toBe('createur')
  expect(resoudreNom('CREA')).toBe('createur')
  expect(resoudreNom('créa')).toBe('createur')
  expect(resoudreNom("Chef d'orchestre")).toBe('chef')
  expect(resoudreNom('community manager')).toBe('cm')
  expect(resoudreNom('inconnu')).toBeNull()
})

test('lireArobase : reveil en tout debut de message seulement', () => {
  expect(lireArobase('@cm programme le post')).toEqual({ cle: 'cm', reste: 'programme le post' })
  expect(lireArobase('@Community Manager go')).toEqual({ cle: 'cm', reste: 'go' })
  expect(lireArobase('@Créateur fais X')).toEqual({ cle: 'createur', reste: 'fais X' })
  expect(lireArobase('@createur')).toEqual({ cle: 'createur', reste: '' })
  expect(lireArobase("@chef d'orchestre : priorités ?")).toEqual({ cle: 'chef', reste: ': priorités ?' })
  expect(lireArobase('@chef')).toEqual({ cle: 'chef', reste: '' })
  expect(lireArobase('écris à jean@gmail.com')).toBeNull()
  expect(lireArobase('@inconnu salut')).toBeNull()
  expect(lireArobase('@createurs salut')).toBeNull()
  expect(lireArobase('  @cm salut')).toBeNull()
})

test('employePourAgent : table agents -> employes', () => {
  expect(employePourAgent('dev-builder')).toBe('builder')
  expect(employePourAgent('everything-claude-code:code-reviewer')).toBe('relecteur')
  expect(employePourAgent('everything-claude-code:planner')).toBe('builder')
  expect(employePourAgent('vercel:deploy')).toBe('builder')
  expect(employePourAgent('quality-reviewer')).toBe('relecteur')
  expect(employePourAgent('Reality Checker')).toBe('relecteur')
  expect(employePourAgent('content-builder')).toBe('plume')
  expect(employePourAgent('UI Designer')).toBe('createur')
  expect(employePourAgent('Business Strategist')).toBe('conseiller')
  expect(employePourAgent('Chief of Staff')).toBe('chef')
  expect(employePourAgent('SEO Specialist')).toBe('marketeur')
  expect(employePourAgent('Explore')).toBe('builder')
  expect(employePourAgent('web-fetch')).toBe('veilleur')
  expect(employePourAgent('UX Researcher')).toBe('enqueteur')
  expect(employePourAgent('Research Synthesist')).toBe('enqueteur')
  expect(employePourAgent('impeccable-finish-reviewer')).toBe('createur')
  expect(employePourAgent('impeccable-motion-reviewer')).toBe('relecteur')
  expect(employePourAgent('claude-code-guide')).toBe('maintenance')
  expect(employePourAgent('statusline-setup')).toBe('maintenance')
  expect(employePourAgent('fork')).toBeNull()
  expect(employePourAgent('')).toBeNull()
})

test('nouveaux employes : cles, alias, @nom', () => {
  expect(resoudreNom('Service client')).toBe('service-client')
  expect(resoudreNom('enquêteur')).toBe('enqueteur')
  expect(lireArobase('@Service client une réponse')).toEqual({ cle: 'service-client', reste: 'une réponse' })
  expect(lireArobase('@analyste kpi')).toEqual({ cle: 'analyste', reste: 'kpi' })
})

test('combinaisons : 10, les 3 premieres recommandees, maillons connus', () => {
  expect(COMBINAISONS).toHaveLength(10)
  expect(COMBINAISONS.filter((c) => c.recommandee).map((c) => c.id)).toEqual(['1', '2', '3'])
  const cles = new Set([...EMPLOYES.map((e) => e.cle), 'toi'])
  for (const c of COMBINAISONS) for (const m of c.maillons) expect(cles.has(m)).toBe(true)
  expect(COMBINAISONS.find((c) => c.id === '7')?.maillons).toEqual(['marketeur', 'plume', 'createur', 'cm', 'veilleur'])
  expect(COMBINAISONS.find((c) => c.id === '2')?.maillons).toEqual(['veilleur', 'marketeur', 'plume', 'toi', 'veilleur', 'conseiller'])
})

test('spécialité : trois éléments au plus, 30 caractères au plus, pour chacun des 13 employés', () => {
  expect(EMPLOYES).toHaveLength(13)
  for (const e of EMPLOYES) {
    expect(e.specialite.split(',').length).toBeLessThanOrEqual(3)
    expect(e.specialite.length).toBeLessThanOrEqual(30)
  }
})

test('mission et spécialité : ni guillemet ni antislash (écrites entre guillemets dans le YAML des fiches)', () => {
  for (const e of EMPLOYES) for (const v of [e.mission, e.specialite]) expect(v).not.toMatch(/["\\]/)
})
