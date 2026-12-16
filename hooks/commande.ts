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
// Le hook d'un outil a 10 s de son propre temps : il n'attend le rendu que 5 s, le mod le remet ensuite dans le fil (remettre).
const ATTENTE_MS = 5000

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
// Appelés qui ont rendu par SubagentHandback, là où l'outil reste offert : leur rapport porte le rendu, que le moteur livre lui-même.
const handbacks = new Set<string>()
// Rapport d'un appelé en cours (texte, avertissement de la revue d'auto mode) : turn.complete le reprend.
const rapports = new Map<string, { texte: string; avertissement?: string }>()
// Appelés dont la remise a échoué : leur rapport n'est pas consommé, le moteur le livre lui-même.
const remisesRatees = new Set<string>()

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

// Fin d'un appel, une seule fois : la première venue de agent.report, turn.complete, du plafond ou d'une interruption d'Antoine.
// Arrêt par le mod (`cause`) : l'agent reste marqué appelé, tout lui est refusé, on tente de l'arrêter. La fin va à demander_a s'il l'attend encore,
// sinon dans le fil, remise par le mod ou, pour un hand-back (`parMoteur`), livrée par le moteur lui-même.
export async function finirAppel($: Dollar, agentId: string, fin: Fin, parMoteur = false): Promise<void> {
  const s = suivis.get(agentId)
  if (s === undefined) return
  suivis.delete(agentId)
  s.minuteur.cancel()
  proc.appeles.delete(s.description)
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
    else if (parMoteur) noterRemise($, agentId, fin, 'moteur')
    else await remettre($, agentId, s, fin)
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

// Remise dans le fil principal, une fois : un message d'origine plugin, que la garde de prompt.submit ne prend jamais pour Antoine.
// Après une interruption d'Antoine, une note pour son prochain message : le mod ne relance pas le tour qu'il vient d'arrêter. La note sert aussi de repli.
async function remettre($: Dollar, agentId: string, s: Suivi, fin: Fin): Promise<void> {
  const text = await texteFin($, agentId, s, fin, true)
  let canal = 'note'
  if (fin.cause !== 'interruption') {
    const r = await $.prompt.submit({ text, wait: false }).catch(() => ({ drop: 'rejet' }))
    canal = r.drop === undefined ? 'message' : 'repli'
  }
  if (canal !== 'message') {
    const r = await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(() => ({ deny: 'rejet' }))
    if (r.deny !== undefined) {
      canal = 'ratee'
      remisesRatees.add(agentId)
    }
  }
  noterRemise($, agentId, fin, canal)
}

// turn.complete d'un sous-agent : son texte final (vide : celui de son rapport), sous l'avertissement de la revue, finit l'appel s'il est suivi ; sinon (l'id n'est pas encore connu) la fin attend.
export async function rendreAppel($: Dollar, agentId: string, answer: string, reason: TurnCompleteReason): Promise<void> {
  const rapport = rapports.get(agentId)
  rapports.delete(agentId)
  const texte = answer || (rapport?.texte ?? '')
  const fin: Fin = { statut: reason === 'answer' ? 'completed' : reason === 'aborted' ? 'stopped' : 'failed', texte: rapport?.avertissement ? `${rapport.avertissement}\n\n${texte}` : texte }
  if (suivis.has(agentId)) await finirAppel($, agentId, fin)
  else if (proc.appeles.size > 0) proc.arrivees.set(agentId, fin)
}

// Tour principal interrompu par Antoine : les appels en cours sont arrêtés.
export async function interrompreAppels($: Dollar): Promise<void> {
  for (const id of [...suivis.keys()]) await finirAppel($, id, { statut: 'stopped', texte: '', cause: 'interruption' })
}

// Lignes « en cours » des appels encore suivis : la fin du tour principal retire seulement les autres (restes d'un rechargement du mod).
export const lignesEnCours = (): string[] => [...suivis.values()].map((s) => s.ligne)

export function enregistrerCommande(on: Parameters<Register>[0]): void {
  // Pas de SubagentHandback pour un appelé : sa réponse finale devient son rapport, que le mod remet seul (le moteur ne livre pas celui d'un agent de $.agent.spawn).
  on('tool.offer', { tool: 'SubagentHandback' }, ($, e, next) => (e.subagentType?.startsWith('equipe-ia:') ? { isOffered: false } : next(e)))

  // Là où le moteur ne demande pas (l'outil reste offert), un appelé peut encore rendre par SubagentHandback : le moteur livre ce rapport lui-même.
  on('tool.call', { tool: /^SubagentHandback$/ }, async ($, e, next) => {
    const r = await next(e)
    if (e.agentId !== undefined && proc.agents.has(e.agentId) && r.deny === undefined && r.isError !== true) handbacks.add(e.agentId)
    return r
  })

  // Rapport d'un appelé : consommé seulement une fois la remise du mod faite (résultat de l'outil, message ou note), pour qu'il n'arrive pas deux fois.
  // Laissé au moteur sinon : remise ratée ou à venir, hand-back d'un appel détaché, agent inconnu (mod rechargé pendant l'appel).
  on('agent.report', async ($, e, next) => {
    if (!proc.agents.has(e.agentId)) return next(e)
    const r = await next(e)
    const handback = handbacks.delete(e.agentId)
    const s = suivis.get(e.agentId)
    if (s !== undefined) {
      const rapport = { texte: r.text ?? e.text, avertissement: r.warning }
      // Sans hand-back, la fin vient avec turn.complete : le moteur refuse prompt.submit depuis agent.report, et un rapport « completed » n'y porte que sa note si l'agent devait un hand-back.
      if (!handback) {
        rapports.set(e.agentId, rapport)
        return r
      }
      // Hand-back : son message est le rendu. Détaché, le moteur le livre ; sinon le résultat de l'outil le porte.
      await finirAppel($, e.agentId, { statut: e.status, texte: rapport.avertissement ? `${rapport.avertissement}\n\n${rapport.texte}` : rapport.texte }, s.detache)
      if (s.detache) return r
    }
    return remisesRatees.delete(e.agentId) ? r : { consumed: 'equipe-ia : rendu remis par demander_a' }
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
      const suivi: Suivi = { cle, demandeur: nomDemandeur, courte, ligne, description, detache: false, minuteur: $.clock.after(PLAFOND_MS, () => void finirAppel($, agent, { statut: 'stopped', texte: '', cause: 'plafond' })) }
      suivis.set(agent, suivi)
      const deja = proc.arrivees.get(agent)
      if (deja !== undefined) {
        proc.arrivees.delete(agent)
        await finirAppel($, agent, deja)
      }
      let attenteCourte: { cancel: () => void } | undefined
      const patience = new Promise<'pas-encore'>((ok) => {
        attenteCourte = $.clock.after(ATTENTE_MS, () => ok('pas-encore'))
      })
      const rendu = attendreRendu(agent)
      let sortie = await Promise.race([rendu, patience])
      attenteCourte?.cancel()
      // Passé 5 s, l'appel qui court se détache : le mod remettra sa fin dans le fil. Une fin déjà en route (suivi retiré) est attendue et rendue ici.
      if (sortie === 'pas-encore' && suivis.has(agent)) {
        suivi.detache = true
        proc.attentes.delete(agent)
        return { result: `${appele.nom} travaille encore : son rendu arrive dans ce fil dès qu'il est prêt (attends-le sans le redemander, puis finalise).` }
      }
      if (sortie === 'pas-encore') sortie = await rendu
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
