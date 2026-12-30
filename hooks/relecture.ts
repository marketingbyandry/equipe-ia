import { atom, read, update } from 'claude-code'
import type { TurnUsage } from 'claude-code'
import { extraireFait } from '../src/journal'
import { PLAFOND_RELECTURES, PLAFOND_RELECTURE_MS, aTrier, jetons, lireTri, lireVerdict, ligneRelecture, messageVerdict, promptRelecture, promptTri } from '../src/relecture'
import { employe, proc, rafraichir, tronquer } from './actions'
import type { Dollar } from './actions'
import { carrefoursActifs, fichiersTouches } from './carrefours'
import { enregistrerEmploye } from './commande'

// Relecture concurrente : à la fin d'un tour d'un employé qui produit, un tri par Haiku part seul ; lui seul réveille un Relecteur, en arrière-plan.
// Le fil d'Antoine n'attend jamais : le tri et la relecture courent après le retour du hook ($.clock.after).

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const relecture = atom({ plugin: 'equipe-ia', key: 'relecture' } as const, null)
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
// Tenu par le moteur, pas par le mod : la mémoire du mod repart à vide à chaque rechargement (fichier du mod modifié, changement de branche),
// alors qu'un Relecteur lancé avant, lui, court encore ; et son plafond de relectures doit survivre au rechargement, sinon il ne borne rien.
const relecteurAuto = atom({ plugin: 'equipe-ia', key: 'relecteurAuto' } as const, { id: null as string | null, compte: 0 }, { shape: 'relecteur-auto-1' })

// Place prise pendant le tri, avant qu'un sous-agent ait un identifiant : deux tours qui finissent à moins de 2,5 s ne lancent pas deux Relecteurs.
const ATTENTE = 'tri en cours'

// Relecture automatique en cours : son sous-agent (une seule à la fois par session), le lot de fichiers du dernier tour trié et le nom de l'employé relu.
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

// Nouvelle session, ou rechargement du mod : la mémoire du mod repart à vide. Un Relecteur lancé avant courrait alors sans plafond, son verdict serait perdu,
// le panneau le dirait « en cours » pour rien, et la place rendue en paierait un second. On l'arrête donc avant de l'oublier, et on ne rend la place que s'il est bien arrêté.
export async function oublierRelectures($: Dollar): Promise<void> {
  // L'atome d'abord, la mémoire du mod ensuite : une lecture qui lève (elle remonte à l'appelant, qui la journalise) rendrait sinon la place sans avoir arrêté personne.
  const { id } = await read($, relecteurAuto)
  encours = null
  dernierLot = []
  relu = ''
  if (id === null) return
  encours = id
  const r = await $.tool.call({ tool: 'TaskStop', task_id: id }).catch(() => ({ deny: 'TaskStop en panne' }))
  if (r.deny !== undefined || r.isError === true) return noter($, `Relecteur orphelin non arrêté (${r.deny ?? 'échec'}), la place reste prise`)
  encours = null
  await update($, relecteurAuto, (v) => ({ ...v, id: null }))
  await poser($, null)
  noter($, 'Relecteur en vol arrêté et oublié')
}

// Fin d'une conversation par `/clear` : le processus continue sous une nouvelle session, sans session.start derrière, et l'état tenu par le moteur, lui, reste.
// Le plafond repart à zéro (il borne une conversation : sans cela, une session qui l'a atteint resterait muette jusqu'à la fin du processus),
// et le Relecteur en vol est arrêté comme au rechargement du mod : son verdict tomberait dans la conversation suivante, sur des fichiers dont on ne discute plus.
export async function oublierConversation($: Dollar): Promise<void> {
  // Le compte d'abord : même si l'arrêt échoue (place laissée prise), la conversation suivante repart avec son plafond à zéro.
  await update($, relecteurAuto, (v) => ({ ...v, compte: 0 }))
  await oublierRelectures($)
}

