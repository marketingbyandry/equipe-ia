// Coût équivalent API et limites atteintes, lus dans les transcripts Claude Code (voir scripts/mesurer-limites.ts).
// Tarifs en $ par million de tokens, datés du 31/12/2026 : entrée, sortie, cache 5 min, cache 1 h, lecture du cache.
const TARIFS: Record<string, [number, number, number, number, number]> = {
  'opus-5-6': [4, 20, 5, 8, 0.2],
  'opus-5-5': [4, 20, 5, 8, 0.2],
  'opus-5': [5, 25, 6.25, 10, 0.5],
  'sonnet-5-6': [2, 10, 2.5, 4, 0.1],
  'sonnet-5-5': [2, 10, 2.5, 4, 0.1],
  'haiku-4-5': [1, 5, 1.25, 2, 0.1],
  'opus-4-8': [5, 25, 6.25, 10, 0.5],
  'sonnet-5': [2, 10, 2.5, 4, 0.2],
  'fable-5-2': [8, 40, 10, 16, 0.2],
  'haiku-5-5': [0.1, 0.5, 0.125, 0.2, 0.01],
}
const SEUIL_LONG = 100_000 // Haiku 5.5 seulement : au-delà (entrée + cache écrit + lu), ses tarifs sont multipliés par 5
const CINQ_H = 5 * 3600_000
const SEPT_J = 7 * 24 * 3600_000

export type Appel = { cle: string; t: number; model: string; cout: number; inconnu: boolean }
export type Entree = { type: 'appel'; appel: Appel }
export type Limite = { genre: '5h' | '7j' | 'autre'; libelle: string; t: number; reset: number | null; debut: number | null; cout: number | null }

type Usage = Record<string, unknown> & { cache_creation?: Record<string, unknown> }
const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

// Coût d'un appel ; null si le modèle n'a pas de tarif (préfixe le plus long gagnant).
export function coutAppel(model: string, u: Usage): { cout: number } | null {
  const nom = model.replace(/^claude-/, '')
  const cle = Object.keys(TARIFS).filter((k) => nom.startsWith(k)).sort((a, b) => b.length - a.length)[0]
  if (!cle) return null
  const [ent, sor, c5, c1, lec] = TARIFS[cle]!
  const ecrit = n(u.cache_creation_input_tokens)
  const h1 = Math.min(n(u.cache_creation?.ephemeral_1h_input_tokens), ecrit)
  const lu = n(u.cache_read_input_tokens)
  const entree = n(u.input_tokens)
  const brut = (entree * ent + n(u.output_tokens) * sor + (ecrit - h1) * c5 + h1 * c1 + lu * lec) / 1e6
  return { cout: cle === 'haiku-5-5' && entree + ecrit + lu > SEUIL_LONG ? brut * 5 : brut }
}

type Ligne = { type?: string; timestamp?: string; requestId?: string; isApiErrorMessage?: boolean; message?: { id?: string; model?: string; usage?: Usage; content?: unknown } }
const parse = (l: string): Ligne | null => {
  try {
    const j: unknown = JSON.parse(l)
    return j && typeof j === 'object' ? (j as Ligne) : null
  } catch {
    return null // ligne illisible : suivante
  }
}

// Une ligne de transcript : l'appel facturable qu'elle porte, sinon null.
export function lireLigne(l: string): Entree | null {
  const j = parse(l)
  const m = j?.message
  const t = Date.parse(j?.timestamp ?? '')
  if (j?.type !== 'assistant' || !m?.usage || !m.model || m.model === '<synthetic>' || Number.isNaN(t)) return null
  const c = coutAppel(m.model, m.usage)
  const cle = m.id && j.requestId ? `${m.id}|${j.requestId}` : `${t}|${Math.random()}` // sans identifiants : pas de dédoublonnage
  return { type: 'appel', appel: { cle, t, model: m.model, cout: c?.cout ?? 0, inconnu: c === null } }
}

// Le même appel est répété sur plusieurs lignes et fichiers : on garde l'occurrence la plus chère.
export function fusionner(m: Map<string, Appel>, a: Appel): void {
  const v = m.get(a.cle)
  if (!v || a.cout > v.cout) m.set(a.cle, a)
}

