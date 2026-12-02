const JOUR = 86400000
const jour = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(d + 'T00:00:00Z') : Number.NaN)

export function anciennete(derniere: string, aujourdhui: string): string {
  const n = Math.round((jour(aujourdhui) - jour(derniere)) / JOUR)
  if (Number.isNaN(n)) return 'jamais'
  return n <= 0 ? "aujourd'hui" : n === 1 ? 'hier' : `il y a ${n} j`
}

// Restes de Jarvis : lignes `- R-…` de la section « Ouverts ».
export function compterRestes(md: string): number {
  let ouvert = false
  let n = 0
  for (const l of md.split('\n')) {
    if (/^## /.test(l)) ouvert = l.trim() === '## Ouverts'
    else if (ouvert && l.startsWith('- R-')) n++
  }
  return n
}
