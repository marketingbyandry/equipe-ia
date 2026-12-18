import { atom, read, update } from 'claude-code'
import type { Register, TurnCompleteReason } from 'claude-code'
import type { Liberte } from '../src/fiche'
import { EMPLOYES } from '../src/equipe'
import { empruntsValides } from '../src/filtrage'
import { MAX_APPELS, PLAFOND_MS, REFUS_LIMITE, journalAgent, ligneRendu, messageRemise, outilsAppele, promptAppele, promptSysteme, verifierAppel } from '../src/commande'
import type { Fin } from '../src/commande'
import { extraireFait, extrairePr } from '../src/journal'
import { plusStricte } from '../src/liberte'
import { construireSection } from '../src/reveil'
import { lireAnnuaire, lireFiche } from '../src/vault'
import type { Annuaire } from '../src/vault'
import { traceRendu } from './carrefours'
import { aujourdhui, attendreRendu, ecrireOuFile, employe, fsDe, proc, rafraichir, tronquer } from './actions'
import type { Dollar } from './actions'

export const OUTIL = 'mcp__equipe-ia__demander_a'
// Un hook a 10 s de son propre temps, et l'attente d'une promesse nourrie par un autre hook y compte (index.d.ts:7885-7916) ; au-delà il est absent.
// Ici : 5 s d'attente au plus, et 3 s de plus à demander_a pour une fin déjà en route.
const ATTENTE_MS = 5000
const RALLONGE_MS = 3000

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const appelsInternes = atom({ plugin: 'equipe-ia', key: 'appelsInternes' } as const, 0)
const libertePosee = atom({ plugin: 'equipe-ia', key: 'liberte' } as const, null)
const enCours = atom({ plugin: 'equipe-ia', key: 'enCours' } as const, [] as string[], { shape: 'en-cours-1' })

export const SPEC_OUTIL = {
  name: 'demander_a',
  description: "Demande un rendu à un autre employé de l'équipe (ex. le Créateur pour une palette ou un logo) : il travaille dans un sous-agent avec sa fiche et ses règles, et son rendu te revient en texte (résultat de l'outil, ou message du fil s'il tarde). L'employé en place ne change pas (sans titulaire, c'est Antoine qui demande) : finalise ensuite toi-même. Si le rendu n'est pas prêt en quelques secondes, l'outil le dit et le rendu arrive ensuite dans ce fil : attends-le sans le redemander. Pas dans un sous-agent, 3 appels par message au plus.",
  isDeferred: true,
  inputSchema: {
    type: 'object',
    properties: {
      employe: { type: 'string', description: "Clé de l'employé appelé (chef, conseiller, marketeur, relecteur, builder, createur, plume, cm, veilleur, maintenance, enqueteur, analyste, service-client)" },
      demande: { type: 'string', description: 'Le rendu attendu, précis' },
      contexte: { type: 'string', description: 'Ce que l\'employé appelé doit savoir (optionnel)' },
    },
    required: ['employe', 'demande'],
  },
} as const

// Appels en cours : sous-agent -> de quoi finir le suivi (journal, ligne « en cours », plafond, remise).
type Suivi = { cle: string; demandeur: string; courte: string; ligne: string; description: string; minuteur: { cancel: () => void }; detache: boolean }
const suivis = new Map<string, Suivi>()
// Appels remis sans arrêt du mod : un nouveau run de l'appelé (travail en arrière-plan fini, relance) les reprend.
const clos = new Map<string, Suivi>()
// Appels lancés pendant le tour principal en cours : Échap n'arrête qu'eux, les autres s'arrêtent par /tasks.
const duTour = new Set<string>()
// Appelés qui ont rendu par SubagentHandback, là où l'outil reste offert : leur rapport porte le rendu.
const handbacks = new Set<string>()
// Rapport d'un appelé pris avant sa remise (texte, avertissement de la revue d'auto mode) : la fin de l'appel le remet.
// `secours` : rapport d'un appel repris, peut-être celui du run précédent ; son texte ne sert qu'à une fin sans texte (plafond, arrêt).
const rapports = new Map<string, { texte: string; avertissement?: string; handback: boolean; secours?: true }>()
// Remise faite sans rapport pris : son issue (remise faite ou ratée), attendue par le premier rapport qui suit, celui du même run, même en retard après une reprise.
const remises = new Map<string, Promise<boolean>>()
const CONSOMME = { consumed: 'equipe-ia : rendu remis par le mod' } as const

