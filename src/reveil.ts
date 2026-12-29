import { COMBINAISONS, EMPLOYES } from './equipe'
import type { Fiche } from './fiche'

export const MAX_SECTION = 6000
const LIGNES_JOURNAL = 5
const MAX_MEMO = 200

export const nomDe = (cle: string) => (cle === 'toi' ? 'Toi' : (EMPLOYES.find((e) => e.cle === cle)?.nom ?? cle))

const tronquer = (s: string, max: number) => (s.length <= max ? s : max > 1 ? s.slice(0, max - 1) + '…' : '')

export function chaine(combo: { id: string; index: number }): string {
  const c = COMBINAISONS.find((x) => x.id === combo.id)
  if (!c) return ''
  const maillons = c.maillons.map((m, i) => (i === combo.index ? `[${nomDe(m)}] (maillon courant)` : nomDe(m)))
  return `Combinaison « ${c.nom} » : ${maillons.join(' → ')}`
}

// Section de portée session : l'en-tête, les outils et les rappels ne sont jamais coupés ;
// les règles apprises le sont d'abord, la fiche en dernier.
// `annuaire` : spécialités lues dans les fiches (lireAnnuaire) ; à défaut, celles du registre.
// `memo` : ce que l'employé avait en cours avant d'avoir été remplacé ; jamais coupé, c'est la raison de son retour.
export function construireSection(f: Fiche, combo?: { id: string; index: number }, annuaire: ReadonlyArray<{ cle: string; specialite: string }> = EMPLOYES, memo: string | null = null): string {
  const entete = [
    `## Réveil : tu es ${f.nom}`,
    `Niveau : ${f.niveau}${f.manager ? ` (manager : ${f.manager})` : ''} · Liberté : ${f.liberte} · Mission : ${f.mission}`,
    'Antoine est le visionnaire : tu ne fournis jamais l\'idée, tu exécutes ton rôle.',
    ...(combo ? [chaine(combo)] : []),
  ].join('\n')
  const outils = [
    '### Boîte à outils',
    `Outils : ${f.outils.join(', ') || '(aucun)'}`,
    `Agents : ${f.agents.join(', ') || '(aucun)'}`,
    'Utilise ces outils en priorité ; les MCP se chargent à la demande via ToolSearch ; emprunter un outil d\'un autre employé est permis, dis-le.',
  ].join('\n')
  const ligneAnnuaire = `Annuaire, via demander_a(clé, …) : ${annuaire.map((e) => `${e.cle}: ${e.specialite}`).join('; ')}`
  const rappels = [
    '### Rappels',
    '- Termine par une ligne `bilan::`.',
    `- Préfixe les \`reste::\` par \`[${f.nom}]\`.`,
    `- Ajoute \`Employé: ${f.nom}\` aux commits composés (les commits simples reçoivent le trailer automatiquement).`,
    "- Si un rendu d'un autre employé te manque, appelle demander_a(employe, demande) puis finalise toi-même.",
  ].join('\n')
  const journal = f.journal.length > 0 ? `### Dernières interventions\n${f.journal.slice(0, LIGNES_JOURNAL).join('\n')}` : ''
  const blocMemo = memo ? `### Mémo\nTu avais en cours : ${tronquer(memo, MAX_MEMO)}` : ''

  const fixe = [entete, outils, ligneAnnuaire, rappels, blocMemo, journal].filter(Boolean).join('\n\n')
  // 2 sauts de ligne + titre par section variable : on réserve la place avant de répartir.
  let reste = MAX_SECTION - fixe.length
  const bloc = (titre: string, texte: string) => {
    const t = tronquer(texte, reste - titre.length - 3)
    if (t === '') return ''
    reste -= titre.length + t.length + 3
    return `${titre}\n${t}`
  }
  const fiche = f.fiche ? bloc('### Fiche', f.fiche) : ''
  const regles = f.regles ? bloc('### Règles apprises', f.regles) : ''
  return [entete, outils, ligneAnnuaire, rappels, blocMemo, fiche, regles, journal].filter(Boolean).join('\n\n')
}
