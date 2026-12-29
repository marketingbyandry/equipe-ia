import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { HOME, aujourdhui, brancher, demarrer, dire, note, reponse } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const
const BAND = {
  plugin: 'equipe-ia',
  component: 'AbovePrompt',
  requestId: 'bande',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 80, scroll: { offset: 0, bodyRows: 5 } },
} as const
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const monter = ($: any, surface: string) => $.ui.mount({ ...PANE, surface })
const monterBande = ($: any, surface: string) => $.ui.mount({ ...BAND, surface })
const textes = async (ui: any) => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string)

test('sans titulaire : « aucun titulaire », trois groupes, les 10 employés', async ($, on) => {
  brancher(on)
  await demarrer($)
  for (const surface of SURFACES) {
    const ui = await monter($, surface)
    const t = (await textes(ui)).join('\n')
    expect(t).toContain('aucun titulaire')
    for (const g of ['Visionnaire', 'Managers', 'Techniciens', 'Toi']) expect(t).toContain(g)
    for (const e of EMPLOYES) expect(await ui.find({ key: 'emp-' + e.cle })).toBeDefined()
    await ui.unmount()
  }
})

test('titulaire Créateur : en-tête, bouton Libérer sur sa ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@createur go')
  const ui = await monter($, 'desktop')
  expect((await textes(ui)).join('\n')).toContain('titulaire : Créateur')
  expect((await ui.find({ key: 'emp-createur' }))?.props.label).toBe('Libérer')
  await ui.press({ key: 'emp-createur' })
  expect((await textes(ui)).join('\n')).toContain('aucun titulaire')
  expect(m.statuts.at(-1)).toBeUndefined()
  await ui.unmount()
})

test('clic sur la ligne Plume : titulaire Plume', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monter($, 'terminal')
  await ui.press({ key: 'emp-plume' })
  expect(m.statuts.at(-1)).toBe('◆ Plume')
  expect((await textes(ui)).join('\n')).toContain('titulaire : Plume')
  await ui.unmount()
})

test('ligne : mission, liberté restreinte, ancienneté', async ($, on) => {
  const m = brancher(on)
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('derniere: ""', `derniere: "${new Intl.DateTimeFormat('sv-SE').format(new Date(Date.now() - 864e5))}"`)
  await demarrer($)
  const ui = await monter($, 'desktop')
  const t = (await textes(ui)).join('\n')
  expect(t).toContain('jamais')
  expect(t).toContain('hier')
  expect(t).toContain('demande-d-abord')
  // Depuis le 09/12, plus aucun employé n'est en lecture seule dans la table : la ligne n'affiche plus ce niveau.
  expect(t).not.toContain('lecture-seule')
  await ui.unmount()
})

test('combinaison 7 : titulaire marketeur, index 0, « Passer à Plume »', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monter($, 'desktop')
  await ui.press({ key: 'onglet-combinaisons' })
  expect((await ui.find({ key: 'combo-1' }))?.props.label).toContain('★')
  expect((await ui.find({ key: 'combo-7' }))?.props.label).not.toContain('★')
  await ui.press({ key: 'combo-7' })
  expect(m.statuts.at(-1)).toBe('◆ Marketeur · Contenu → réseaux')
  expect((await ui.find({ key: 'passer' }))?.props.label).toBe('Passer à Plume')
  expect((await textes(ui)).join('\n')).toContain('[Marketeur] (maillon courant)')
  await ui.press({ key: 'passer' })
  expect(m.statuts.at(-1)).toBe('◆ Plume · Contenu → réseaux')
  await ui.unmount()
})

test('maillon « Toi » : « À toi », pas de titulaire, Passer disponible', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monter($, 'desktop')
  await ui.press({ key: 'onglet-combinaisons' })
  await ui.press({ key: 'combo-5' })
  await ui.press({ key: 'passer' })
  expect((await textes(ui)).join('\n')).toContain('À toi')
  expect(m.statuts.at(-1)).toBe('◆ À toi · Garde-fou outils')
  expect((await ui.find({ key: 'passer' }))?.props.label).toBe('Terminer')
  await ui.press({ key: 'passer' })
  expect(m.statuts.at(-1)).toBeUndefined()
  await ui.unmount()
})

test('fiche manquante : ligne grisée', async ($, on) => {
  const m = brancher(on)
  delete m.disque[note('Plume')]
  await demarrer($)
  const ui = await monter($, 'desktop')
  expect((await textes(ui)).filter((t: string) => t.includes('fiche manquante'))).toHaveLength(1)
  await ui.unmount()
})

