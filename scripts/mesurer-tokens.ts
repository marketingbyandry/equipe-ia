// Médiane des tokens du premier appel (input + cache_creation + cache_read) des sous-agents, par type d'agent.
// Usage : npx tsx scripts/mesurer-tokens.ts [dossier des projets, défaut ~/.claude/projects]
// Compare `general-purpose` aux types `equipe-ia:*` (le type est lu dans le fichier .meta.json voisin).
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { medianesParType, tokensPremierAppel } from '../src/mesure'

const racine = process.argv[2] ?? join(homedir(), '.claude/projects')
const mesures: { type: string; tokens: number | null }[] = []
for (const projet of readdirSync(racine)) {
  for (const session of existsSync(join(racine, projet)) ? readdirSync(join(racine, projet)) : []) {
    const dossier = join(racine, projet, session, 'subagents')
    if (!existsSync(dossier)) continue
    for (const f of readdirSync(dossier).filter((n) => n.endsWith('.jsonl'))) {
      const meta = join(dossier, f.replace(/\.jsonl$/, '.meta.json'))
      if (!existsSync(meta)) continue
      try {
        const type = (JSON.parse(readFileSync(meta, 'utf8')) as { agentType?: string }).agentType ?? 'inconnu'
        mesures.push({ type, tokens: tokensPremierAppel(readFileSync(join(dossier, f), 'utf8')) })
      } catch {
        // meta illisible : ignoré
      }
    }
  }
}
for (const r of medianesParType(mesures)) console.log(`${r.type.padEnd(40)} n=${String(r.n).padStart(4)}  médiane=${Math.round(r.mediane)}`)
