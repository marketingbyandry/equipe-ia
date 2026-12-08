import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { creerFiches, extraireAttribution, avecComplements, EMPRUNTS_PAR_DEFAUT, majOutilsAgents, remplacerOutilsAgents } from '../src/creer-fiches'
import { empruntsValides } from '../src/filtrage'
import { parseFiche } from '../src/fiche'
import { cheminFiche } from '../src/vault'
import type { Fs } from '../src/vault'

const V = '/v'
const ATTRIBUTION = `# Équipe IA — attribution

## Managers

### Chef d'orchestre — priorités, plan, garde-fous
- Skills : \`cap\`, \`paul:*\` (plan, progress), \`loop\`
- Agents : Chief of Staff, Executive Summary Generator
- Connecteurs : Google Calendar, Gmail (lecture)

## Techniciens

### Créateur — s'inspire de tout visuellement et le transforme en rendu
- Skills : \`impeccable\`, \`ui-ux-pro-max:*\` (design, slides), \`ship\`/\`steward\` (lancés par toi)
- Agents : UI Designer, Whimsy Injector
- Connecteurs et MCP : Savee, Figma, (WhatsApp/Telegram en v2)

### Veilleur — veille
- Skills : \`firecrawl\`
- MCP : Scrapling (en premier), camofox

## Autre section
- Skills : \`ignoré\`
`

function fsMemoire(disque: Record<string, string>): Fs {
  return {
    read: async (p) => disque[p] ?? null,
    write: async (p, s) => ((disque[p] = s), true),
    list: async (d) => Object.keys(disque).filter((k) => k.startsWith(d + '/')).map((k) => k.slice(d.length + 1)),
    version: async () => null,
    writeIf: async () => false,
  }
}

test('extraireAttribution : outils = skills + connecteurs/MCP, agents à part, parenthèses et backticks retirés', () => {
  const a = extraireAttribution(ATTRIBUTION)
  expect(a.chef).toEqual({ outils: ['cap', 'paul:*', 'loop', 'Google Calendar', 'Gmail'], agents: ['Chief of Staff', 'Executive Summary Generator'] })
  expect(a.createur?.outils).toEqual(['impeccable', 'ui-ux-pro-max:*', 'ship', 'steward', 'Savee', 'Figma'])
  expect(a.createur?.agents).toEqual(['UI Designer', 'Whimsy Injector'])
  expect(a.veilleur?.outils).toEqual(['firecrawl', 'Scrapling', 'camofox'])
  expect(a.plume).toBeUndefined()
})

test('extraireAttribution : titres de la note v2 (numéro, « (nouveau) »), un `##` sans employé ignoré', () => {
  const a = extraireAttribution(`## Socle commun\n- Skills : \`cap\`\n\n### 1. Chef d'orchestre\n- Skills : \`loop\`, \`paul:*\`\n- MCP : \`mcp__gsc__*\`\n- Agents : Chief of Staff\n\n### 3. Enquêteur (nouveau)\n- Skills : \`product-management:synthesize-research\` (pris au Conseiller)\n- Agents : UX Researcher\n\n### 11. Service client (nouveau)\n- MCP : Gmail (\`reply\`, \`create_draft\`)\n`)
  expect(a.chef).toEqual({ outils: ['loop', 'paul:*', 'mcp__gsc__*'], agents: ['Chief of Staff'] })
  expect(a.enqueteur).toEqual({ outils: ['product-management:synthesize-research'], agents: ['UX Researcher'] })
  expect(a['service-client']?.outils).toEqual(['Gmail'])
})

