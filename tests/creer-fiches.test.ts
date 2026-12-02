import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { creerFiches, extraireAttribution } from '../src/creer-fiches'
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

test('note absente : créée, lisible, outils non vides pour Créateur', async () => {
  const d: Record<string, string> = {}
  const r = await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(r.crees).toHaveLength(10)
  expect(r.ignores).toEqual([])
  const f = parseFiche(d[cheminFiche(V, 'Créateur')]!, {})
  expect(f.lisible).toBe(true)
  expect(f.cle).toBe('createur')
  expect(f.niveau).toBe('technicien')
  expect(f.manager).toBe('Marketeur')
  expect(f.mission).toBe("s'inspire de tout visuellement et le transforme en rendu")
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
  expect(r.crees).toHaveLength(9)
  expect(d[chemin]).toBe('ma note à moi\n')
})

test('note existante au nom NFD : ignorée aussi', async () => {
  const nfd = cheminFiche(V, 'Créateur').normalize('NFD')
  const d: Record<string, string> = { [nfd]: 'ma note\n' }
  const r = await creerFiches(fsMemoire(d), V, ATTRIBUTION)
  expect(r.ignores).toEqual(['Créateur'])
  expect(Object.keys(d).filter((k) => k.normalize('NFC') === cheminFiche(V, 'Créateur'))).toEqual([nfd])
})
