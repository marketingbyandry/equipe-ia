// Poids des listes de démarrage par mode de filtrage (caractères / 4), sans appel payant.
// Usage : bun run bancs/demarrage/mesure.ts <transcription principale .jsonl> <transcription de sous-agent .jsonl>
// - principale : une session principale récente (premiers deltas d'agents, d'outils différés et d'instructions MCP) ;
// - sous-agent : sa liste des skills n'est jamais filtrée par le mod (la session principale garde la version filtrée).
// Les blocs d'instructions MCP sont repris des transcriptions des 3 derniers jours (une transcription n'en garde que certains).
// Boîtes et filtres : fonctions du mod, sur les fiches du coffre (EQUIPE_VAULT, défaut ~/Documents/Obsidian Vault).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { EMPLOYES } from '../../src/equipe'
import { agentOffert, boite, empruntsValides, filtrerInstructionsMcp, filtrerListeSkills, outilOffert } from '../../src/filtrage'
import { lireFiche } from '../../src/vault'
import type { Fs } from '../../src/vault'

const [principale, sousAgent] = process.argv.slice(2)
if (!principale || !sousAgent) throw new Error('usage : bun run bancs/demarrage/mesure.ts <principale.jsonl> <sous-agent.jsonl>')
const VAULT = process.env.EQUIPE_VAULT || join(homedir(), 'Documents/Obsidian Vault')
const tok = (n: number) => Math.round(n / 4)

const attachements = (f: string): any[] =>
  readFileSync(f, 'utf8')
    .split('\n')
    .flatMap((l) => {
      try {
        const a = JSON.parse(l).attachment
        return a && typeof a === 'object' ? [a] : []
      } catch {
        return []
      }
    })

const a1 = attachements(principale)
const agentsInit = a1.find((a) => a.type === 'agent_listing_delta' && a.isInitial)
const differes = a1.find((a) => a.type === 'deferred_tools_delta' && (a.addedNames ?? []).length > 0)
const serveurs: string[] = a1.find((a) => a.type === 'mcp_instructions_delta' && (a.addedNames ?? []).length > 0)?.addedNames ?? []
const skillsBrut: string = attachements(sousAgent).find((a) => a.type === 'skill_listing')?.content ?? ''

// Blocs « ## serveur » des transcriptions récentes, le premier trouvé par serveur.
function blocsRecents(): Map<string, string> {
  const racine = join(homedir(), '.claude/projects')
  const fichiers: string[] = []
  for (const p of existsSync(racine) ? readdirSync(racine) : []) {
    const d = join(racine, p)
    if (!statSync(d).isDirectory()) continue
    for (const f of readdirSync(d)) {
      const c = join(d, f)
      if (f.endsWith('.jsonl')) fichiers.push(c)
      else if (existsSync(join(c, 'subagents'))) for (const s of readdirSync(join(c, 'subagents'))) if (s.endsWith('.jsonl')) fichiers.push(join(c, 'subagents', s))
    }
  }
  const blocs = new Map<string, string>()
  const recents = fichiers.map((f) => ({ f, t: statSync(f).mtimeMs })).filter((x) => Date.now() - x.t < 3 * 86400_000)
  // Le plus récent d'abord : un serveur garde la dernière version de ses instructions.
  for (const { f } of recents.sort((a, b) => b.t - a.t)) {
    for (const a of attachements(f)) {
      if (a.type !== 'mcp_instructions_delta') continue
      for (const b of a.addedBlocks ?? []) if (typeof b === 'string' && !blocs.has(b.split('\n', 1)[0]!.slice(3))) blocs.set(b.split('\n', 1)[0]!.slice(3), b.trimEnd())
    }
  }
  return blocs
}
const blocs = blocsRecents()
const instructionsBrut = serveurs.flatMap((s) => (blocs.has(s) ? [blocs.get(s)!] : [])).join('\n\n')
const manquants = serveurs.filter((s) => !blocs.has(s))

