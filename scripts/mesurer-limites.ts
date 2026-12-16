// Coût équivalent API par semaine et par fenêtre de 5 h, et limites atteintes, lus dans les transcripts Claude Code.
// Usage : npx tsx scripts/mesurer-limites.ts [dossier des projets, défaut ~/.claude/projects]
// Ni nom de projet, ni chemin, ni contenu dans la sortie.
import { createReadStream, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fenetres5h, fusionner, lireLigne, parSemaine, resumeFenetres, trouverLimites, type Appel, type Limite } from '../src/limites'

async function main(): Promise<void> {
  const racine = process.argv[2] ?? join(homedir(), '.claude/projects')
  const appels = new Map<string, Appel>()
  const limites: string[] = [] // lignes de limite seulement : on ne garde pas les transcripts en mémoire
  let fichiers = 0
  for (const f of readdirSync(racine, { recursive: true, encoding: 'utf8' }).filter((p) => p.endsWith('.jsonl'))) {
    fichiers++
    for await (const l of createInterface({ input: createReadStream(join(racine, f), 'utf8'), crlfDelay: Infinity })) {
      const e = lireLigne(l)
      if (e) fusionner(appels, e.appel)
      else if (l.includes('hit your')) limites.push(l)
    }
  }
  const liste = [...appels.values()]
  const $ = (v: number) => `${v.toFixed(2)} $`
  const jour = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'

  console.log(`${fichiers} fichiers, ${liste.length} appels après dédoublonnage`)
  const inconnus = new Map<string, number>()
  for (const a of liste) if (a.inconnu) inconnus.set(a.model, (inconnus.get(a.model) ?? 0) + 1)
  for (const [m, c] of inconnus) console.log(`Modèle sans tarif (coût compté à 0) : ${m}, ${c} appels`)

  console.log('\nCoût équivalent API par semaine (lundi, UTC)')
  for (const s of parSemaine(liste)) console.log(`  ${s.semaine}  ${$(s.cout).padStart(10)}  ${s.appels} appels`)

  const r = resumeFenetres(fenetres5h(liste))
  console.log(`\nFenêtres de 5 h : ${r.n}, médiane ${$(r.mediane)}, max ${$(r.max)}`)

  console.log('\nLimites atteintes')
  const lim: Limite[] = trouverLimites(limites, liste)
  if (!lim.length) console.log('  aucune')
  for (const l of lim) {
    const quoi = l.genre === '5h' ? 'limite de 5 h' : l.genre === '7j' ? 'limite hebdomadaire' : `autre limite (${l.libelle})`
    console.log(`  ${jour(l.t)}  ${quoi}  ${l.cout === null ? 'pas de données de coût' : `coût de la fenêtre ${$(l.cout)}`}`)
  }

  console.log('\nÀ savoir : ce sont des équivalents API, pas une facture ; les transcripts peuvent ne pas voir tous les appels (autres appareils, claude.ai) ; les limites officielles ne sont pas publiées en dollars, ces coûts ne donnent qu\'un ordre de grandeur.')
}

void main()
