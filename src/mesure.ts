// Tokens du premier appel d'un sous-agent : ce qu'il hérite avant d'avoir travaillé.
export function tokensPremierAppel(jsonl: string): number | null {
  for (const l of jsonl.split('\n')) {
    try {
      const j = JSON.parse(l) as { type?: string; message?: { usage?: Record<string, number> } }
      const u = j.type === 'assistant' ? j.message?.usage : undefined
      if (u) return (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
    } catch {
      // ligne illisible : suivante
    }
  }
  return null
}

const mediane = (v: number[]): number => {
  const t = [...v].sort((a, b) => a - b)
  const m = t.length >> 1
  return t.length % 2 ? t[m]! : (t[m - 1]! + t[m]!) / 2
}

export function medianesParType(mesures: { type: string; tokens: number | null }[]): { type: string; n: number; mediane: number }[] {
  const par = new Map<string, number[]>()
  for (const m of mesures) if (m.tokens !== null) par.set(m.type, [...(par.get(m.type) ?? []), m.tokens])
  return [...par].map(([type, v]) => ({ type, n: v.length, mediane: mediane(v) })).sort((a, b) => a.type.localeCompare(b.type))
}
