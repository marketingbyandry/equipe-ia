import { EMPLOYES } from './equipe'
import { insererJournal, majCompteurs, parseFiche } from './fiche'
import type { Fiche } from './fiche'

export interface Fs {
  read(p: string): Promise<string | null>
  write(p: string, s: string): Promise<boolean>
  list(dir: string): Promise<string[]>
  // Version du fichier (0 : absent) ; null quand le moteur n'en donne pas.
  version(p: string): Promise<number | null>
  // N'écrit que si le fichier est encore à `version` ; false sur conflit ou erreur.
  writeIf(p: string, s: string, version: number | null): Promise<boolean>
}

export type EnAttente = { cle: string; ligne: string; date: string; essais?: number }

// Une ligne qui n'arrive jamais à s'écrire ne revient pas sans fin : 5 essais ou 30 jours, et la file garde les 200 plus récentes.
export const MAX_FILE = 200
const MAX_ESSAIS = 5
const JOURS_30 = 30 * 24 * 3600 * 1000
export const borner = (file: EnAttente[]): EnAttente[] => file.slice(-MAX_FILE)

const DOSSIER = 'Agents HQ/Équipe'
const nfc = (s: string) => s.normalize('NFC')

export const cheminFiche = (vault: string, nom: string): string => nfc(`${vault}/${DOSSIER}/${nom}.md`)

const employe = (cle: string) => EMPLOYES.find((e) => e.cle === cle)

// Le disque peut rendre « Équipe » ou « Créateur » en NFD : on compare en NFC et on garde le chemin réel.
async function chercher(fs: Fs, dossier: string, fichier: string): Promise<{ chemin: string; md: string } | null> {
  const direct = nfc(`${dossier}/${fichier}`)
  const md = await fs.read(direct)
  if (md !== null) return { chemin: direct, md }
  for (const d of new Set([nfc(dossier), dossier.normalize('NFD')])) {
    const reel = (await fs.list(d)).find((f) => nfc(f) === nfc(fichier))
    if (reel === undefined) continue
    const chemin = `${d}/${reel}`
    const lu = await fs.read(chemin)
    if (lu !== null) return { chemin, md: lu }
  }
  return null
}

export const trouver = (fs: Fs, vault: string, nom: string) => chercher(fs, `${vault}/${DOSSIER}`, `${nom}.md`)

// Chemin réel du fichier s'il existe, sinon celui à créer.
const cheminReel = async (fs: Fs, dossier: string, fichier: string) => (await chercher(fs, dossier, fichier))?.chemin ?? nfc(`${dossier}/${fichier}`)

export async function lireFiche(fs: Fs, vault: string, cle: string): Promise<Fiche> {
  const e = employe(cle)
  const defaut: Partial<Fiche> = { cle, nom: e?.nom ?? cle, alias: e?.alias ?? [], niveau: e?.niveau, mission: e?.mission, specialite: e?.specialite, liberte: e?.liberte, motsCles: e?.motsCles }
  const note = e ? await trouver(fs, vault, e.nom) : null
  if (note === null) return { ...parseFiche('', defaut), lisible: false }
  return parseFiche(note.md, defaut)
}

// Annuaire du réveil : la clé et la spécialité de chaque employé, lues dans les 13 fiches.
// La spécialité vient d'une note éditée à la main : une ligne, 30 caractères au plus, la ligne d'annuaire reste bornée (~520 caractères).
export const MAX_SPECIALITE = 30
export type Annuaire = { cle: string; specialite: string }[]
const bornerSpecialite = (s: string) => {
  const u = s.replace(/\s+/g, ' ').trim()
  return u.length <= MAX_SPECIALITE ? u : u.slice(0, MAX_SPECIALITE - 1).trimEnd() + '…'
}
export async function lireAnnuaire(fs: Fs, vault: string): Promise<Annuaire> {
  const fiches = await Promise.all(EMPLOYES.map((e) => lireFiche(fs, vault, e.cle)))
  return fiches.map((f, i) => ({ cle: EMPLOYES[i]!.cle, specialite: bornerSpecialite(f.specialite) || EMPLOYES[i]!.specialite }))
}

const ESSAIS = 3

// Chaque fichier est lu à une version et écrit seulement à cette version ; un conflit relance la lecture.
// L'archive passe avant la note (rien de perdu) et ne reçoit jamais deux fois la même ligne.
export async function ecrireLigne(fs: Fs, vault: string, cle: string, ligne: string, date: string): Promise<boolean> {
  const e = employe(cle)
  if (!e) return false
  const dossier = `${vault}/${DOSSIER}`
  for (let essai = 0; essai < ESSAIS; essai++) {
    const existante = await trouver(fs, vault, e.nom)
    if (existante === null) return false
    const vNote = await fs.version(existante.chemin)
    const md0 = await fs.read(existante.chemin)
    if (md0 === null || !parseFiche(md0, {}).lisible) return false
    const { md, archive } = insererJournal(md0, ligne)
    if (archive.length > 0) {
      const chemin = await cheminReel(fs, `${dossier}/Archives`, `${e.nom} ${date.slice(0, 7)}.md`)
      const vArchive = await fs.version(chemin)
      const actuel = (await fs.read(chemin)) ?? ''
      const presentes = new Set(actuel.split('\n'))
      const neuves = archive.filter((l) => !presentes.has(l))
      if (neuves.length > 0 && !(await fs.writeIf(chemin, neuves.map((l) => l + '\n').join('') + actuel, vArchive))) continue
    }
    if (await fs.writeIf(existante.chemin, majCompteurs(md, date), vNote)) return true
  }
  return false
}

export async function rejouerFile(fs: Fs, vault: string, file: EnAttente[], maintenant: number = Date.now()): Promise<EnAttente[]> {
  const reste: EnAttente[] = []
  for (const x of file) {
    if (await ecrireLigne(fs, vault, x.cle, x.ligne, x.date)) continue
    const essais = (x.essais ?? 0) + 1
    if (essais < MAX_ESSAIS && maintenant - Date.parse(x.date) < JOURS_30) reste.push({ ...x, essais })
  }
  return reste
}
