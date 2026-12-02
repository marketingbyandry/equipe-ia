import { EMPLOYES } from './equipe'
import { insererJournal, majCompteurs, parseFiche } from './fiche'
import type { Fiche } from './fiche'

export interface Fs {
  read(p: string): Promise<string | null>
  write(p: string, s: string): Promise<boolean>
  list(dir: string): Promise<string[]>
}

export type EnAttente = { cle: string; ligne: string; date: string }

const DOSSIER = 'Agents HQ/Équipe'
const nfc = (s: string) => s.normalize('NFC')

export const cheminFiche = (vault: string, nom: string): string => nfc(`${vault}/${DOSSIER}/${nom}.md`)

const employe = (cle: string) => EMPLOYES.find((e) => e.cle === cle)

// Le disque peut rendre « Équipe » ou « Créateur » en NFD : on compare en NFC et on garde le chemin réel.
export async function trouver(fs: Fs, vault: string, nom: string): Promise<{ chemin: string; md: string } | null> {
  const direct = cheminFiche(vault, nom)
  const md = await fs.read(direct)
  if (md !== null) return { chemin: direct, md }
  const cible = nfc(`${nom}.md`)
  for (const dossier of new Set([nfc(`${vault}/${DOSSIER}`), `${vault}/${DOSSIER}`.normalize('NFD')])) {
    const reel = (await fs.list(dossier)).find((f) => nfc(f) === cible)
    if (reel === undefined) continue
    const chemin = `${dossier}/${reel}`
    const lu = await fs.read(chemin)
    if (lu !== null) return { chemin, md: lu }
  }
  return null
}

export async function lireFiche(fs: Fs, vault: string, cle: string): Promise<Fiche> {
  const e = employe(cle)
  const defaut: Partial<Fiche> = { cle, nom: e?.nom ?? cle, alias: e?.alias ?? [], niveau: e?.niveau, mission: e?.mission, liberte: e?.liberte, motsCles: e?.motsCles }
  const note = e ? await trouver(fs, vault, e.nom) : null
  if (note === null) return { ...parseFiche('', defaut), lisible: false }
  return parseFiche(note.md, defaut)
}

// Relit la note juste avant d'écrire (jamais de contenu gardé en mémoire) : une seule écriture par fichier.
export async function ecrireLigne(fs: Fs, vault: string, cle: string, ligne: string, date: string): Promise<boolean> {
  const e = employe(cle)
  if (!e) return false
  const note = await trouver(fs, vault, e.nom)
  if (note === null || !parseFiche(note.md, {}).lisible) return false
  const { md, archive } = insererJournal(note.md, ligne)
  // L'archive d'abord : si elle échoue, la note reste intacte et rien n'est perdu.
  if (archive.length > 0) {
    const chemin = nfc(`${vault}/${DOSSIER}/Archives/${e.nom} ${date.slice(0, 7)}.md`)
    const actuel = (await fs.read(chemin)) ?? ''
    if (!(await fs.write(chemin, archive.map((l) => l + '\n').join('') + actuel))) return false
  }
  return fs.write(note.chemin, majCompteurs(md, date))
}

export async function rejouerFile(fs: Fs, vault: string, file: EnAttente[]): Promise<EnAttente[]> {
  const reste: EnAttente[] = []
  for (const x of file) if (!(await ecrireLigne(fs, vault, x.cle, x.ligne, x.date))) reste.push(x)
  return reste
}
