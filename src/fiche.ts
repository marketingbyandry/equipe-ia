export type Niveau = 'manager' | 'technicien'
export type Liberte = 'autonome' | 'demande-d-abord' | 'lecture-seule'

export interface Fiche {
  nom: string
  cle: string
  alias: string[]
  niveau: Niveau
  manager?: string
  mission: string
  specialite: string
  liberte: Liberte
  motsCles: string[]
  outils: string[]
  agents: string[]
  // Outils d'autres employés utilisables sans demander_a (lecture seulement : voir empruntsValides).
  emprunts: string[]
  interventions: number
  derniere: string
  fiche: string
  regles: string
  journal: string[]
  lisible: boolean
}

export const MARQUEUR = '<!-- equipe:journal -->'
export const MAX_JOURNAL = 60

const LIBERTES: readonly string[] = ['autonome', 'demande-d-abord', 'lecture-seule']
const NIVEAUX: readonly string[] = ['manager', 'technicien']

// Découpe en lignes en gardant leurs fins : rejoindre les morceaux redonne le texte à l'octet près.
const lignesDe = (md: string): string[] => md.match(/[^\n]*\n|[^\n]+$/g) ?? []
const nu = (l: string) => l.replace(/\r?\n$/, '')

// Bornes du frontmatter : indices de la ligne `---` d'ouverture (0) et de fermeture, ou null.
function bornes(lignes: string[]): number | null {
  if (lignes.length === 0 || nu(lignes[0]!) !== '---') return null
  const fin = lignes.findIndex((l, i) => i > 0 && nu(l) === '---')
  return fin < 0 ? null : fin
}

