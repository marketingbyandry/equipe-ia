// Crée les notes `Agents HQ/Équipe/<Employé>.md` du vault (jamais d'écrasement).
// Usage : npx tsx scripts/creer-fiches.ts [--dry] [--maj] [chemin du vault]
// --maj : remplace aussi, dans les notes existantes, les seules lignes `outils:` et `agents:` du frontmatter (écriture conditionnelle).
// --dry : n'écrit rien, affiche seulement ce qui serait créé et les effectifs outils/agents lus.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname } from 'node:path'
import { EMPLOYES } from '../src/equipe'
import { creerFiches, extraireAttribution, majOutilsAgents } from '../src/creer-fiches'
import type { Fs } from '../src/vault'

const args = process.argv.slice(2)
const dry = args.includes('--dry')
const maj = args.includes('--maj')
const vault = args.find((a) => !a.startsWith('--')) ?? `${homedir()}/Documents/Obsidian Vault`
const note = `${vault}/Agents HQ/Projets/Équipe IA — attribution des outils v2 2026-12-07.md`

if (!existsSync(note)) {
  console.error(`Note d'attribution introuvable : ${note}`)
  process.exit(1)
}
const attribution = readFileSync(note, 'utf8')

const par = extraireAttribution(attribution)
let vide = false
for (const e of EMPLOYES) {
  const a = par[e.cle]
  console.log(`${e.nom.padEnd(18)} outils=${a?.outils.length ?? 0} agents=${a?.agents.length ?? 0}`)
  if (!a || a.outils.length === 0) vide = true
}
// Une note créée avec des outils vides ne serait plus jamais complétée (on n'écrase rien) : on s'arrête.
if (vide && !dry) {
  console.error('Un employé n a aucun outil : écriture annulée.')
  process.exit(1)
}

const fs: Fs = {
  read: async (p) => (existsSync(p) ? readFileSync(p, 'utf8') : null),
  write: async (p, s) => {
    if (dry) return true
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, s, { flag: 'wx' })
    return true
  },
  list: async (d) => (existsSync(d) ? readdirSync(d) : []),
  // Version = mtime : une note modifiée entre la lecture et l'écriture (journal) n'est pas écrasée.
  version: async (p) => Math.floor(statSync(p).mtimeMs),
  writeIf: async (p, s, v) => {
    if (dry || v === null || Math.floor(statSync(p).mtimeMs) !== v) return dry
    writeFileSync(p, s)
    return true
  },
}

async function main(): Promise<void> {
  if (maj) {
    const m = await majOutilsAgents(fs, vault, attribution)
    console.log(`${dry ? '[dry] ' : ''}outils/agents mis à jour : ${m.maj.join(', ') || '(aucun)'} · inchangés : ${m.inchanges.join(', ') || '(aucun)'} · échecs : ${m.echecs.join(', ') || '(aucun)'}`)
  }
  const r = await creerFiches(fs, vault, attribution)
  console.log(`${dry ? '[dry] ' : ''}créées : ${r.crees.join(', ') || '(aucune)'}`)
  console.log(`ignorées (déjà présentes) : ${r.ignores.join(', ') || '(aucune)'}`)
}
void main()
