import type { Rendu } from '../types'
import { EMPLOYES } from './equipe'

export const MAX_APPELS = 3
export const REFUS_LIMITE = `demander_a : ${MAX_APPELS} appels par message atteints, finalise toi-même.`

// Refus (texte pour le modèle) d'un appel à demander_a, ou null s'il est permis ; la limite par message se contrôle ailleurs, en même temps qu'elle se consomme.
export function verifierAppel(o: { appelant: string | null; employe: unknown; demande: unknown; enSousAgent: boolean }): string | null {
  if (o.enSousAgent) return 'demander_a est refusé dans un sous-agent : un seul niveau de commande interne.'
  if (o.appelant === null) return 'demander_a : aucun employé en place pour faire la demande.'
  if (typeof o.employe !== 'string' || !EMPLOYES.some((e) => e.cle === o.employe)) return `demander_a : employé inconnu (clés permises : ${EMPLOYES.map((e) => e.cle).join(', ')}).`
  if (o.employe === o.appelant) return "demander_a : tu ne peux pas t'appeler toi-même."
  if (typeof o.demande !== 'string' || o.demande.trim() === '') return 'demander_a : la demande est vide.'
  return null
}

export const ligneRendu = (o: { date: string; projet: string; demandeur: string; demande: string; livrables: string[] }): string =>
  `- ${o.date} · ${o.projet} · rendu pour ${o.demandeur} : ${o.demande}${o.livrables.length > 0 ? ' · ' + o.livrables.join(', ') : ''}`

export const promptAppele = (o: { section: string; demandeur: string; demande: string; contexte: string }): string =>
  `${o.section}\n\n---\n${o.demandeur} te demande un rendu${o.contexte !== '' ? ` (contexte : ${o.contexte})` : ''} :\n${o.demande}\n\nProduis ce rendu puis réponds avec son texte final (liens et chemins des livrables inclus). N'appelle pas demander_a.`

export const MAX_RENDUS = 3

export const ajouterRendu = (l: Rendu[], r: Rendu): Rendu[] => [r, ...l].slice(0, MAX_RENDUS)

export const ligneTrace = (r: Rendu): string =>
  `${r.issue === 'livré' ? 'rendu' : 'sans rendu'} ${r.heure} · ${r.appele} → pour ${r.demandeur} : ${r.courte}${r.issue === 'livré' ? '' : ` (${r.issue})`}`