test('note absente : créée, lisible, outils non vides pour Créateur', async () => {
  const d: Record<string, string> = {}
  const r = await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(r.crees).toHaveLength(13)
  expect(r.ignores).toEqual([])
  const f = parseFiche(d[cheminFiche(V, 'Créateur')]!, {})
  expect(f.lisible).toBe(true)
  expect(f.cle).toBe('createur')
  expect(f.niveau).toBe('technicien')
  expect(f.manager).toBe('Marketeur')
  expect(f.mission).toBe("s'inspire de tout visuellement et le transforme en rendu")
  expect(f.specialite).toBe('visuels, design, vidéo')
  expect(f.alias).toEqual(['créa'])
  expect(f.motsCles).toContain('maquette')
  expect(f.outils.length).toBeGreaterThan(0)
  expect(f.outils).toContain('impeccable')
  expect(f.outils).toContain('ui-ux-pro-max:*')
  expect(f.agents).toEqual(['UI Designer', 'Whimsy Injector'])
  expect(f.liberte).toBe('autonome')
  expect(f.interventions).toBe(0)
  expect(d[cheminFiche(V, 'Créateur')]).toContain('<!-- equipe:journal -->')
})

test('toutes les notes créées se relisent, liberté restreinte comprise', async () => {
  const d: Record<string, string> = {}
  await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  for (const e of EMPLOYES) {
    const f = parseFiche(d[cheminFiche(V, e.nom)]!, {})
    expect(f.lisible).toBe(true)
    expect(f.liberte).toBe(e.liberte)
    expect(f.nom).toBe(e.nom)
  }
})

test('note existante : ignorée, contenu inchangé', async () => {
  const chemin = cheminFiche(V, 'Plume')
  const d: Record<string, string> = { [chemin]: 'ma note à moi\n' }
  const r = await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(r.ignores).toEqual(['Plume'])
  expect(r.crees).toHaveLength(12)
  expect(d[chemin]).toBe('ma note à moi\n')
})

test('note existante au nom NFD : ignorée aussi', async () => {
  const nfd = cheminFiche(V, 'Créateur').normalize('NFD')
  const d: Record<string, string> = { [nfd]: 'ma note\n' }
  const r = await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(r.ignores).toEqual(['Créateur'])
  expect(Object.keys(d).filter((k) => k.normalize('NFC') === cheminFiche(V, 'Créateur'))).toEqual([nfd])
})

const FICHE = '---\ntype: employe\nnom: Plume\ncle: plume\noutils: [vieux]\nagents: [ancien]\ninterventions: 4\nderniere: "2026-12-07"\n---\n\n# Plume\n\n## Journal\n<!-- equipe:journal -->\n- ligne agents: intacte\noutils: dans le corps\n'

test('remplacerOutilsAgents : seulement les deux lignes du frontmatter, le reste octet pour octet', () => {
  const neuf = remplacerOutilsAgents(FICHE, { outils: ['a:*', 'b'], agents: ['X'] })!
  expect(neuf).toBe(FICHE.replace('outils: [vieux]', 'outils: ["a:*", b]').replace('agents: [ancien]', 'agents: [X]'))
  expect(remplacerOutilsAgents('pas de frontmatter', { outils: [], agents: [] })).toBeNull()
  expect(remplacerOutilsAgents('---\nnom: X\n---\n', { outils: [], agents: [] })).toBeNull()
})

test('majOutilsAgents : met à jour les notes existantes, laisse les absentes, signale un conflit', async () => {
  const d: Record<string, string> = { [cheminFiche(V, 'Plume')]: FICHE, [cheminFiche(V, 'Veilleur')]: FICHE.replace('Plume', 'Veilleur') }
  const fs = { ...fsMemoire(d), version: async () => 1, writeIf: async (p: string, s: string) => (p.includes('Veilleur') ? false : ((d[p] = s), true)) }
  const r = await majOutilsAgents(fs, V, `### Plume\n- Skills : \`docx\`\n- Agents : content-builder\n\n### Veilleur\n- Skills : \`firecrawl\`\n`)
  expect(r).toEqual({ maj: ['Plume'], inchanges: [], echecs: ['Veilleur'] })
  expect(d[cheminFiche(V, 'Plume')]).toContain('outils: [docx]\nagents: [content-builder]\ninterventions: 4')
  expect(Object.keys(d)).toHaveLength(2)
})

