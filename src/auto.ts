import { EMPLOYES, normaliser } from './equipe'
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

type FicheAuto = Pick<Fiche, 'cle' | 'motsCles'>

// Exclusions décidées par la table codée en dur : une fiche modifiée à la main ne les lève pas.
const exclu = (cle: string): boolean => cle === 'cm' || EMPLOYES.find((e) => e.cle === cle)?.liberte === 'demande-d-abord'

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
  const admis = (s: { f: FicheAuto }) => s.f.cle !== titulaire && !exclu(s.f.cle)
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

export interface Comprehension {
  cle: string
  confiance: 'haute' | 'moyenne' | 'basse'
  raison: string
}

const premiereLigne = (t: string): string => (t.split('\n').find((l) => l.trim() !== '') ?? '').trim().slice(0, 200)

// Haiku lit la demande et dit quel employé la traite ; toute erreur, clé inconnue ou JSON invalide : null (secours par mots-clés).
export async function comprendre(
  message: string,
  precedent: string | null,
  titulaire: string,
  fiches: readonly Pick<Fiche, 'cle' | 'nom' | 'mission' | 'fiche'>[],
  appel: (prompt: string) => Promise<string>,
): Promise<Comprehension | null> {
  try {
    const equipe = fiches.map((f) => `- ${f.cle} (${f.nom}) : ${f.mission}. ${premiereLigne(f.fiche)}`).join('\n')
    const prompt = `Équipe :\n${equipe}\n\nTitulaire actuel : ${titulaire}\nMessage précédent : ${precedent ?? '(aucun)'}\nMessage actuel : ${message}\n\nQuel employé doit traiter le message actuel ? Choisis selon la nature du travail demandé (coder, écrire, concevoir un visuel, publier…), jamais par habitude : le titulaire ne garde la main que si le message relève vraiment de son métier ou reste ambigu. Réponds par un JSON strict, rien d'autre : {"cle": "<clé>", "confiance": "haute|moyenne|basse", "raison": "<6 mots maximum>"}`
    const texte = await appel(prompt)
    const j = JSON.parse(texte.slice(texte.indexOf('{'), texte.lastIndexOf('}') + 1)) as Record<string, unknown>
    if (typeof j.cle !== 'string' || !fiches.some((f) => f.cle === j.cle)) return null
    if (j.confiance !== 'haute' && j.confiance !== 'moyenne' && j.confiance !== 'basse') return null
    if (typeof j.raison !== 'string') return null
    return { cle: j.cle, confiance: j.confiance, raison: j.raison.replace(/[@\p{Cc}]/gu, ' ').trim().split(/\s+/).slice(0, 6).join(' ') }
  } catch {
    return null
  }
}

// Bascule sur confiance haute vers un autre employé admis (titulaire null : personne en place), à chaque message ; seul garde-fou : pas de retour vers l'ancien titulaire au message qui suit une bascule.
export function choisirParComprehension(c: Comprehension, titulaire: string | null, etat: { suspendu: boolean; retourInterdit: string | null }): string | null {
  if (etat.suspendu || c.confiance !== 'haute' || c.cle === titulaire || c.cle === etat.retourInterdit || exclu(c.cle)) return null
  return c.cle
}

// Ligne visible qui ouvre la réponse de l'employé entrant après une bascule Auto (toast et statut peuvent passer inaperçus).
export function ligneAnnonce(nouveau: string, ancien: string | null, raison?: string): string {
  const detail = [ancien === null ? null : `${ancien} → ${nouveau}`, raison?.trim() || null].filter(Boolean).join(' · ')
  return `◆ ${nouveau} prend la main${detail ? ` (${detail})` : ''}`
}

export const consigneAnnonce = (ligne: string): string =>
  `Bascule automatique de l'Équipe : commence ta réponse par la ligne ci-dessous, telle quelle et seule sur sa ligne, puis réponds normalement.\n${ligne}`