const MOIS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function parties(ms: number, tz: string): { y: number; m: number; d: number; h: number; mi: number } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(ms).map((x) => [x.type, Number(x.value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>
  return { y: p.year, m: p.month, d: p.day, h: p.hour, mi: p.minute }
}
const decalage = (ms: number, tz: string): number => {
  const p = parties(ms, tz)
  return Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi) - Math.floor(ms / 60000) * 60000
}
// Heure locale du fuseau -> instant UTC (deux passes pour le changement d'heure).
const localVersUtc = (y: number, m: number, d: number, h: number, mi: number, tz: string): number => {
  const g = Date.UTC(y, m - 1, d, h, mi)
  return g - decalage(g - decalage(g, tz), tz)
}

// Prochaine occurrence de l'heure de réinitialisation après `apres` ; null si le texte ou le fuseau est illisible.
function prochainReset(texte: string, apres: number): number | null {
  const r = /^(?:([A-Za-z]{3}) (\d{1,2}) at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^)]+)\)/i.exec(texte.trim())
  if (!r) return null
  const tz = r[6]!
  const h = (Number(r[3]) % 12) + (r[5]!.toLowerCase() === 'pm' ? 12 : 0)
  const mi = Number(r[4] ?? 0)
  try {
    const l = parties(apres, tz)
    if (r[1]) {
      const mois = MOIS.indexOf(r[1].toLowerCase()) + 1
      if (!mois) return null
      const c = localVersUtc(l.y, mois, Number(r[2]), h, mi, tz)
      return c > apres ? c : localVersUtc(l.y + 1, mois, Number(r[2]), h, mi, tz)
    }
    const c = localVersUtc(l.y, l.m, l.d, h, mi, tz)
    if (c > apres) return c
    const demain = new Date(Date.UTC(l.y, l.m - 1, l.d + 1))
    return localVersUtc(demain.getUTCFullYear(), demain.getUTCMonth() + 1, demain.getUTCDate(), h, mi, tz)
  } catch {
    return null // fuseau inconnu
  }
}

// Limites atteintes : messages assistant synthétiques seulement (une citation dans un message utilisateur ou un résultat d'outil ne compte pas).
// Début de fenêtre = réinitialisation - 5 h ou - 7 jours (durées absolues) ; coût = appels de la fenêtre jusqu'au blocage.
export function trouverLimites(lignes: Iterable<string>, appels: Appel[]): Limite[] {
  const vues = new Set<string>()
  const res: Limite[] = []
  // du plus ancien au plus récent : le premier message d'une fenêtre est le vrai moment du blocage
  const tries = [...lignes].map(parse).map((j) => ({ j, t: Date.parse(j?.timestamp ?? '') })).filter((x) => !Number.isNaN(x.t)).sort((a, b) => a.t - b.t)
  for (const { j, t } of tries) {
    const m = j?.message
    if (j?.type !== 'assistant' || (m?.model !== '<synthetic>' && !j.isApiErrorMessage) || !Array.isArray(m?.content)) continue
    for (const b of m.content as { type?: string; text?: string }[]) {
      const r = b.type === 'text' ? /^\s*You've hit your (.+?) limit · resets (.+)$/.exec(b.text ?? '') : null
      if (!r) continue
      const libelle = r[1]!
      const genre = libelle === '5-hour' || libelle === 'session' ? '5h' : libelle === 'weekly' ? '7j' : 'autre'
      const reset = prochainReset(r[2]!, t)
      const cleDedup = `${genre === 'autre' ? libelle : genre}|${reset ?? r[2]}`
      if (vues.has(cleDedup)) continue
      vues.add(cleDedup)
      const duree = genre === '5h' ? CINQ_H : SEPT_J
      const debut = genre === 'autre' || reset === null ? null : reset - duree
      const dedans = debut === null ? [] : appels.filter((a) => a.t >= debut && a.t <= t)
      const cout = dedans.length ? dedans.reduce((s, a) => s + a.cout, 0) : null // aucun appel retrouvé : pas de données, et non 0 $
      res.push({ genre, libelle: genre === '5h' ? '5-hour' : libelle, t, reset, debut, cout })
    }
  }
  return res.sort((a, b) => a.t - b.t)
}

// Semaines commençant le lundi (UTC) ; l'heure locale n'est pas prise en compte, suffisant pour un ordre de grandeur.
export function parSemaine(appels: Appel[]): { semaine: string; cout: number; appels: number }[] {
  const par = new Map<string, { cout: number; appels: number }>()
  for (const a of appels) {
    const d = new Date(a.t)
    const lundi = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)))
    const k = lundi.toISOString().slice(0, 10)
    const v = par.get(k) ?? { cout: 0, appels: 0 }
    par.set(k, { cout: v.cout + a.cout, appels: v.appels + 1 })
  }
  return [...par].map(([semaine, v]) => ({ semaine, ...v })).sort((a, b) => a.semaine.localeCompare(b.semaine))
}

// Une fenêtre s'ouvre au premier appel après la fin de la précédente.
export function fenetres5h(appels: Appel[]): { debut: number; cout: number; appels: number }[] {
  const res: { debut: number; cout: number; appels: number }[] = []
  for (const a of [...appels].sort((x, y) => x.t - y.t)) {
    const f = res[res.length - 1]
    if (f && a.t < f.debut + CINQ_H) {
      f.cout += a.cout
      f.appels++
    } else res.push({ debut: a.t, cout: a.cout, appels: 1 })
  }
  return res
}

export function resumeFenetres(f: { cout: number }[]): { n: number; mediane: number; max: number } {
  const t = f.map((x) => x.cout).sort((a, b) => a - b)
  if (!t.length) return { n: 0, mediane: 0, max: 0 }
  const m = t.length >> 1
  return { n: t.length, mediane: t.length % 2 ? t[m]! : (t[m - 1]! + t[m]!) / 2, max: t[t.length - 1]! }
}
