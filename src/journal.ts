// Partie « fait » de la dernière ligne `bilan::` (avant ` | reste:`).
export function extraireFait(texte: string): string | null {
  const lignes = texte.split('\n').filter((l) => l.trimStart().startsWith('bilan::'))
  const derniere = lignes.at(-1)
  if (derniere === undefined) return null
  const fait = derniere.trimStart().slice('bilan::'.length).split(/\s\|\sreste:/)[0]!.trim()
  return fait === '' || fait.startsWith('|') ? null : fait
}

const uneLigne = (s: string) => s.replace(/\s*\n\s*/g, ' ').trim()

export function ligneSession(o: { date: string; projet: string; fait: string; livrables: string[]; passationVers?: string }): string {
  const morceaux = [o.date, o.projet, uneLigne(o.fait)]
  if (o.livrables.length > 0) morceaux.push(o.livrables.join(', '))
  if (o.passationVers) morceaux.push(`passation → ${o.passationVers}`)
  return '- ' + morceaux.join(' · ')
}

export const ligneDelegation = (o: { date: string; projet: string; par: string; description: string }): string =>
  `- ${o.date} · ${o.projet} · délégué par ${o.par} · ${uneLigne(o.description)}`

export const extrairePr = (sortieBash: string): string | null => /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/.exec(sortieBash)?.[0] ?? null

export function nomProjet(cwd: string, remoteUrl: string | null): string {
  const segment = (s: string) => s.replace(/\/+$/, '').split(/[/:]/).at(-1) ?? ''
  const depot = remoteUrl ? segment(remoteUrl).replace(/\.git$/, '') : ''
  return depot !== '' ? depot : segment(cwd)
}
