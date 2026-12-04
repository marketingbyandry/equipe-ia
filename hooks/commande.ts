import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import { MAX_APPELS, REFUS_LIMITE, ligneRendu, promptAppele, verifierAppel } from '../src/commande'
import { extraireFait, extrairePr } from '../src/journal'
import { plusStricte } from '../src/liberte'
import { construireSection } from '../src/reveil'
import { lireFiche } from '../src/vault'
import { aujourdhui, attendreRendu, ecrireOuFile, livrerRendu, employe, fsDe, proc, rafraichir, tronquer } from './actions'

export const OUTIL = 'mcp__equipe-ia__demander_a'
const DELAI_RENDU_MS = 10 * 60 * 1000

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const appelsInternes = atom({ plugin: 'equipe-ia', key: 'appelsInternes' } as const, 0)
const enCours = atom({ plugin: 'equipe-ia', key: 'enCours' } as const, [] as string[], { shape: 'en-cours-1' })

export const SPEC_OUTIL = {
  name: 'demander_a',
  description: "Demande un rendu à un autre employé de l'équipe (ex. le Créateur pour une palette ou un logo) : il travaille dans un sous-agent avec sa fiche et ses règles, et son rendu te revient en texte. Tu restes l'employé en place : finalise ensuite toi-même. Pas dans un sous-agent, 3 appels par message au plus.",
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

export function enregistrerCommande(on: Parameters<Register>[0]): void {
  on('tool.call', { tool: OUTIL }, async ($, e) => {
    let description = ''
    let agentId: string | undefined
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
      await update($, enCours, (l) => [...l, ligne])
      await rafraichir($)
      try {
        const f = await lireFiche(fsDe($), proc.vault, cle)
        const section = construireSection({ ...f, liberte: plusStricte(appele.liberte, f.liberte) })
        // La description sert de clé : le moteur ne donne l'id du sous-agent qu'à la fin, et la garde de liberté le retrouve par la liste des agents.
        description = `${appele.nom} · ${courte} #${++proc.numero}`
        proc.appeles.set(description, cle)
        const lance = await $.agent.spawn({ prompt: promptAppele({ section, demandeur: nomDemandeur, demande, contexte }), description, subagentType: 'general-purpose' })
        // Repli sur la liste des agents si le moteur ne rend pas l'id (le moteur d'essai ne le rend pas).
        agentId = lance.agentId ?? (await $.agent.list()).find((a) => a.description === description)?.id
        if (lance.deny !== undefined || agentId === undefined) return { deny: `demander_a : ${appele.nom} n'a pas pu démarrer (${lance.deny ?? "pas d'identifiant"}).` }
        const id = agentId
        proc.agents.set(id, cle)
        const minuteur = $.clock.after(DELAI_RENDU_MS, () => livrerRendu(id, null))
        const rendu = await attendreRendu(agentId)
        minuteur.cancel()
        if (rendu === null) {
          // Arrêt du sous-agent au mieux (TaskStop accepte l'id d'un agent) ; un échec ne change rien au résultat.
          proc.expires.add(id)
          await $.tool.call({ tool: 'TaskStop', task_id: agentId }).catch(() => undefined)
          return { result: `${appele.nom} n'a pas rendu à temps, finalise sans ou relance.` }
        }
        const livrables = [extrairePr(rendu), extraireFait(rendu)].filter((x): x is string => x !== null)
        await ecrireOuFile($, cle, ligneRendu({ date: aujourdhui(), projet: proc.projet, demandeur: nomDemandeur, demande: courte, livrables }))
        return { result: rendu }
      } finally {
        proc.appeles.delete(description)
        if (agentId !== undefined) {
          proc.attentes.delete(agentId)
          proc.arrivees.delete(agentId)
        }
        await update($, enCours, (l) => l.filter((x, i) => i !== l.indexOf(ligne)))
        await rafraichir($)
      }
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
