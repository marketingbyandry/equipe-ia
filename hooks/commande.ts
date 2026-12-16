import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Liberte } from '../src/fiche'
import { EMPLOYES } from '../src/equipe'
import { empruntsValides } from '../src/filtrage'
import { MAX_APPELS, REFUS_LIMITE, ligneRendu, outilsAppele, promptAppele, promptSysteme, verifierAppel } from '../src/commande'
import { extraireFait, extrairePr } from '../src/journal'
import { plusStricte } from '../src/liberte'
import { construireSection } from '../src/reveil'
import { lireAnnuaire, lireFiche } from '../src/vault'
import type { Annuaire } from '../src/vault'
import { traceRendu } from './carrefours'
import { aujourdhui, attendreRendu, ecrireOuFile, employe, fsDe, proc, rafraichir, tronquer } from './actions'
import type { Dollar } from './actions'

export const OUTIL = 'mcp__equipe-ia__demander_a'
// Le hook d'un outil a 10 s de son propre temps : il n'attend le rendu que 5 s, le reste arrive dans le fil par la notification du sous-agent.
const ATTENTE_MS = 5000
const DELAI_RENDU_MS = 10 * 60 * 1000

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

// Appels en cours : sous-agent -> de quoi finir le suivi (journal, ligne « en cours », délai).
type Suivi = { cle: string; demandeur: string; courte: string; ligne: string; description: string; minuteur: { cancel: () => void }; detache: boolean }
const suivis = new Map<string, Suivi>()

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

// Fin d'un appel : rendu reçu (journal) ou délai dépassé / tour interrompu (`null` : l'agent reste marqué appelé, tout lui est refusé, on tente de l'arrêter).
export async function finirAppel($: Dollar, agentId: string, rendu: string | null): Promise<void> {
  const s = suivis.get(agentId)
  if (s === undefined) return
  suivis.delete(agentId)
  s.minuteur.cancel()
  proc.appeles.delete(s.description)
  try {
    if (rendu === null) {
      proc.expires.add(agentId)
      // Arrêt du sous-agent au mieux (TaskStop accepte l'id d'un agent) ; un échec ne change rien.
      await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(() => undefined)
    } else {
      const livrables = [extrairePr(rendu), extraireFait(rendu)].filter((x): x is string => x !== null)
      await ecrireOuFile($, s.cle, ligneRendu({ date: aujourdhui(), projet: proc.projet, demandeur: s.demandeur, demande: s.courte, livrables }))
      await traceRendu($, { cle: agentId, employe: s.cle, sujet: extraireFait(rendu) ?? s.courte, lien: extrairePr(rendu) })
    }
  } finally {
    await update($, enCours, (l) => l.filter((_, i) => i !== l.indexOf(s.ligne)))
    await rafraichir($)
    const attente = proc.attentes.get(agentId)
    if (attente) attente(rendu)
    else if (!s.detache) proc.arrivees.set(agentId, rendu)
  }
}

// turn.complete d'un sous-agent : fin de l'appel s'il est suivi, sinon (l'id n'est pas encore connu) le rendu attend.
export async function rendreAppel($: Dollar, agentId: string, rendu: string): Promise<void> {
  if (suivis.has(agentId)) await finirAppel($, agentId, rendu)
  else if (proc.appeles.size > 0) proc.arrivees.set(agentId, rendu)
}

// Tour principal interrompu : plus rien n'est attendu, les appels en cours sont arrêtés.
export async function interrompreAppels($: Dollar): Promise<void> {
  for (const id of [...suivis.keys()]) await finirAppel($, id, null)
}

export function enregistrerCommande(on: Parameters<Register>[0]): void {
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
      const suivi: Suivi = { cle, demandeur: nomDemandeur, courte, ligne, description, detache: false, minuteur: $.clock.after(DELAI_RENDU_MS, () => void finirAppel($, agent, null)) }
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
      const sortie = await Promise.race([attendreRendu(agent), patience])
      attenteCourte?.cancel()
      proc.attentes.delete(agent)
      if (sortie === 'pas-encore') {
        suivi.detache = true
        return { result: `${appele.nom} travaille encore : son rendu arrive dans ce fil dès qu'il est prêt (attends-le sans le redemander, puis finalise).` }
      }
      proc.arrivees.delete(agent)
      if (sortie === null) return { result: `${appele.nom} n'a pas rendu à temps, finalise sans ou relance.` }
      return { result: sortie }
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
