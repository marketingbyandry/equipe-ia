import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import { DOSSIER_RENDUS, FENETRE_TOASTS_MS, MAX_APPELS, REFUS_LIMITE, ajouterRendu, ligneRendu, nomRendu, noteRendu, toastRendus, promptAppele, verifierAppel } from '../src/commande'
import { extraireFait, extrairePr } from '../src/journal'
import { plusStricte } from '../src/liberte'
import { construireSection } from '../src/reveil'
import { lireFiche } from '../src/vault'
import { aujourdhui, attendreRendu, ecrireOuFile, employe, fsDe, proc, majStatut, rafraichir, tronquer } from './actions'
import type { Dollar } from './actions'
import type { Rendu } from '../types'

export const OUTIL = 'mcp__equipe-ia__demander_a'
// Le hook d'un outil a 10 s de son propre temps : il n'attend le rendu que 5 s, le reste arrive dans le fil par la notification du sous-agent.
const ATTENTE_MS = 5000
const DELAI_RENDU_MS = 10 * 60 * 1000

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const rendus = atom({ plugin: 'equipe-ia', key: 'rendus' } as const, [] as Rendu[], { shape: 'rendus-1' })
const appelsInternes = atom({ plugin: 'equipe-ia', key: 'appelsInternes' } as const, 0)
const enCours = atom({ plugin: 'equipe-ia', key: 'enCours' } as const, [] as string[], { shape: 'en-cours-1' })

export const SPEC_OUTIL = {
  name: 'demander_a',
  description: "Demande un rendu à un autre employé de l'équipe (ex. le Créateur pour une palette ou un logo) : il travaille dans un sous-agent avec sa fiche et ses règles, et son rendu te revient en texte (résultat de l'outil, ou message du fil s'il tarde). Tu restes l'employé en place : finalise ensuite toi-même. Avant l'appel, écris dans la conversation « ↪ Je demande au <Appelé> : … » ; en utilisant son rendu, écris « Rendu du <Appelé> intégré : … ». Si le rendu n'est pas prêt en quelques secondes, l'outil le dit et le rendu arrive ensuite dans ce fil : attends-le sans le redemander. Pas dans un sous-agent, 3 appels par message au plus.",
  isDeferred: false,
  inputSchema: {
    type: 'object',
    properties: {
      employe: { type: 'string', description: "Clé de l'employé appelé (chef, conseiller, marketeur, relecteur, builder, createur, plume, cm, veilleur, maintenance)" },
      demande: { type: 'string', description: 'Le rendu attendu, précis' },
      contexte: { type: 'string', description: 'Ce que l\'employé appelé doit savoir (optionnel)' },
    },
    required: ['employe', 'demande'],
  },
} as const

// Appels en cours : sous-agent -> de quoi finir le suivi (journal, ligne « en cours », délai).
type Suivi = { cle: string; appele: string; demandeur: string; courte: string; ligne: string; description: string; minuteur: { cancel: () => void }; detache: boolean }
const suivis = new Map<string, Suivi>()

export const estSuivi = (agentId: string): boolean => suivis.has(agentId)

// Archive d'un rendu livré dans une note du vault, sans jamais écraser (suffixe si le nom est pris) ; rend le nom de la note, ou null (vault introuvable, écriture refusée).
async function archiver($: Dollar, s: Suivi, quand: Date, texte: string, heure: string): Promise<string | null> {
  const fs = fsDe($)
  // fs.write crée les dossiers : sans le dossier des fiches (vault vide ou absent), on écrirait n'importe où.
  if ((await fs.list(`${proc.vault}/Agents HQ/Équipe`.normalize('NFC'))).length === 0) return null
  const date = new Intl.DateTimeFormat('sv-SE').format(quand)
  for (let n = 1; n <= 20; n++) {
    const nom = nomRendu({ date, heure, appele: s.appele, demandeur: s.demandeur }, n)
    const chemin = `${proc.vault}/${DOSSIER_RENDUS}/${nom}.md`.normalize('NFC')
    // Version 0 : n'écrit que si la note n'existe pas ; un refus (nom pris ou erreur) passe au suffixe suivant.
    if (await fs.writeIf(chemin, noteRendu({ date, appele: s.appele, demandeur: s.demandeur, demande: s.courte, issue: 'livré', texte }), 0)) return nom
  }
  return null
}

// Toasts des rendus tardifs : regroupés si plusieurs arrivent dans la même fenêtre.
function toasterTardif($: Dollar, s: Suivi): void {
  proc.toastsTardifs.push({ appele: s.appele, demandeur: s.demandeur })
  proc.minuteurToast ??= $.clock.after(FENETRE_TOASTS_MS, () => {
    const l = proc.toastsTardifs.splice(0)
    proc.minuteurToast = undefined
    $.ui.toast(toastRendus(l))
  })
}