async function patienter<T>($: Dollar, promesse: Promise<T>, ms: number): Promise<T | 'pas-encore'> {
  let minuteur: { cancel: () => void } | undefined
  const limite = new Promise<'pas-encore'>((ok) => {
    minuteur = $.clock.after(ms, () => ok('pas-encore'))
  })
  try {
    return await Promise.race([promesse, limite])
  } finally {
    minuteur?.cancel()
  }
}

const plafond = ($: Dollar, agentId: string) => $.clock.after(PLAFOND_MS, () => void finirAppel($, agentId, { statut: 'stopped', texte: '', cause: 'plafond' }))

// Type d'agent `equipe-ia:<cle>` (`<cle>-<plancher>` quand l'appelant est plus strict) : section de réveil lue maintenant, outils MCP listés maintenant (un serveur connecté depuis le démarrage y entre) ; rend son nom complet.
// `plancher` : liberté de l'appelant, que l'appelé ne dépasse pas (la même règle que la garde de tool.call).
// `annuaire` : lu une fois par l'appelant qui enregistre toute l'équipe ; sinon relu ici (fiches à jour pour demander_a).
export async function enregistrerEmploye($: Dollar, cle: string, planchers: Liberte[] = ['autonome'], annuaireLu?: Annuaire): Promise<string[]> {
  const e = employe(cle)!
  const f = await lireFiche(fsDe($), proc.vault, cle)
  const noms = (await $.tool.list()).map((t) => t.name)
  const tools = outilsAppele(cle, [...f.outils, ...empruntsValides(f.emprunts).valides], noms)
  const annuaire = annuaireLu ?? (await lireAnnuaire(fsDe($), proc.vault))
  const types: string[] = []
  for (const plancher of planchers) {
    const section = construireSection({ ...f, liberte: plusStricte(plusStricte(e.liberte, f.liberte), plancher) }, undefined, annuaire)
    const r = await $.agent.register({ name: plancher === 'autonome' ? cle : `${cle}-${plancher}`, description: `${e.nom} : ${e.mission}`, prompt: promptSysteme(section), tools, omitClaudeMd: true })
    types.push(r.agent)
  }
  return types
}

const PLANCHERS: Liberte[] = ['autonome', 'demande-d-abord', 'lecture-seule']

// Au démarrage, au mieux : demander_a réenregistre de toute façon le type qu'il lance.
export async function enregistrerEquipe($: Dollar): Promise<void> {
  const annuaire = await lireAnnuaire(fsDe($), proc.vault)
  for (const e of EMPLOYES) await enregistrerEmploye($, e.cle, PLANCHERS, annuaire).catch((err) => $.ui.log(`equipe-ia: agent.register ${e.cle} ${String(err)}`, { to: 'debug' }))
}

export const estSuivi = (agentId: string): boolean => suivis.has(agentId)

// Fin d'un appel, une seule fois : la première venue de turn.complete, du plafond, d'une interruption d'Antoine ou du hand-back que demander_a attend.
// Arrêt par le mod (`cause`) : l'agent reste marqué appelé, tout lui est refusé, on tente de l'arrêter. La fin va à demander_a s'il l'attend encore,
// sinon le mod la remet dans le fil : il est son seul livreur.
export async function finirAppel($: Dollar, agentId: string, fin: Fin): Promise<void> {
  const s = suivis.get(agentId)
  if (s === undefined) return
  suivis.delete(agentId)
  s.minuteur.cancel()
  proc.appeles.delete(s.description)
  if (fin.cause === undefined) clos.set(agentId, s)
  // Rapport déjà pris : il porte le rendu d'un hand-back, ou le texte d'une fin sans turn.complete (plafond, arrêt), sous l'avertissement de la revue.
  const rapport = rapports.get(agentId)
  rapports.delete(agentId)
  if (rapport !== undefined) {
    const texte = rapport.handback || fin.texte === '' ? rapport.texte : fin.texte
    fin = { ...fin, texte: rapport.avertissement ? `${rapport.avertissement}\n\n${texte}` : texte }
  }
  // Sans rapport pris (ou avec un secours), celui de ce run peut encore venir (après turn.complete, ou celui d'un arrêt) : il attendra l'issue de cette remise.
  let remis: (ok: boolean) => void = () => undefined
  if (rapport === undefined || rapport.secours) remises.set(agentId, new Promise((ok) => (remis = ok)))
  try {
    if (fin.cause !== undefined) {
      proc.expires.add(agentId)
      // Arrêt du sous-agent au mieux (TaskStop accepte l'id d'un agent) ; un échec ne change rien.
      await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(() => undefined)
    } else if (fin.statut === 'completed') {
      const rendu = fin.texte
      const livrables = [extrairePr(rendu), extraireFait(rendu)].filter((x): x is string => x !== null)
      await ecrireOuFile($, s.cle, ligneRendu({ date: aujourdhui(), projet: proc.projet, demandeur: s.demandeur, demande: s.courte, livrables }))
      await traceRendu($, { cle: agentId, employe: s.cle, sujet: extraireFait(rendu) ?? s.courte, lien: extrairePr(rendu) })
    }
  } finally {
    await update($, enCours, (l) => l.filter((_, i) => i !== l.indexOf(s.ligne)))
    await rafraichir($)
    const attente = proc.attentes.get(agentId)
    if (attente) attente(fin)
    else if (!s.detache) proc.arrivees.set(agentId, fin)
    // Le résultat de l'outil remet la fin d'un appel attaché ; celle d'un appel détaché, le mod la remet dans le fil.
    remis(attente !== undefined || !s.detache || (await remettre($, agentId, s, fin)))
  }
}