test('compléments d Antoine : ajoutés une fois, aux employés absents de la note aussi', () => {
  const a = avecComplements({ cm: { outils: ['buffer', 'ig-*'], agents: [] } })
  expect(a.cm?.outils).toEqual(['buffer', 'ig-*', 'x-*'])
  expect(a.veilleur?.outils).toEqual(['firecrawl-*'])
  expect(a['service-client']?.outils).toContain('customer-support:*')
  expect(a['service-client']?.outils).toContain('churn-prevention')
  expect(a.analyste?.outils).toEqual(['analytics'])
  expect(a.enqueteur?.outils).toEqual(['customer-research'])
  expect(a.marketeur?.outils).toEqual(['launch'])
  expect(a.conseiller?.outils).toEqual(['pricing', 'cfo-advisor'])
})

test('extraireAttribution : le point final d une phrase n entre pas dans le nom', () => {
  expect(extraireAttribution("### Plume\n- MCP : Slack, publication Arcads (`arcads_publish_*`).\n").plume?.outils).toEqual(['Slack', 'publication Arcads'])
})

test('extraireAttribution : une phrase qui suit la liste (« . En option : X ») est écartée', () => {
  expect(extraireAttribution('### Builder\n- Skills : `run`, `small-business:build-connector`. En option : Ponytail.\n').builder?.outils).toEqual(['run', 'small-business:build-connector'])
})

test('emprunts par défaut : 3 à 6 au total, tous valides (lecture)', () => {
  const tous = Object.values(EMPRUNTS_PAR_DEFAUT).flat()
  expect(tous.length).toBeGreaterThanOrEqual(3)
  expect(tous.length).toBeLessThanOrEqual(6)
  expect(empruntsValides(tous).ignores).toEqual([])
})

test('--maj : la ligne emprunts est ajoutée après agents seulement si elle manque, jamais remplacée', () => {
  const sans = remplacerOutilsAgents(FICHE, { outils: ['a'], agents: ['X'] }, ['mcp__x__get_*'])!
  expect(sans).toContain('agents: [X]\nemprunts: ["mcp__x__get_*"]\ninterventions: 4')
  const avec = FICHE.replace('agents: [ancien]', 'agents: [ancien]\nemprunts: [a_moi]')
  expect(remplacerOutilsAgents(avec, { outils: ['a'], agents: ['X'] }, ['mcp__x__get_*'])).toContain('emprunts: [a_moi]\ninterventions')
  expect(remplacerOutilsAgents(FICHE, { outils: ['a'], agents: ['X'] })).not.toContain('emprunts')
})

test('fiche créée : ligne emprunts (défauts du Builder)', async () => {
  const d: Record<string, string> = {}
  await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(parseFiche(d[cheminFiche(V, 'Builder')]!, {}).emprunts).toEqual(EMPRUNTS_PAR_DEFAUT.builder)
  expect(parseFiche(d[cheminFiche(V, 'Plume')]!, {}).emprunts).toEqual([])
})

const BLOC = '---\ntype: employe\nnom: Plume\ncle: plume\noutils:\n  - vieux\n  - "x:*"\nagents:\n  - ancien\ninterventions: 4\n---\n\n# Plume\n\n## Journal\n<!-- equipe:journal -->\n- ligne\n'

test('--maj : une liste en bloc (format Obsidian) est remplacée en entier, emprunts après le bloc agents', () => {
  const neuf = remplacerOutilsAgents(BLOC, { outils: ['a', 'b'], agents: ['X'] }, ['mcp__x__get_*'])!
  expect(neuf).toBe(BLOC.replace('outils:\n  - vieux\n  - "x:*"', 'outils: [a, b]').replace('agents:\n  - ancien', 'agents: [X]\nemprunts: ["mcp__x__get_*"]'))
})

test('--maj : emprunts en bloc déjà présent, laissé tel quel', () => {
  const avec = BLOC.replace('interventions', 'emprunts:\n  - mcp__x__get_a\ninterventions')
  expect(remplacerOutilsAgents(avec, { outils: ['a'], agents: ['X'] }, ['mcp__x__get_*'])).toContain('agents: [X]\nemprunts:\n  - mcp__x__get_a\ninterventions')
})