// Fin d'un appel : rendu reçu (journal) ou délai dépassé / tour interrompu (`null` : l'agent reste marqué appelé, tout lui est refusé, on tente de l'arrêter).
export async function finirAppel($: Dollar, agentId: string, rendu: string | null, interrompu = false): Promise<void> {
  const s = suivis.get(agentId)
  if (s === undefined) return
  suivis.delete(agentId)
  s.minuteur.cancel()
  proc.appeles.delete(s.description)
  let trace: Rendu | undefined
  try {
    const quand = new Date(await $.clock.now())
    const heure = quand.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    const issue: Rendu['issue'] = rendu !== null ? 'livré' : interrompu ? 'interrompu' : 'pas rendu à temps'
    const note = rendu === null ? null : await archiver($, s, quand, rendu, heure)
    trace = { appele: s.appele, demandeur: s.demandeur, courte: s.courte, heure, issue, texte: rendu, note }
    if (rendu === null) {
      proc.expires.add(agentId)
      // Arrêt du sous-agent au mieux (TaskStop accepte l'id d'un agent) ; un échec ne change rien.
      await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(() => undefined)
    } else {
      const livrables = [extrairePr(rendu), extraireFait(rendu)].filter((x): x is string => x !== null)
      await ecrireOuFile($, s.cle, ligneRendu({ date: aujourdhui(), projet: proc.projet, demandeur: s.demandeur, demande: s.courte, livrables, note }))
    }
  } finally {
    await update($, enCours, (l) => l.filter((_, i) => i !== l.indexOf(s.ligne)))
    // La trace et le toast ne doivent jamais empêcher de réveiller l'outil qui attend.
    try {
      if (trace !== undefined) await update($, rendus, (l) => ajouterRendu(l, trace!))
      // Le rendu tardif arrive dans le fil, que personne ne voit : toast, et annonce au prochain message.
      if (rendu !== null && s.detache) {
        toasterTardif($, s)
        proc.aAnnoncer.push(s.appele)
      }
      await majStatut($)
    } catch (err) {
      $.ui.log(`equipe-ia: trace du rendu ${String(err)}`, { to: 'debug' })
    }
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
  for (const id of [...suivis.keys()]) await finirAppel($, id, null, true)
}

// Fin de session (ou /clear) : plus d'appel suivi, plus de toast ni d'annonce en attente, pour que rien ne tombe dans la conversation suivante.
export async function terminerSession($: Dollar): Promise<void> {
  await interrompreAppels($)
  proc.minuteurToast?.cancel()
  proc.minuteurToast = undefined
  proc.toastsTardifs.length = 0
  proc.aAnnoncer.length = 0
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
      const nomDemandeur = employe(demandeur)?.nom ?? String(demandeur)
      const appele = employe(cle)!
      const courte = tronquer(demande.replace(/\s+/g, ' '), 60)
      $.ui.toast(`↪ ${nomDemandeur} demande à ${appele.nom} : ${courte}`)
      const ligne = `${appele.nom} → pour ${nomDemandeur}`
      // La description sert de clé : unique par appel, le moteur ne donne l'id du sous-agent qu'après le départ ; la garde de liberté le retrouve par la liste des agents.
      const description = `${appele.nom} · ${courte} #${++proc.numero}`
      await update($, enCours, (l) => [...l, ligne])
      await majStatut($)
      await rafraichir($)
      let id: string | undefined
      try {
        const f = await lireFiche(fsDe($), proc.vault, cle)
        const section = construireSection({ ...f, liberte: plusStricte(appele.liberte, f.liberte) })
        proc.appeles.set(description, cle)
        const lance = await $.agent.spawn({ prompt: promptAppele({ section, demandeur: nomDemandeur, demande, contexte }), description, subagentType: 'general-purpose' })
        // Repli sur la liste des agents si le moteur ne rend pas l'id (le moteur d'essai ne le rend pas).
        id = lance.agentId ?? (await $.agent.list()).find((a) => a.description === description)?.id
        if (lance.deny !== undefined || id === undefined) return { deny: `demander_a : ${appele.nom} n'a pas pu démarrer (${lance.deny ?? "pas d'identifiant"}).` }
      } finally {
        if (id === undefined) {
          proc.appeles.delete(description)
          await update($, enCours, (l) => l.filter((_, i) => i !== l.indexOf(ligne)))
          await majStatut($)
          await rafraichir($)
        }
      }
      const agent: string = id
      proc.agents.set(agent, cle)
      const suivi: Suivi = { cle, appele: appele.nom, demandeur: nomDemandeur, courte, ligne, description, detache: false, minuteur: $.clock.after(DELAI_RENDU_MS, () => void finirAppel($, agent, null)) }
      suivis.set(agent, suivi)
      const deja = proc.arrivees.get(agent)
      if (deja !== undefined) {
        proc.arrivees.delete(agent)
        await finirAppel($, agent, deja)
      }
      let attenteCourte: { cancel: () => void } | undefined
      const patience = new Promise<'pas-encore'>((ok) => {
        attenteCourte = $.clock.after(ATTENTE_MS, () => {
          suivi.detache = true
          ok('pas-encore')
        })
      })
      const sortie = await Promise.race([attendreRendu(agent), patience])
      attenteCourte?.cancel()
      proc.attentes.delete(agent)
      if (sortie === 'pas-encore') {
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
