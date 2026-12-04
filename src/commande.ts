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

export const ligneRendu = (o: { date: string; projet: string; demandeur: string; demande: string; livrables: string[]; note?: string | null }): string =>
  `- ${o.date} · ${o.projet} · rendu pour ${o.demandeur} : ${o.demande}${o.livrables.length > 0 ? ' · ' + o.livrables.join(', ') : ''}${o.note ? ` · [[${o.note}]]` : ''}`

export const promptAppele = (o: { section: string; demandeur: string; demande: string; contexte: string }): string =>
  `${o.section}\n\n---\n${o.demandeur} te demande un rendu${o.contexte !== '' ? ` (contexte : ${o.contexte})` : ''} :\n${o.demande}\n\nProduis ce rendu puis réponds avec son texte final (liens et chemins des livrables inclus). N'appelle pas demander_a.`

export const MAX_RENDUS = 3

export const ajouterRendu = (l: Rendu[], r: Rendu): Rendu[] => [r, ...l].slice(0, MAX_RENDUS)

export const ligneTrace = (r: Rendu): string =>
  `${r.issue === 'livré' ? 'rendu' : 'sans rendu'} ${r.heure} · ${r.appele} → pour ${r.demandeur} : ${r.courte}${r.issue === 'livré' ? '' : ` (${r.issue})`}`

export const DOSSIER_RENDUS = 'Agents HQ/Équipe/Rendus'

// Nom (sans extension) de la note d'archive d'un rendu ; `n` > 1 en cas de collision.
export const nomRendu = (o: { date: string; heure: string; appele: string; demandeur: string }, n = 1): string =>
  `${o.date} ${o.heure.replace(':', '')} ${o.appele} pour ${o.demandeur}${n > 1 ? ` ${n}` : ''}`

// Valeurs du frontmatter en JSON : toujours du YAML valide, quel que soit le texte de la demande.
export const noteRendu = (o: { date: string; appele: string; demandeur: string; demande: string; issue: Rendu['issue']; texte: string | null }): string =>
  `---\ndate: ${o.date}\nappele: ${JSON.stringify(o.appele)}\ndemandeur: ${JSON.stringify(o.demandeur)}\ndemande: ${JSON.stringify(o.demande)}\nissue: ${JSON.stringify(o.issue)}\n---\n\n${o.texte ?? '(pas de rendu)'}\n`

export const FENETRE_TOASTS_MS = 3000

export const toastRendus = (l: { appele: string; demandeur: string }[]): string =>
  l.length === 1 ? `✓ ${l[0]!.appele} a rendu pour ${l[0]!.demandeur}` : `${l.length} rendus arrivés : ${l.map((x) => x.appele).join(', ')}`

export const contexteRendus = (noms: string[]): string =>
  `Rendu tardif arrivé : ${noms.join(', ')}. Annonce dans ta réponse « Rendu du <Appelé> intégré : … » en l'utilisant.`

// Segment « ↪ Appelé » de la barre d'état, d'après les lignes « Appelé → pour Demandeur » ; rien s'il n'y a pas d'appel en cours.
export const segmentAppeles = (lignes: string[]): string => (lignes.length === 0 ? '' : ` · ↪ ${[...new Set(lignes.map((l) => l.split(' → ')[0]))].join(', ')}`)

export const MAX_AFFICHAGE = 2000

// Texte d'un rendu dans le panneau : tronqué, avec la note où le lire en entier.
export const affichageRendu = (texte: string | null, note: string | null): string => {
  const t = texte ?? '(pas de rendu)'
  return t.length <= MAX_AFFICHAGE ? t : `${t.slice(0, MAX_AFFICHAGE)}…\n(tronqué, texte complet : ${note === null ? 'non archivé' : `${DOSSIER_RENDUS}/${note}.md`})`
}