test('pied Jarvis : restes comptés, masqué si aucun fichier', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  let ui = await monter($, 'desktop')
  expect((await textes(ui)).join('\n')).not.toContain('Jarvis')
  await ui.unmount()
  m.disque[`${HOME}/.aos-employes/le-playbook/RESTES.md`] = '# Restes\n\n## Ouverts\n- R-001 | a\n- R-002 | b\n\n## Clos\n- R-003 | c\n'
  m.disque[`${HOME}/.aos-employes/autre/RESTES.md`] = '## Ouverts\n- R-001 | a\n'
  ui = await monter($, 'desktop')
  expect((await textes(ui)).join('\n')).toContain('Jarvis · 3 restes ouverts')
  await ui.unmount()
})

test('mémo de reprise : la ligne de l employé interrompu porte ce qu il avait en cours, tronqué', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@createur maquette du hero Oussa, trois variantes de la carte prix et la bannière du blog en 1200x630')
  await dire($, '@plume écris la page de vente')
  const ui = await monter($, 'desktop')
  const lignes = await textes(ui)
  const memos = lignes.filter((t: string) => t.startsWith('en pause : '))
  expect(memos).toHaveLength(1)
  expect(memos[0]).toContain('maquette du hero Oussa')
  // Lisible à 110 colonnes, mémo de 120 caractères compris.
  expect(memos[0]!.length).toBeLessThanOrEqual(81)
  expect(memos[0]!.endsWith('…')).toBe(true)
  await ui.unmount()
})

test('Community manager : bouton « Autoriser une publication » ouvre un seul appel', async ($, on) => {
  brancher(on)
  await demarrer($)
  const ui = await monter($, 'desktop')
  expect(await ui.find({ key: 'autoriser' })).toBeUndefined()
  await ui.press({ key: 'emp-cm' })
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toBeDefined()
  await ui.press({ key: 'autoriser' })
  expect((await post()).deny).toBeUndefined()
  expect((await post()).deny).toBeDefined()
  await ui.unmount()
})

test('parcours réel : refus, fin de tour, bouton, message ordinaire, publication acceptée', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@cm programme le post')
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toBeDefined()
  await reponse($, 'à valider')
  const ui = await monter($, 'desktop')
  await ui.press({ key: 'autoriser' })
  await dire($, 'vas-y')
  expect((await post()).deny).toBeUndefined()
  await ui.unmount()
})

test('bande : suggestion Créateur, Réveiller change le titulaire', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monterBande($, 'terminal')
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await dire($, 'fais-moi une maquette et un visuel')
  expect((await textes(ui)).join('\n')).toContain('Créateur ?')
  expect(m.statuts.at(-1)).toBeUndefined()
  await ui.press({ key: 'reveiller' })
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await ui.unmount()
})

test('bande : Ignorer masque la suggestion jusqu à la fin de la session', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monterBande($, 'desktop')
  await dire($, 'une maquette et un visuel')
  await ui.press({ key: 'ignorer' })
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  await dire($, 'encore une maquette et un visuel')
  expect(await ui.find({ type: 'Text' })).toBeUndefined()
  expect(m.statuts.at(-1)).toBeUndefined()
  await ui.unmount()
})

test('bande : en combinaison, « fini » propose « Passer à <suivant> »', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const pane = await monter($, 'desktop')
  await pane.press({ key: 'onglet-combinaisons' })
  await pane.press({ key: 'combo-9' })
  const ui = await monterBande($, 'desktop')
  await dire($, 'fini')
  expect((await textes(ui)).join('\n')).toContain('Passer à Chef d\'orchestre ?')
  expect(m.statuts.at(-1)).toBe('◆ Maintenance · Santé du système (matin)')
  await ui.press({ key: 'passer-bande' })
  expect(m.statuts.at(-1)).toBe("◆ Chef d'orchestre · Santé du système (matin)")
  await ui.unmount()
  await pane.unmount()
})

test('aujourd hui : ancienneté d une intervention du jour', async ($, on) => {
  const m = brancher(on)
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('derniere: ""', `derniere: "${aujourdhui()}"`)
  await demarrer($)
  const ui = await monter($, 'desktop')
  expect((await textes(ui)).join('\n')).toContain("aujourd'hui")
  await ui.unmount()
})

test('combinaison lancée avec le titulaire déjà premier maillon : sa ligne est journalisée avant la remise à zéro', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@chef prépare lundi')
  const ui = await monter($, 'desktop')
  await ui.press({ key: 'onglet-combinaisons' })
  await ui.press({ key: 'combo-1' })
  const n = m.disque[note("Chef d'orchestre")]!
  expect(n).toContain('prépare lundi')
  expect(n).toContain('interventions: 1')
  await ui.unmount()
})

test('passage vers « Toi » : « passation → Toi » en fin de ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const ui = await monter($, 'desktop')
  await ui.press({ key: 'onglet-combinaisons' })
  await ui.press({ key: 'combo-5' })
  await dire($, 'analyse le marché')
  await ui.press({ key: 'passer' })
  const ligne = m.disque[note('Conseiller')]!.split('\n').find((l) => l.startsWith('- 20'))!
  expect(ligne.endsWith(' · passation → Toi')).toBe(true)
  await ui.unmount()
})
