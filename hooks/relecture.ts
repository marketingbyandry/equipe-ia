import { atom, read, update } from 'claude-code'
import { extraireFait } from '../src/journal'
import { PLAFOND_RELECTURE_MS, aTrier, lireTri, lireVerdict, ligneRelecture, messageVerdict, promptRelecture, promptTri } from '../src/relecture'
import { employe, proc, rafraichir, tronquer } from './actions'
import type { Dollar } from './actions'
import { fichiersTouches } from './carrefours'
import { enregistrerEmploye } from './commande'

// Relecture concurrente : à la fin d'un tour d'un employé qui produit, un tri par Haiku part seul ; lui seul réveille un Relecteur, en arrière-plan.
// Le fil d'Antoine n'attend jamais : le tri et la relecture courent après le retour du hook ($.clock.after).

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const relecture = atom({ plugin: 'equipe-ia', key: 'relecture' } as const, null)
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)

// Place prise pendant le tri, avant qu'un sous-agent ait un identifiant : deux tours qui finissent à moins de 2,5 s ne lancent pas deux Relecteurs.
const ATTENTE = 'tri en cours'

// Relecture automatique en cours : son sous-agent (une seule à la fois par session), le lot de fichiers qu'elle relit et le nom de l'employé relu.
let encours: string | null = null
let dernierLot: string[] = []
let relu = ''

function noter($: Dollar, texte: string): void {
  try {
    $.ui.log(`equipe-ia: relecture ${texte}`, { to: 'debug' })
  } catch {
    // moteur déjà arrêté : rien à faire
  }
}

async function poser($: Dollar, texte: string | null): Promise<void> {
  await update($, relecture, () => texte)
  await rafraichir($)
}

// Nouvelle session, ou rechargement du mod : plus de relecture en route, le prochain tour repart à neuf.
export function oublierRelectures(): void {
  encours = null
  dernierLot = []
  relu = ''
}

// Fin d'un tour, tous les turn.complete : décide s'il y a matière à trier, puis lance le tri hors du tour.
// Le seul garde anti-boucle est ici : un sous-agent a son propre turn.complete, et sans ce filtre le Relecteur lancé plus bas
// ferait relire sa propre relecture, sans fin et en dépensant à chaque tour.
export async function surFinDeTour($: Dollar, e: { agentId?: string; isAborted: boolean; durationMs: number; answer: string }): Promise<void> {
  if (e.agentId !== undefined) return
  const cle = await read($, titulaire)
  if (cle === null) return
  // Début du tour : le sien, pas la fin du précédent (une session reprise ou un rechargement du mod ne fausse rien).
  const debut = (await $.clock.now()) - e.durationMs
  const lot = aTrier({ titulaire: cle, interrompu: e.isAborted, enCours: encours !== null, fichiers: await fichiersTouches($, debut), dernierLot })
  if (lot === null) return
  const rendu = extraireFait(e.answer)
  encours = ATTENTE
  $.clock.after(0, () =>
    void trier($, cle, lot, rendu)
      .catch((err) => noter($, `tri ${String(err)}`))
      // Tri en panne, ou Relecteur non lancé : la place est rendue, le tour suivant pourra trier.
      .finally(() => {
        if (encours === ATTENTE) encours = null
      }),
  )
}

// Tri par Haiku, même chemin que le mode Auto (src/auto.ts) : un petit budget, et toute panne vaut « pas de relecture ».
async function trier($: Dollar, cle: string, fichiers: string[], rendu: string | null): Promise<void> {
  const nom = employe(cle)?.nom ?? cle
  const r = await $.model.complete({ model: 'claude-haiku-5-5', prompt: promptTri({ nom, fichiers, rendu }), maxTokens: 60, timeoutMs: 2500 })
  // Coût réel du tri, à chaque tri : la seule mesure qui vaille.
  noter($, `tri ${cle} ${fichiers.length} fichiers ${r.usage.input_tokens} jetons en entrée ${r.usage.output_tokens} en sortie`)
  const tri = r.isAnswered ? lireTri(r.text) : null
  if (tri === null) return noter($, `tri sans réponse exploitable (${r.isAnswered ? 'JSON illisible' : r.reason})`)
  if (!tri.relire) return noter($, `rien à relire : ${tri.raison}`)
  const [type] = await enregistrerEmploye($, 'relecteur', ['lecture-seule'])
  const description = `Relecture auto · ${nom} #${++proc.numero}`
  const lance = await $.agent.spawn({ prompt: promptRelecture({ nom, fichiers, rendu, raison: tri.raison }), description, subagentType: type! })
  // Repli sur la liste des agents si le moteur ne rend pas l'id, comme demander_a.
  const id = lance.agentId ?? (await $.agent.list()).find((a) => a.description === description)?.id
  if (lance.deny !== undefined || id === undefined) return noter($, `Relecteur non lancé (${lance.deny ?? "pas d'identifiant"})`)
  encours = id
  dernierLot = fichiers
  relu = nom
  // Le Relecteur automatique est un appelé du mod : la garde de liberté le tient en lecture seule (il ne corrige pas, il dit).
  proc.agents.set(id, 'relecteur')
  proc.planchers.set(id, 'lecture-seule')
  $.clock.after(PLAFOND_RELECTURE_MS, () => void arreter($, id).catch((err) => noter($, `plafond ${String(err)}`)))
  await poser($, ligneRelecture({ nom, etat: 'en cours', detail: tri.raison }))
  noter($, `Relecteur lancé sur ${fichiers.length} fichiers (${tri.raison})`)
}

// Plafond atteint : le Relecteur est arrêté, la session peut en relancer un.
async function arreter($: Dollar, id: string): Promise<void> {
  if (encours !== id) return
  encours = null
  await $.tool.call({ tool: 'TaskStop', task_id: id }).catch(() => undefined)
  await poser($, null)
  noter($, `Relecteur arrêté au plafond de ${PLAFOND_RELECTURE_MS / 60_000} min`)
}

// turn.complete d'un sous-agent : vrai si c'était la relecture automatique. Son verdict reste dans le panneau, sauf s'il bloque : alors il entre dans le fil, une fois.
export async function rendreRelecture($: Dollar, agentId: string, answer: string, interrompu: boolean): Promise<boolean> {
  if (agentId !== encours) return false
  encours = null
  if (interrompu) {
    await poser($, null)
    return true
  }
  const v = lireVerdict(answer)
  await poser($, ligneRelecture({ nom: relu, etat: v.bloquant ? 'bloquant' : 'ok', detail: tronquer(v.resume, 80) }))
  if (!v.bloquant) {
    noter($, `verdict ok, gardé dans le panneau : ${v.resume}`)
    return true
  }
  const text = messageVerdict({ nom: relu, fichiers: dernierLot, texte: answer })
  const r = await $.prompt.submit({ text, wait: false }).catch(() => ({ drop: 'rejet' }))
  if (r.drop !== undefined) await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(() => undefined)
  noter($, `verdict bloquant remis (${r.drop === undefined ? 'message' : 'note'}) : ${v.resume}`)
  return true
}
