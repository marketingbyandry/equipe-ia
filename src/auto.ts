import { normaliser } from './equipe'
import type { Fiche } from './fiche'

export interface EtatAuto {
  // Messages écrits depuis la dernière bascule (le message courant compte).
  depuisBascule: number
  // Un `@nom` à la main a eu lieu dans la session.
  suspendu: boolean
}

const SEUIL = 3
const MARGE = 2
const ESPACEMENT = 3

type FicheAuto = Pick<Fiche, 'cle' | 'motsCles' | 'liberte'>

// Bascule seule si un candidat est net ; sinon null (la suggestion manuelle prend le relais).
export function choisirAuto(message: string, fiches: readonly FicheAuto[], titulaire: string | null, etat: EtatAuto): { cle: string } | { egalite: [string, string] } | null {
  if (etat.suspendu || etat.depuisBascule < ESPACEMENT || titulaire === null) return null
  const m = normaliser(message)
  const scores = fiches.map((f) => ({ f, n: f.motsCles.filter((k) => m.includes(normaliser(k))).length })).sort((a, b) => b.n - a.n)
  const [premier, second] = scores
  if (!premier || premier.n < SEUIL) return null
  const scoreTitulaire = scores.find((s) => s.f.cle === titulaire)?.n ?? 0
  if (premier.n < scoreTitulaire + MARGE) return null
  const admis = (s: { f: FicheAuto }) => s.f.cle !== titulaire && s.f.cle !== 'cm' && s.f.liberte !== 'demande-d-abord'
  if (!admis(premier)) return null
  if (second && second.n === premier.n) return admis(second) ? { egalite: [premier.f.cle, second.f.cle] } : null
  return { cle: premier.f.cle }
}

// Départage deux candidats via `demander` (un petit modèle) ; toute erreur ou réponse floue : null.
export async function trancherEgalite(message: string, [a, b]: [string, string], demander: (prompt: string) => Promise<string>): Promise<string | null> {
  try {
    const r = normaliser(await demander(`Message : « ${message} »\nLequel est le plus pertinent pour le traiter : ${a} ou ${b} ? Réponds par un seul mot : ${a} ou ${b}.`)).replace(/[^\p{L}\p{N}]/gu, '')
    return r === a ? a : r === b ? b : null
  } catch {
    return null
  }
}
