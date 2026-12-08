import { EMPLOYES, normaliser } from './equipe'
import type { Employe } from './equipe'
import { cheminFiche, trouver } from './vault'
import type { Fs } from './vault'

type Attribution = Record<string, { outils: string[]; agents: string[] }>

// « a, b (détail, détail), c » -> [a, b, c] : virgules des parenthèses ignorées, backticks et parenthèses retirés.
function elements(liste: string): string[] {
  const items: string[] = []
  let profondeur = 0
  let courant = ''
  for (const c of liste.replace(/`\/`/g, '`,`')) {
    if (c === '(') profondeur++
    if (c === ')') profondeur--
    if (c === ',' && profondeur === 0) {
      items.push(courant)
      courant = ''
    } else courant += c
  }
  items.push(courant)
  return items.map((i) => i.replace(/\([^)]*\)/g, '').replace(/`/g, '').split(/\.\s/)[0]!.replace(/\s*\.$/, '').trim()).filter((i) => i !== '')
}

// Par employé (section `### <Nom>`) : `outils` = Skills + Connecteurs/MCP, `agents` = Agents.
export function extraireAttribution(md: string): Attribution {
  const resultat: Attribution = {}
  let courant: { outils: string[]; agents: string[] } | null = null
  for (const l of md.split('\n')) {
    // v1 : `### Nom — mission` ; v2 : `### 3. Nom (nouveau)`.
    const titre = /^###\s+(?:\d+\.\s+)?(.+?)(?:\s+—\s.*)?$/.exec(l)
    if (titre) {
      const emp = EMPLOYES.find((e) => normaliser(e.nom) === normaliser(titre[1]!.replace(/\s*\([^)]*\)$/, '')))
      courant = emp ? (resultat[emp.cle] = { outils: [], agents: [] }) : null
      continue
    }
    if (/^#{1,2}\s/.test(l)) {
      courant = null
      continue
    }
    const champ = /^-\s+(Skills|Agents|Connecteurs(?: et MCP)?|MCP)\s*:\s*(.*)$/.exec(l)
    if (courant && champ) courant[champ[1] === 'Agents' ? 'agents' : 'outils'].push(...elements(champ[2]!))
  }
  return resultat
}

export const liste = (items: string[]) => `[${items.map((i) => (/[:*,#[\]{}]/.test(i) ? `"${i}"` : i)).join(', ')}]`

function gabarit(e: Employe, a: Attribution[string] | undefined): string {
  const restriction = e.liberte === 'autonome' ? '' : `\n\nLiberté : ${e.liberte} (appliquée par le mod).`
  return `---
type: employe
nom: ${e.nom}
cle: ${e.cle}
alias: ${liste(e.alias)}
niveau: ${e.niveau}
${e.cle === 'createur' ? 'manager: Marketeur\n' : ''}mission: "${e.mission}"
specialite: "${e.specialite}"
liberte: ${e.liberte}
mots_cles: ${liste(e.motsCles)}
outils: ${liste(a?.outils ?? [])}
agents: ${liste(a?.agents ?? [])}
emprunts: ${liste(EMPRUNTS_PAR_DEFAUT[e.cle] ?? [])}
interventions: 0
derniere: ""
---

# ${e.nom}

## Fiche
${e.nom} : ${e.mission}.${restriction}

Comment il travaille, ce qu'il ne fait jamais : à compléter.

## Règles apprises
- (ajoutées quand Antoine valide une correction)

## Journal
<!-- equipe:journal -->
`
}

// Compléments validés par Antoine (7/12/2026), absents de la note v2 ; un motif qui ne correspond à rien (plugin non installé) est sans effet.
export const COMPLEMENTS: Record<string, string[]> = {
  cm: ['ig-*', 'x-*'],
  veilleur: ['firecrawl-*'],
  'service-client': ['customer-support:*', 'churn-prevention'],
  analyste: ['analytics'],
  enqueteur: ['customer-research'],
  marketeur: ['launch'],
  conseiller: ['pricing', 'cfo-advisor'],
}

export function avecComplements(par: Attribution): Attribution {
  const r: Attribution = { ...par }
  for (const [cle, ajout] of Object.entries(COMPLEMENTS)) {
    const a = r[cle] ?? { outils: [], agents: [] }
    r[cle] = { ...a, outils: [...a.outils, ...ajout.filter((x) => !a.outils.includes(x))] }
  }
  return r
}

// Emprunts proposés (lecture seule, outils d'un autre employé) : le Builder lit les maquettes Figma du Créateur, le Relecteur les compare, Marketeur et Conseiller lisent les rapports de l'Analyste, le Community manager lit les fichiers Drive de la Plume.
export const EMPRUNTS_PAR_DEFAUT: Record<string, string[]> = {
  builder: ['mcp__claude_ai_Figma__get_*'],
  relecteur: ['mcp__claude_ai_Figma__get_screenshot'],
  marketeur: ['mcp__analytics-mcp__run_report'],
  conseiller: ['mcp__analytics-mcp__run_report'],
  cm: ['mcp__claude_ai_Google_Drive__read_file_content'],
}

// Crée les notes manquantes ; n'écrase jamais une note existante (quelle que soit sa forme NFC/NFD).
export async function creerFiches(fs: Fs, vault: string, attribution: string): Promise<{ crees: string[]; ignores: string[] }> {
  const par = avecComplements(extraireAttribution(attribution))
  const crees: string[] = []
  const ignores: string[] = []
  for (const e of EMPLOYES) {
    if ((await trouver(fs, vault, e.nom)) !== null) ignores.push(e.nom)
    else if (await fs.write(cheminFiche(vault, e.nom), gabarit(e, par[e.cle]))) crees.push(e.nom)
  }
  return { crees, ignores }
}

// Remplace seulement les lignes `outils:` et `agents:` du frontmatter ; null si l'une manque (rien n'est inventé).
// `emprunts` : ligne ajoutée après `agents:` si elle manque, jamais remplacée (c'est un réglage de la personne).
export function remplacerOutilsAgents(md: string, a: { outils: string[]; agents: string[] }, emprunts: string[] = []): string | null {
  const fin = md.indexOf('\n---', 4)
  if (!md.startsWith('---\n') || fin === -1) return null
  const [entete, suite] = [md.slice(0, fin), md.slice(fin)]
  // Une propriété = sa clé et, en liste « bloc » (éditeur d'Obsidian), les lignes `  - x` qui la suivent.
  const bloc = (cle: string) => new RegExp(`^${cle}:[^\\n]*(?:\\n(?:[ \\t]+[^\\n]*|-[ \\t][^\\n]*))*`, 'm')
  if (!bloc('outils').test(entete) || !bloc('agents').test(entete)) return null
  const ajout = emprunts.length > 0 && !/^emprunts:/m.test(entete) ? `\nemprunts: ${liste(emprunts)}` : ''
  return entete.replace(bloc('outils'), () => `outils: ${liste(a.outils)}`).replace(bloc('agents'), () => `agents: ${liste(a.agents)}${ajout}`) + suite
}

// Met à jour `outils` et `agents` des notes existantes, écriture conditionnelle (le journal s'écrit en parallèle).
export async function majOutilsAgents(fs: Fs, vault: string, attribution: string): Promise<{ maj: string[]; inchanges: string[]; echecs: string[] }> {
  const par = avecComplements(extraireAttribution(attribution))
  const r = { maj: [] as string[], inchanges: [] as string[], echecs: [] as string[] }
  for (const e of EMPLOYES) {
    const note = await trouver(fs, vault, e.nom)
    const a = par[e.cle]
    if (note === null || !a) continue
    const neuf = remplacerOutilsAgents(note.md, a, EMPRUNTS_PAR_DEFAUT[e.cle])
    if (neuf === null) r.echecs.push(e.nom)
    else if (neuf === note.md) r.inchanges.push(e.nom)
    else if (await fs.writeIf(note.chemin, neuf, await fs.version(note.chemin))) r.maj.push(e.nom)
    else r.echecs.push(e.nom)
  }
  return r
}