// Texte d'une fin : le rendu seul en résultat de l'outil ; sinon l'en-tête (appel, travail partiel), puis le texte de l'employé.
async function texteFin($: Dollar, agentId: string, s: Suivi, fin: Fin, enTete: boolean): Promise<string> {
  if (fin.statut === 'completed' && !enTete) return fin.texte
  let transcript = ''
  if (fin.statut !== 'completed') {
    try {
      transcript = (await $.session.info()).transcriptPath
    } catch {
      // pas de journal de session lisible : le message le dit
    }
  }
  return messageRemise({ nom: employe(s.cle)!.nom, demandeur: s.demandeur, demande: s.courte, fin, journal: journalAgent(transcript, agentId) })
}

// Ligne de preuve pour le kit d'essai : « equipe-ia: remise <agent> <statut>[:<cause>] <canal> ».
const noterRemise = ($: Dollar, agentId: string, fin: Fin, canal: string) => $.ui.log(`equipe-ia: remise ${agentId} ${fin.statut}${fin.cause ? `:${fin.cause}` : ''} ${canal}`, { to: 'debug' })

const note = ($: Dollar, text: string) => $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } })

// Remise dans le fil principal, une fois : un message d'origine plugin, que la garde de prompt.submit ne prend jamais pour Antoine.
// Après une interruption d'Antoine, une note pour son prochain message : le mod ne relance pas le tour qu'il vient d'arrêter. La note sert aussi de repli.
// Rend false si les deux sont refusés : le rapport à venir est alors laissé au moteur, dernier recours.
async function remettre($: Dollar, agentId: string, s: Suivi, fin: Fin): Promise<boolean> {
  const text = await texteFin($, agentId, s, fin, true)
  let canal = 'note'
  if (fin.cause !== 'interruption') {
    const r = await $.prompt.submit({ text, wait: false }).catch(() => ({ drop: 'rejet' }))
    canal = r.drop === undefined ? 'message' : 'repli'
  }
  if (canal !== 'message' && (await note($, text).catch(() => ({ deny: 'rejet' }))).deny !== undefined) canal = 'ratee'
  noterRemise($, agentId, fin, canal)
  return canal !== 'ratee'
}

// turn.complete d'un sous-agent : son texte final finit l'appel s'il est suivi (un rapport déjà pris y ajoute son avertissement) ; sinon (l'id n'est pas encore connu) la fin attend.
export async function rendreAppel($: Dollar, agentId: string, answer: string, reason: TurnCompleteReason): Promise<void> {
  const fin: Fin = { statut: reason === 'answer' ? 'completed' : reason === 'aborted' ? 'stopped' : 'failed', texte: answer }
  if (suivis.has(agentId)) await finirAppel($, agentId, fin)
  else if (proc.appeles.size > 0) proc.arrivees.set(agentId, fin)
}

// Fin du tour principal : Échap (`interrompu`) arrête les appels lancés pendant ce tour ; ceux d'un tour précédent courent encore (/tasks les arrête).
export async function finirTour($: Dollar, interrompu: boolean): Promise<void> {
  const ids = [...duTour]
  duTour.clear()
  if (interrompu) for (const id of ids) await finirAppel($, id, { statut: 'stopped', texte: '', cause: 'interruption' })
}

