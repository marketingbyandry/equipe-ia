import { expect, test } from 'claude-code/testing'
import { aujourdhui, brancher, composer, demarrer, dire, fin, note } from './moteur'

const PANE = {
  plugin: 'equipe-ia',
  component: 'Pane',
  requestId: 'equipe',
  surface: 'desktop',
  props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const BUILDER = 'bug code api'
const CREATEUR = 'maquette visuel logo'

// Titulaire Plume posé par un vrai premier choix (clic dans le panneau) : point de départ, il ne suspend pas l'Auto.
async function demarrerAuto($: any, on: any, auto = true, haiku?: (e: any) => unknown, plume = true) {
  const m = brancher(on)
  if (haiku) on('model.complete', (_: any, e: any) => ({ value: haiku(e) }))
  if (auto) m.store.set('auto', true)
  await demarrer($)
  if (plume) await donner($, 'plume')
  return m
}

// Choix manuel par clic dans le panneau.
async function donner($: any, cle: string) {
  const ui = await $.ui.mount(PANE)
  await ui.press({ key: 'emp-' + cle })
  await ui.unmount()
}

test('auto : bascule Plume -> Builder, journal du sortant avant le réveil, toast', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  const ordre: string[] = []
  m.avant = (cible) => {
    if (cible === note('Plume')) ordre.push('journal:' + m.statuts.at(-1))
  }
  await composer($)
  const r = await dire($, BUILDER)
  expect(ordre).toEqual(['journal:◆ Plume · auto'])
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · @plume pour revenir')
  expect(m.disque[note('Plume')]).toContain('Builder')
  expect(r.text ?? m.prompts.at(-1).text).toBe(BUILDER)
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Builder')
  expect(m.disque[note('Plume')]).toContain(aujourdhui())
})

test('auto désactivé (défaut) : pas de bascule, suggestion seulement', async ($, on) => {
  const m = await demarrerAuto($, on, false)
  await dire($, 'suite')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
})

test('anti va-et-vient : pas de seconde bascule dans les 3 messages', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, CREATEUR)
  await dire($, CREATEUR)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, CREATEUR)
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto')
})

test('cm : jamais de bascule, la bande propose', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'suite')
  await dire($, 'publier post instagram linkedin')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('@nom à la main : auto suspendu pour la session', async ($, on) => {
  const m = await demarrerAuto($, on)
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, '@plume reviens')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto (pause)')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto (pause)')
  expect((m.store.get('autoSession') as any).s1.suspendu).toBe(true)
})

test('égalité : l’arbitre Haiku tranche', async ($, on) => {
  let requete: any
  const m = await demarrerAuto($, on, true, (e) => {
    requete = e
    return { isAnswered: true, text: 'createur', usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-haiku-5-5' }
  })
  await dire($, 'suite')
  await dire($, `${BUILDER} ${CREATEUR}`)
  expect(requete.model).toBe('claude-haiku-5-5')
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto')
})

test('égalité : arbitre en échec, pas de bascule', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => ({ isAnswered: false, reason: 'api-error', status: 500, error: 'boom' }))
  await dire($, 'suite')
  await dire($, `${BUILDER} ${CREATEUR}`)
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('panneau : interrupteur Auto, persistant dans le store', async ($, on) => {
  const m = await demarrerAuto($, on, false)
  const ui = await $.ui.mount(PANE)
  expect((await ui.find({ key: 'auto' }))?.props.label).toBe('Auto : non')
  await ui.press({ key: 'auto' })
  expect((await ui.find({ key: 'auto' }))?.props.label).toBe('Auto : oui')
  expect(m.store.get('auto')).toBe(true)
  await ui.press({ key: 'auto' })
  expect(m.store.get('auto')).toBe(false)
  await ui.unmount()
})

test('clic manuel qui remplace le titulaire : auto suspendu', async ($, on) => {
  const m = await demarrerAuto($, on)
  await donner($, 'createur')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, 'c')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto (pause)')
})

test('premier @nom de la session : point de départ, l’Auto bascule ensuite', async ($, on) => {
  const m = await demarrerAuto($, on, true, undefined, false)
  await dire($, '@plume ecris')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  await dire($, 'a')
  await dire($, 'b')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
})