function scalaire(brut: string): string {
  const v = brut.trim()
  const m = /^(["'])(.*?)\1/.exec(v)
  if (m) return m[2]!
  return v.replace(/\s+#.*$/, '').trim()
}

function listeEnLigne(brut: string): string[] {
  const v = brut.replace(/\s+#.*$/, '').trim()
  const interieur = v.slice(1, v.endsWith(']') ? -1 : undefined)
  const items: string[] = []
  for (const m of interieur.matchAll(/\s*(?:"([^"]*)"|'([^']*)'|([^,]*))\s*(?:,|$)/g)) {
    const s = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    if (s !== '') items.push(s)
  }
  return items
}

type Valeur = string | string[]

function lireFrontmatter(lignes: string[], fin: number): Map<string, Valeur> {
  const champs = new Map<string, Valeur>()
  let cleListe: string | null = null
  for (const brute of lignes.slice(1, fin)) {
    const l = nu(brute)
    const item = /^\s+-\s+(.*)$/.exec(l)
    if (item && cleListe !== null) {
      const cur = champs.get(cleListe)
      if (Array.isArray(cur)) cur.push(scalaire(item[1]!))
      continue
    }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(l)
    if (!kv) continue
    const [, cle, val] = kv
    if (val!.trim() === '') {
      champs.set(cle!, [])
      cleListe = cle!
    } else {
      cleListe = null
      champs.set(cle!, val!.trim().startsWith('[') ? listeEnLigne(val!) : scalaire(val!))
    }
  }
  return champs
}

// Texte d'une section `## <titre>` jusqu'à la suivante, rogné.
function section(lignes: string[], titre: string): string {
  const debut = lignes.findIndex((l) => nu(l).trim() === `## ${titre}`)
  if (debut < 0) return ''
  const corps: string[] = []
  for (const l of lignes.slice(debut + 1)) {
    if (/^## /.test(l)) break
    corps.push(l)
  }
  return corps.join('').trim()
}

function lignesJournal(lignes: string[], iMarqueur: number): number[] {
  const idx: number[] = []
  for (let i = iMarqueur + 1; i < lignes.length; i++) {
    if (/^#{1,6} /.test(lignes[i]!)) break
    if (lignes[i]!.startsWith('- ')) idx.push(i)
  }
  return idx
}

const texte = (v: Valeur | undefined) => (typeof v === 'string' ? v : undefined)
const liste = (v: Valeur | undefined) => (Array.isArray(v) ? v : undefined)

// Spécialité de secours : les trois premiers éléments de la mission, avant le premier « ; ».
export const resumeMission = (mission: string): string =>
  mission.split(';')[0]!.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 3).join(', ')

export function parseFiche(md: string, defaut: Partial<Fiche>): Fiche {
  const lignes = lignesDe(md)
  const fin = bornes(lignes)
  const champs = fin === null ? new Map<string, Valeur>() : lireFrontmatter(lignes, fin)
  const liberte = texte(champs.get('liberte'))
  const niveau = texte(champs.get('niveau'))
  const iMarqueur = lignes.findIndex((l) => nu(l).trim() === MARQUEUR)
  const n = Number.parseInt(texte(champs.get('interventions')) ?? '', 10)
  const mission = texte(champs.get('mission')) ?? defaut.mission ?? ''
  return {
    nom: texte(champs.get('nom')) ?? defaut.nom ?? '',
    cle: texte(champs.get('cle')) ?? defaut.cle ?? '',
    alias: liste(champs.get('alias')) ?? defaut.alias ?? [],
    niveau: niveau !== undefined && NIVEAUX.includes(niveau) ? (niveau as Niveau) : (defaut.niveau ?? 'technicien'),
    manager: texte(champs.get('manager')) ?? defaut.manager,
    mission,
    specialite: texte(champs.get('specialite')) ?? defaut.specialite ?? resumeMission(mission),
    liberte: liberte !== undefined && LIBERTES.includes(liberte) ? (liberte as Liberte) : (defaut.liberte ?? 'autonome'),
    motsCles: liste(champs.get('mots_cles')) ?? defaut.motsCles ?? [],
    outils: liste(champs.get('outils')) ?? defaut.outils ?? [],
    agents: liste(champs.get('agents')) ?? defaut.agents ?? [],
    emprunts: liste(champs.get('emprunts')) ?? defaut.emprunts ?? [],
    interventions: Number.isNaN(n) ? (defaut.interventions ?? 0) : n,
    derniere: texte(champs.get('derniere')) ?? defaut.derniere ?? '',
    fiche: section(lignes, 'Fiche'),
    regles: section(lignes, 'Règles apprises'),
    journal: iMarqueur < 0 ? [] : lignesJournal(lignes, iMarqueur).map((i) => nu(lignes[i]!)),
    lisible: fin !== null,
  }
}

// Insère sous le marqueur (créé sous `## Journal`, section créée en fin si absente).
// Les lignes au-delà de MAX_JOURNAL, les plus anciennes, sortent dans `archive` (même ordre que le journal).
export function insererJournal(md: string, ligne: string): { md: string; archive: string[] } {
  let lignes = lignesDe(md)
  if (lignes.length > 0 && !lignes[lignes.length - 1]!.endsWith('\n')) lignes[lignes.length - 1] += '\n'
  let i = lignes.findIndex((l) => nu(l).trim() === MARQUEUR)
  if (i < 0) {
    const j = lignes.findIndex((l) => nu(l).trim() === '## Journal')
    if (j < 0) {
      lignes = [...lignes, '\n', '## Journal\n', MARQUEUR + '\n']
      i = lignes.length - 1
    } else {
      lignes.splice(j + 1, 0, MARQUEUR + '\n')
      i = j + 1
    }
  }
  lignes.splice(i + 1, 0, ligne + '\n')
  const idx = lignesJournal(lignes, i)
  const sortantes = idx.slice(MAX_JOURNAL)
  const archive = sortantes.map((k) => nu(lignes[k]!))
  const retirer = new Set(sortantes)
  return { md: lignes.filter((_, k) => !retirer.has(k)).join(''), archive }
}

// interventions +1 et derniere = date ; le reste de la note reste identique à l'octet près.
export function majCompteurs(md: string, date: string): string {
  const lignes = lignesDe(md)
  const fin = bornes(lignes)
  if (fin === null) return md
  const eol = /\r\n$/.test(lignes[0]!) ? '\r\n' : '\n'
  const entete = lignes.slice(0, fin)
  const poser = (cle: string, valeur: (ancien: string) => string) => {
    const k = entete.findIndex((l, i) => i > 0 && l.startsWith(cle + ':'))
    if (k >= 0) entete[k] = `${cle}: ${valeur(scalaire(entete[k]!.slice(cle.length + 1)))}` + (/\r?\n$/.exec(entete[k]!)?.[0] ?? '')
    else entete.push(`${cle}: ${valeur('')}${eol}`)
  }
  poser('interventions', (a) => String((Number.parseInt(a, 10) || 0) + 1))
  // Un rejeu tardif ne fait pas reculer la date (les dates ISO se comparent en texte).
  poser('derniere', (ancien) => `"${ancien > date ? ancien : date}"`)
  return [...entete, ...lignes.slice(fin)].join('')
}