const fs = {
  read: async (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : null),
  list: async (d: string) => (existsSync(d) ? readdirSync(d) : []),
} as unknown as Fs

const lignesAgents: string[] = agentsInit?.addedLines ?? []
const typeDe = (l: string) => l.replace(/^- /, '').split(': ')[0]!
const lignesMcp: string[] = (differes?.addedLines ?? []).filter((l: string) => l.startsWith('mcp__'))
const poids = (ls: string[]) => ls.reduce((s, l) => s + l.length + 1, 0)

console.log(`Sources : ${lignesAgents.length} agents, ${lignesMcp.length} noms d'outils MCP différés, ${skillsBrut.split('\n').filter((l) => l.startsWith('- ')).length} skills, instructions de ${serveurs.length - manquants.length}/${serveurs.length} serveurs${manquants.length ? ` (manquent : ${manquants.join(', ')})` : ''}`)

type Ligne = { cle: string; agents: number; mcp: number; instr: number; skills: number }
const lignes: Ligne[] = []
for (const e of EMPLOYES) {
  const f = await lireFiche(fs, VAULT, e.cle)
  const b = boite(f.outils, f.agents, empruntsValides(f.emprunts).valides)
  lignes.push({
    cle: e.cle,
    agents: poids(lignesAgents.filter((l) => agentOffert(typeDe(l), b))),
    mcp: poids(lignesMcp.filter((l) => outilOffert(l, b))),
    instr: (filtrerInstructionsMcp(instructionsBrut, b) ?? '').length,
    skills: (filtrerListeSkills(skillsBrut, b) ?? '').length,
  })
}

const colonnes = (nom: string, ag: number, mc: number, ins: number, sk: number) =>
  console.log(`${nom.padEnd(34)} | ${[ag, mc, ins, sk, ag + mc + ins + sk].map((n) => String(tok(n)).padStart(6)).join(' | ')}`)
const med = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]!
const brut = { agents: poids(lignesAgents), mcp: poids(lignesMcp), instr: instructionsBrut.length, skills: skillsBrut.length }
const chef = lignes.find((l) => l.cle === 'chef')!
const m = { agents: med(lignes.map((l) => l.agents)), mcp: med(lignes.map((l) => l.mcp)), instr: med(lignes.map((l) => l.instr)), skills: med(lignes.map((l) => l.skills)) }

console.log('\nPar boîte (tokens)                 | agents |    MCP | instr. | skills |  total')
for (const l of lignes) colonnes(l.cle, l.agents, l.mcp, l.instr, l.skills)
console.log('\nPar mode (tokens)                  | agents |    MCP | instr. | skills |  total')
colonnes('non', brut.agents, brut.mcp, brut.instr, brut.skills)
colonnes('strict appliqué (boîte du Chef)', chef.agents, chef.mcp, chef.instr, chef.skills)
colonnes('strict appliqué (médiane des 13)', m.agents, m.mcp, m.instr, m.skills)
colonnes('priorité (boîte du Chef)', brut.agents, brut.mcp, chef.instr, chef.skills)
colonnes('priorité (médiane des 13)', brut.agents, brut.mcp, m.instr, m.skills)

// En strict, le moteur retire agents et outils à l'envoi suivant par un avis qui les nomme un à un.
const retraits = a1.filter((a) => (a.type === 'deferred_tools_delta' && (a.removedNames ?? []).length > 0) || (a.type === 'agent_listing_delta' && (a.removedTypes ?? []).length > 0))
const carRetrait = retraits.reduce((s, a) => s + [...(a.removedNames ?? []), ...(a.removedTypes ?? [])].reduce((t: number, n: string) => t + n.length + 2, 0), 0)
console.log(`\nAvis de retrait dans cette session : ${retraits.length} delta(s), ≈ ${tok(carRetrait)} tokens`)