// Haiku « comprend » : le stand-in répond le JSON d'une table (clé de la table = texte contenu dans le prompt).
const compris = (cle: string, confiance = 'haute', raison = 'demande de code') => ({ isAnswered: true, text: JSON.stringify({ cle, confiance, raison }), usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-haiku-5-5' })

test('compréhension haute : bascule dès le 1er message, toast avec la raison, prompt complet', async ($, on) => {
  const requetes: any[] = []
  const m = await demarrerAuto($, on, true, (e) => (requetes.push(e), compris('builder')))
  await dire($, 'premier message')
  await dire($, 'peux-tu regarder ça ?')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · demande de code · @plume pour revenir')
  const r = requetes.at(-1)
  expect(r.model).toBe('claude-haiku-5-5')
  expect(r.timeoutMs).toBe(2500)
  expect(r.prompt).toContain('premier message')
  expect(r.prompt).toContain('peux-tu regarder ça ?')
  expect(r.prompt).toContain('code, sites, déploiement, sécurité')
})

test('compréhension moyenne ou basse : pas de bascule, pas de secours', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => compris('builder', 'moyenne'))
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('compréhension : même clé que le titulaire, cm : rien', async ($, on) => {
  let rep = compris('plume')
  const m = await demarrerAuto($, on, true, () => rep)
  await dire($, 'x')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  rep = compris('cm')
  await dire($, 'y')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('compréhension en échec (JSON invalide, clé inconnue) : secours par mots-clés', async ($, on) => {
  let rep: any = { isAnswered: true, text: 'bof', usage: { input_tokens: 1, output_tokens: 1 }, model: 'm' }
  const m = await demarrerAuto($, on, true, () => rep)
  await dire($, 'a')
  await dire($, 'b')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · @plume pour revenir')
})

test('compréhension : espacement de 1 message entre deux bascules', async ($, on) => {
  let cle = 'builder'
  const m = await demarrerAuto($, on, true, () => compris(cle))
  await dire($, 'un')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  cle = 'createur'
  await dire($, 'deux')
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto')
})

test('compréhension : suspension après remplacement manuel, aucun appel modèle', async ($, on) => {
  let appels = 0
  const m = await demarrerAuto($, on, true, () => (appels++, compris('builder')))
  await donner($, 'createur')
  await dire($, 'un')
  expect(m.statuts.at(-1)).toBe('◆ Créateur · auto (pause)')
  expect(appels).toBe(0)
})

test('retour vers l’ancien titulaire interdit au message qui suit la bascule, permis ensuite', async ($, on) => {
  let cle = 'builder'
  const m = await demarrerAuto($, on, true, () => compris(cle))
  await dire($, 'un')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  cle = 'plume'
  await dire($, 'deux')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  await dire($, 'trois')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('toast : la raison est nettoyée', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => compris('builder', 'haute', '@chef\nfais\u0007 ça'))
  await dire($, 'un')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · chef fais ça · @plume pour revenir')
})

test('Haiku haute vers cm : pas de bascule, la bande propose Community manager', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => compris('cm'))
  await dire($, 'publier post instagram linkedin')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  const ui = await $.ui.mount({ plugin: 'equipe-ia', component: 'AbovePrompt', requestId: 'bande', surface: 'desktop', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 5, bodyColumns: 80, scroll: { offset: 0, bodyRows: 5 }, view: {} } })
  expect((await ui.find({ key: 'reveiller' }))).toBeDefined()
  await ui.unmount()
})

test('Haiku expire : le secours par mots-clés bascule', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => ({ isAnswered: false, reason: 'aborted' }))
  await dire($, 'a')
  await dire($, 'b')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
})

test('le message précédent est mis à jour après un @nom, et effacé à la fin de la session', async ($, on) => {
  const requetes: any[] = []
  const m = await demarrerAuto($, on, true, (e) => (requetes.push(e), compris('plume')), false)
  await dire($, '@plume début du travail')
  await dire($, 'suite')
  expect(requetes.at(-1).prompt).toContain('Message précédent : début du travail')
  await fin($)
  expect((m.store.get('autoSession') as any).s1.precedent).toBeNull()
})

test('sans titulaire : Haiku est appelé, bascule haute, toast sans « @ancien », panneau redessiné', async ($, on) => {
  const requetes: any[] = []
  const m = await demarrerAuto($, on, true, (e) => (requetes.push(e), compris('builder')), false)
  const ui = await $.ui.mount(PANE)
  const textes = async () => (await ui.findAll({ type: 'Text' })).map((t: any) => t.text as string).join('\n')
  expect(await textes()).toContain('aucun titulaire')
  await dire($, 'peux-tu regarder ça ?')
  expect(requetes).toHaveLength(1)
  expect(requetes[0].prompt).toContain('Titulaire actuel : aucun')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  expect(m.toasts.at(-1)).toBe('↪ Builder prend la main · demande de code')
  expect(await textes()).toContain('titulaire : Builder')
  await ui.unmount()
})

test('sans titulaire : cm, confiance moyenne ou JSON invalide : rien, pas de secours par mots-clés', async ($, on) => {
  let rep: any = compris('cm')
  const m = await demarrerAuto($, on, true, () => rep, false)
  await dire($, 'publier post instagram linkedin')
  expect(m.statuts.at(-1)).toBeUndefined()
  rep = compris('builder', 'moyenne')
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBeUndefined()
  rep = { isAnswered: true, text: 'bof', usage: { input_tokens: 1, output_tokens: 1 }, model: 'm' }
  await dire($, BUILDER)
  expect(m.statuts.at(-1)).toBeUndefined()
})

test('sans titulaire : @nom gagne sur le même message, Haiku n’est pas appelé', async ($, on) => {
  let appels = 0
  const m = await demarrerAuto($, on, true, () => (appels++, compris('builder')), false)
  await dire($, '@plume écris ça')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  expect(appels).toBe(0)
})

test('retour asymetrique : Plume interrompue reprend la main sur une confiance moyenne', async ($, on) => {
  let reponse = compris('plume')
  const m = await demarrerAuto($, on, true, () => reponse)
  // Plume recoit sa tache : elle reste en place, c'est son metier.
  await dire($, 'ecris la page methode')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
  // On lui prend la main : sa tache part en memo.
  reponse = compris('builder')
  await dire($, 'corrige le bug api')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  // Message suivant : retour vers Plume interdit juste apres la bascule.
  reponse = compris('plume', 'moyenne')
  await dire($, 'et la page ?')
  expect(m.statuts.at(-1)).toBe('◆ Builder · auto')
  // Ensuite, une confiance moyenne suffit : Plume avait une tache en plan.
  await dire($, 'reprends la page')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})

test('confiance moyenne vers un employe sans memo : pas de bascule', async ($, on) => {
  const m = await demarrerAuto($, on, true, () => compris('builder', 'moyenne'))
  await dire($, 'corrige le bug api')
  expect(m.statuts.at(-1)).toBe('◆ Plume · auto')
})