// Fin d'un tour, tous les turn.complete : décide s'il y a matière à trier, puis lance le tri hors du tour.
// Le garde `agentId` est ici : un sous-agent a son propre turn.complete, et sans ce filtre chaque délégation (dev-builder, Explore, un employé appelé)
// paierait un tri de plus, au nom du titulaire. La non-récursion du Relecteur, elle, tient au garde `enCours` plus bas.
export async function surFinDeTour($: Dollar, e: { agentId?: string; isAborted: boolean; durationMs: number; answer: string }): Promise<void> {
  if (e.agentId !== undefined) return
  const cle = await read($, titulaire)
  if (cle === null) return noter($, 'tour écarté : sans titulaire')
  // Début du tour : le sien, pas la fin du précédent (une session reprise ou un rechargement du mod ne fausse rien).
  const debut = (await $.clock.now()) - e.durationMs
  const lot = aTrier({ titulaire: cle, interrompu: e.isAborted, enCours: encours !== null, relectures: (await read($, relecteurAuto)).compte, fichiers: await fichiersTouches($, debut), dernierLot })
  // Tour écarté : le journal dit pourquoi, sinon « carrefours éteints », « aucun code » et « plafond » se ressemblent tous à un mécanisme qui marche.
  if (!Array.isArray(lot)) return noter($, `tour écarté : ${lot === 'aucun code' && !(await carrefoursActifs($)) ? 'carrefours éteints' : lot}`)
  const rendu = extraireFait(e.answer)
  encours = ATTENTE
  // Dès que le lot est retenu, même si le tri échoue ou ne lance personne : deux tours de suite sur les mêmes fichiers ne paient qu'un tri.
  dernierLot = lot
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
// `maxTokens` borne une réponse, pas la dépense de l'appel : la réflexion de Haiku est facturée en sortie et le `usage` du moteur somme les réponses d'un appel qui s'y est repris (README, « Ce que maxTokens borne vraiment »).
async function trier($: Dollar, cle: string, fichiers: string[], rendu: string | null): Promise<void> {
  const nom = employe(cle)?.nom ?? cle
  const r = await $.model.complete({ model: 'claude-haiku-5-5', prompt: promptTri({ nom, fichiers, rendu }), maxTokens: 60, timeoutMs: 2500 })
  // Coût réel du tri, à chaque tri : la seule mesure qui vaille.
  noter($, `tri ${cle} ${fichiers.length} fichiers ${r.usage.input_tokens} jetons en entrée ${r.usage.output_tokens} en sortie`)
  const tri = r.isAnswered ? lireTri(r.text) : null
  if (tri === null) return noter($, `tri sans réponse exploitable (${r.isAnswered ? 'JSON illisible' : r.reason})`)
  if (!tri.relire) {
    // Le tri est passé et a dit non : la pastille le porte, sinon ce silence ressemble à un tri qui n'est jamais parti.
    await poser($, ligneRelecture({ nom, etat: 'rien à relire', detail: tri.raison }))
    return noter($, `rien à relire : ${tri.raison}`)
  }
  const [type] = await enregistrerEmploye($, 'relecteur', ['lecture-seule'])
  const description = `Relecture auto · ${nom} #${++proc.numero}`
  const lance = await $.agent.spawn({ prompt: promptRelecture({ nom, fichiers, rendu, raison: tri.raison }), description, subagentType: type! })
  // Repli sur la liste des agents si le moteur ne rend pas l'id, comme demander_a.
  const id = lance.agentId ?? (await $.agent.list()).find((a) => a.description === description)?.id
  if (lance.deny !== undefined || id === undefined) return noter($, `Relecteur non lancé (${lance.deny ?? "pas d'identifiant"})`)
  encours = id
  relu = nom
  const { compte } = await update($, relecteurAuto, (v) => ({ id, compte: v.compte + 1 }))
  // Le Relecteur automatique est un appelé du mod : la garde de liberté le tient en lecture seule (il ne corrige pas, il dit).
  proc.agents.set(id, 'relecteur')
  proc.planchers.set(id, 'lecture-seule')
  $.clock.after(PLAFOND_RELECTURE_MS, () => void arreter($, id).catch((err) => noter($, `plafond ${String(err)}`)))
  await poser($, ligneRelecture({ nom, etat: 'en cours', detail: tri.raison }))
  noter($, `Relecteur lancé sur ${fichiers.length} fichiers, ${compte} sur ${PLAFOND_RELECTURES} dans cette conversation (${tri.raison})`)
}

// Plafond atteint : le Relecteur est arrêté, la session peut en relancer un.
async function arreter($: Dollar, id: string): Promise<void> {
  if (encours !== id) return
  encours = null
  await update($, relecteurAuto, (v) => ({ ...v, id: null }))
  await $.tool.call({ tool: 'TaskStop', task_id: id }).catch(() => undefined)
  await poser($, null)
  noter($, `Relecteur arrêté au plafond de ${PLAFOND_RELECTURE_MS / 60_000} min`)
}

// Ce que le Relecteur a coûté, d'après le moteur : absent quand rien n'a compté (tour interrompu, erreur d'API).
const cout = (u?: TurnUsage): string => (u === undefined ? 'coût inconnu (rien compté)' : `${u.input_tokens} jetons en entrée ${u.output_tokens} en sortie ${u.cache_read_input_tokens} lus en cache`)

// turn.complete d'un sous-agent : vrai si c'était la relecture automatique. Son verdict reste dans le panneau, sauf s'il bloque : alors il entre dans le fil, une fois.
export async function rendreRelecture($: Dollar, agentId: string, answer: string, interrompu: boolean, usage?: TurnUsage): Promise<boolean> {
  if (agentId !== encours) return false
  encours = null
  // Orphelin d'un rechargement du mod qui rend quand même : le nom de l'employé relu est parti avec la mémoire du mod.
  const nom = relu === '' ? 'employé' : relu
  // La vraie dépense de la relecture, jusqu'à 15 minutes d'agent : le tri journalise la sienne, celle-ci ne doit pas être jetée.
  noter($, `Relecteur ${nom} ${cout(usage)}`)
  const { compte } = await update($, relecteurAuto, (v) => ({ ...v, id: null }))
  const plafond = compte >= PLAFOND_RELECTURES
  if (interrompu) {
    await poser($, null)
    return true
  }
  const v = lireVerdict(answer)
  await poser($, ligneRelecture({ nom, etat: v.bloquant ? 'bloquant' : 'ok', detail: tronquer(v.resume, 80), cout: jetons(usage), plafond }))
  if (!v.bloquant) {
    noter($, `verdict ok, gardé dans le panneau : ${v.resume}`)
    return true
  }
  const text = messageVerdict({ nom, fichiers: dernierLot, texte: answer })
  const r = await $.prompt.submit({ text, wait: false }).catch(() => ({ drop: 'rejet' }))
  if (r.drop !== undefined) await $.session.append({ message: { type: 'user', content: [{ type: 'text', text }] } }).catch(() => undefined)
  noter($, `verdict bloquant remis (${r.drop === undefined ? 'message' : 'note'}) : ${v.resume}`)
  return true
}
