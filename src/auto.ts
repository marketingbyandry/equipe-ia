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

const decouper = (s: string): string[] => normaliser(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean)

// Un mot du message répond à un mot-clé s'il lui est égal ou le commence (« rédiger » ~ « rédige ») ; un mot ne compte qu'une fois.
// Évite « contexte » ~ « texte » : un mot-clé n'est jamais cherché au milieu d'un mot.
export function compterMotsCles(message: string, motsCles: readonly string[]): number {
  const mots = decouper(message)
  const pris = new Set<number>()
  let n = 0
  for (const k of motsCles) {
    const kw = decouper(k)
    for (let i = 0; i + kw.length <= mots.length; i++) {
      if (kw.every((w, j) => !pris.has(i + j) && mots[i + j]!.startsWith(w))) {
        kw.forEach((_, j) => pris.add(i + j))
        n++
        break
      }
    }
  }
  return n
}

// Bascule seule si un candidat est net ; sinon null (la suggestion manuelle prend le relais).
export function choisirAuto(message: string, fiches: readonly FicheAuto[], titulaire: string | null, etat: EtatAuto): { cle: string } | { egalite: string[] } | null {
  if (etat.suspendu || etat.depuisBascule < ESPACEMENT || titulaire === null) return null
  const scores = fiches.map((f) => ({ f, n: compterMotsCles(message, f.motsCles) })).sort((a, b) => b.n - a.n)
  const [premier] = scores
  if (!premier || premier.n < SEUIL) return null
  const scoreTitulaire = scores.find((s) => s.f.cle === titulaire)?.n ?? 0
  if (premier.n < scoreTitulaire + MARGE) return null
  const admis = (s: { f: FicheAuto }) => s.f.cle !== titulaire && s.f.cle !== 'cm' && s.f.liberte !== 'demande-d-abord'
  if (!admis(premier)) return null
  const ex = scores.filter((s) => s.n === premier.n)
  if (ex.length > 1) return ex.every(admis) ? { egalite: ex.map((s) => s.f.cle) } : null
  return { cle: premier.f.cle }
}

// Départage deux candidats via `demander` (un petit modèle) ; toute erreur ou réponse floue : null.
export async function trancherEgalite(message: string, cles: string[], demander: (prompt: string) => Promise<string>): Promise<string | null> {
  try {
    const liste = cles.join(' ou ')
    const r = normaliser(await demander(`Message : « ${message} »\nLequel est le plus pertinent pour le traiter : ${liste} ? Réponds par un seul mot : ${liste}.`)).replace(/[^\p{L}\p{N}]/gu, '')
    return cles.find((c) => c === r) ?? null
  } catch {
    return null
  }
}
