import { normaliser } from './equipe'
import type { Fiche } from './fiche'

// Comptage simple de mots-clés présents, sans appel modèle.
export function suggerer(message: string, fiches: readonly Pick<Fiche, 'cle' | 'motsCles'>[], ignores: string[], titulaire: string | null): string | null {
  const m = normaliser(message)
  const scores = fiches
    .map((f) => ({ cle: f.cle, n: f.motsCles.filter((k) => m.includes(normaliser(k))).length }))
    .sort((a, b) => b.n - a.n)
  const [premier, second] = scores
  if (!premier || premier.n < 2 || premier.n === (second?.n ?? 0)) return null
  return premier.cle === titulaire || ignores.includes(premier.cle) ? null : premier.cle
}

export const estPassage = (message: string): boolean => ['fini', 'suivant', 'ok'].includes(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, '').trim())