// Nouveau run d'un appelé (index.d.ts:22014, « the message that woke the loop ») : un appel déjà remis reprend, détaché, sous un nouveau plafond ;
// sa fin (le rendu final d'un travail en arrière-plan) sera remise à son tour. La remise précédente attend encore son rapport, s'il est en retard.
async function reprendre($: Dollar, agentId: string): Promise<void> {
  const s = clos.get(agentId)
  if (s === undefined) return
  clos.delete(agentId)
  suivis.set(agentId, { ...s, detache: true, minuteur: plafond($, agentId) })
  proc.appeles.set(s.description, { cle: s.cle, plancher: proc.planchers.get(agentId) ?? 'autonome' })
  await update($, enCours, (l) => [...l, s.ligne])
  await rafraichir($)
}

// Lignes « en cours » des appels encore suivis : la fin du tour principal retire seulement les autres (restes d'un rechargement du mod).
export const lignesEnCours = (): string[] => [...suivis.values()].map((s) => s.ligne)

export function enregistrerCommande(on: Parameters<Register>[0]): void {
  // Pas de SubagentHandback pour un appelé : sa réponse finale devient son rapport (index.d.ts:6364-6365), que le mod remet seul.
  on('tool.offer', { tool: 'SubagentHandback' }, ($, e, next) => (e.subagentType?.startsWith('equipe-ia:') ? { isOffered: false } : next(e)))

  // Là où le moteur ne demande pas (l'outil reste offert, index.d.ts:6365), un appelé peut encore rendre par SubagentHandback : son rapport porte alors le rendu.
  on('tool.call', { tool: /^SubagentHandback$/ }, async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined && proc.agents.has(e.agentId) && r.deny === undefined && r.isError !== true) handbacks.add(e.agentId)
    return r
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined && proc.agents.has(e.agentId)) await reprendre($, e.agentId)
    return next(e)
  })

  // Rapport d'un appelé : le mod est son seul livreur, et consomme ce qu'il remet. Le moteur livre tout rapport non consommé (index.d.ts:6146-6150),
  // mais il a sauté celui du Créateur dans l'essai réel du 16/12 (~/.claude/essais/pr19/2026-12-16_170929/debug.log:1672, « already-notified ») : lui laisser un rapport peut le perdre.
  on('agent.report', async ($, e, next) => {
    if (!proc.agents.has(e.agentId)) return next(e)
    const r = await next(e)
    const handback = handbacks.delete(e.agentId)
    // Rapport venu après la remise de son run : consommé une fois si elle est faite ou encore en envoi à l'échéance (le message n'entre qu'après les outils en cours,
    // index.d.ts:14168-14179 ; le mod reste seul livreur) ; si elle a raté avant (message et note refusés), laissé au moteur, dernier recours.
    const remise = remises.get(e.agentId)
    if (remise !== undefined) {
      remises.delete(e.agentId)
      // Appel repris entre-temps : si le run remis n'a levé aucun rapport (run tenu, non vérifié), celui-ci est du nouveau run ; une fin sans texte le reprend.
      // Posé avant l'attente : le rapport du nouveau run, s'il arrive pendant elle, le remplace.
      const secours = { texte: r.text ?? e.text, handback: false, secours: true } as const
      if (suivis.has(e.agentId)) rapports.set(e.agentId, secours)
      if (!(await patienter($, remise, ATTENTE_MS))) {
        if (rapports.get(e.agentId) === secours) rapports.delete(e.agentId)
        return r
      }
      // La remise est partie avant la revue : son avertissement suit, dans une note.
      if (r.warning) await note($, `Avertissement de la revue sur le rendu de ${employe(proc.agents.get(e.agentId)!)?.nom ?? e.agentId} : ${r.warning}`).catch(() => undefined)
      return CONSOMME
    }
    const s = suivis.get(e.agentId)
    if (s !== undefined) {
      // Pris avant la remise, que la fin de l'appel fera (turn.complete, plafond, arrêt) : le moteur refuse prompt.submit depuis ce hook (non vérifié
      // dans index.d.ts ni dans un journal ; message du moteur 2.1.350 : « submit from a later event (turn.complete) »).
      rapports.set(e.agentId, { texte: r.text ?? e.text, avertissement: r.warning, handback })
      // Hand-back que demander_a attend encore : le résultat de l'outil le porte tout de suite. Pas attendu ici : la file du journal, nourrie par d'autres hooks, compterait dans les 10 s.
      if (handback && !s.detache) void finirAppel($, e.agentId, { statut: e.status, texte: '' }).catch((err) => $.ui.log(`equipe-ia: agent.report ${String(err)}`, { to: 'debug' }))
      return CONSOMME
    }
    // Ni remise ni appel suivi : laissé au moteur, dernier recours.
    return r
  })

  on('tool.run', { tool: OUTIL }, async ($, e) => {
    try {
      const demandeur = await read($, titulaire)
      const refus = verifierAppel({ appelant: demandeur, employe: e.employe, demande: e.demande, enSousAgent: e.agentId !== undefined })
      if (refus !== null) return { deny: refus }
      const cle = String(e.employe)
      const demande = String(e.demande).trim()
      const contexte = typeof e.contexte === 'string' ? e.contexte.trim() : ''
      // Contrôle et consommation dans le même callback : des appels parallèles ne dépassent pas la limite.
      let depasse = false
      await update($, appelsInternes, (n) => {
        depasse = n >= MAX_APPELS
        return depasse ? n : n + 1
      })
      if (depasse) return { deny: REFUS_LIMITE }
      const nomDemandeur = employe(demandeur)?.nom ?? 'Antoine'
      const appele = employe(cle)!
      const courte = tronquer(demande.replace(/\s+/g, ' '), 60)
      $.ui.toast(`↪ ${nomDemandeur} demande à ${appele.nom} : ${courte}`)
      const ligne = `${appele.nom} → pour ${nomDemandeur}`
      // La description sert de clé : unique par appel, le moteur ne donne l'id du sous-agent qu'après le départ ; la garde de liberté le retrouve par la liste des agents.
      const description = `${appele.nom} · ${courte} #${++proc.numero}`
      await update($, enCours, (l) => [...l, ligne])
      await rafraichir($)
      // Le sous-agent ne peut pas être plus libre que l'appelant : sinon une délégation lèverait sa restriction.
      const plancher = ((await read($, libertePosee)) ?? employe(demandeur)?.liberte ?? 'autonome') as Liberte
      let id: string | undefined
      try {
        const [type] = await enregistrerEmploye($, cle, [plancher])
        proc.appeles.set(description, { cle, plancher })
        const lance = await $.agent.spawn({ prompt: promptAppele({ demandeur: nomDemandeur, demande, contexte }), description, subagentType: type })
        // Repli sur la liste des agents si le moteur ne rend pas l'id (le moteur d'essai ne le rend pas).
        id = lance.agentId ?? (await $.agent.list()).find((a) => a.description === description)?.id
        if (lance.deny !== undefined || id === undefined) return { deny: `demander_a : ${appele.nom} n'a pas pu démarrer (${lance.deny ?? "pas d'identifiant"}).` }
      } finally {
        if (id === undefined) {
          proc.appeles.delete(description)
          await update($, enCours, (l) => l.filter((_, i) => i !== l.indexOf(ligne)))
          await rafraichir($)
        }
      }
      const agent: string = id
      proc.agents.set(agent, cle)
      proc.planchers.set(agent, plancher)
      const suivi: Suivi = { cle, demandeur: nomDemandeur, courte, ligne, description, detache: false, minuteur: plafond($, agent) }
      suivis.set(agent, suivi)
      duTour.add(agent)
      const deja = proc.arrivees.get(agent)
      if (deja !== undefined) {
        proc.arrivees.delete(agent)
        await finirAppel($, agent, deja)
      }
      const rendu = attendreRendu(agent)
      let sortie = await patienter($, rendu, ATTENTE_MS)
      // Passé 5 s, l'appel se détache : le mod remettra sa fin dans le fil. Une fin déjà en route (suivi retiré) a 3 s de plus pour être rendue ici.
      if (sortie === 'pas-encore' && !suivis.has(agent)) sortie = await patienter($, rendu, RALLONGE_MS)
      if (sortie === 'pas-encore') {
        suivi.detache = true
        proc.attentes.delete(agent)
        return { result: `${appele.nom} travaille encore : son rendu arrive dans ce fil dès qu'il est prêt (attends-le sans le redemander, puis finalise).` }
      }
      proc.attentes.delete(agent)
      proc.arrivees.delete(agent)
      if (sortie === null) return { result: `${appele.nom} n'a pas rendu à temps, finalise sans ou relance.` }
      noterRemise($, agent, sortie, 'outil')
      return { result: await texteFin($, agent, suivi, sortie, false) }
    } catch (err) {
      try {
        $.ui.log(`equipe-ia: demander_a ${String(err)}`, { to: 'debug' })
      } catch {
        // moteur déjà arrêté : rien à faire
      }
      return { deny: `demander_a a échoué : ${String(err)}` }
    }
  })
}
