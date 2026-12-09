import type { Liberte, Niveau } from './fiche'

export interface Employe {
  cle: string
  nom: string
  alias: string[]
  niveau: Niveau
  mission: string
  // Trois mots pour l'annuaire du réveil ; défaut du champ `specialite` de la fiche.
  specialite: string
  liberte: Liberte
  motsCles: string[]
}

export const EMPLOYES: ReadonlyArray<Employe> = [
  { cle: 'chef', nom: "Chef d'orchestre", alias: ['chef', "chef d'orchestre"], niveau: 'manager', liberte: 'autonome', mission: 'priorités, plan, garde-fous', specialite: 'priorités, plan, garde-fous', motsCles: ['priorité', 'priorités', 'roadmap', 'backlog', 'organiser', 'plan du jour', 'planning'] },
  { cle: 'conseiller', nom: 'Conseiller', alias: [], niveau: 'manager', liberte: 'autonome', mission: 'stratégie, marché, modèle éco ; alimente le visionnaire sans décider', specialite: 'stratégie, marché, prix', motsCles: ['stratégie', 'marché', 'concurrent', 'modèle économique', 'positionnement', 'pricing', 'business plan'] },
  { cle: 'marketeur', nom: 'Marketeur', alias: ['marketing'], niveau: 'manager', liberte: 'autonome', mission: "public, canal, format ; adapte la Plume pour le Community manager", specialite: 'audience, canaux, campagnes', motsCles: ['audience', 'canal', 'public cible', 'campagne', 'newsletter', 'seo', 'acquisition'] },
  { cle: 'relecteur', nom: 'Relecteur', alias: ['relecture', 'reviewer'], niveau: 'manager', liberte: 'autonome', mission: 'contrôle avant livraison ; PR avec preuves ; notation de design 0-10', specialite: 'revue, qualité, preuves', motsCles: ['relecture', 'relire', 'revue', 'pull request', 'livraison', 'contrôle qualité'] },
  { cle: 'builder', nom: 'Builder', alias: ['dev'], niveau: 'technicien', liberte: 'autonome', mission: 'code, sites, déploiement, sécurité', specialite: 'code, sites, déploiement', motsCles: ['bug', 'code', 'déploiement', 'deploy', 'build', 'refactor', 'typescript', 'api', 'sécurité'] },
  { cle: 'createur', nom: 'Créateur', alias: ['créa'], niveau: 'technicien', liberte: 'autonome', mission: "s'inspire de tout visuellement et le transforme en rendu", specialite: 'visuels, design, vidéo', motsCles: ['maquette', 'visuel', 'design', 'vidéo', 'image', 'logo', 'carrousel', 'inspiration', 'rendu', 'animation'] },
  { cle: 'plume', nom: 'Plume', alias: ['rédacteur'], niveau: 'technicien', liberte: 'autonome', mission: 'textes, pages, Playbook, documents', specialite: 'textes, pages, docs', motsCles: ['texte', 'article', 'rédige', 'rédiger', 'rédaction', 'chapitre', 'playbook', 'document'] },
  { cle: 'cm', nom: 'Community manager', alias: ['community manager', 'community'], niveau: 'technicien', liberte: 'demande-d-abord', mission: 'déploie sur les réseaux, programme, répond', specialite: 'réseaux, posts, réponses', motsCles: ['publier', 'publication', 'programmer', 'post', 'réseaux sociaux', 'instagram', 'tiktok', 'linkedin', 'buffer'] },
  { cle: 'veilleur', nom: 'Veilleur', alias: ['veille'], niveau: 'technicien', liberte: 'demande-d-abord', mission: 'veille, scraping, données publiques, veille outils mensuelle', specialite: 'veille, scraping, sources', motsCles: ['veille', 'scraping', 'scraper', 'données publiques', 'collecter', 'surveiller'] },
  { cle: 'maintenance', nom: 'Maintenance', alias: ['maint'], niveau: 'technicien', liberte: 'autonome', mission: 'santé du Mac et de la stack ; avertit avant commande destructrice', specialite: 'Mac, stack, entretien', motsCles: ['mac', 'disque', 'mise à jour', 'launchd', 'santé', 'nettoyage', 'brew', 'cron'] },
  { cle: 'enqueteur', nom: 'Enquêteur', alias: [], niveau: 'technicien', liberte: 'demande-d-abord', mission: "recherche utilisateur : entretiens, sondages, synthèse ; l'envoi d'un sondage demande ton accord", specialite: 'entretiens, sondages, synthèse', motsCles: ['entretien', 'interview', 'sondage', 'questionnaire', 'verbatim', 'persona', 'recherche utilisateur'] },
  { cle: 'analyste', nom: 'Analyste', alias: [], niveau: 'technicien', liberte: 'demande-d-abord', mission: 'métriques, analytics, rapports chiffrés ; lit, ne modifie rien', specialite: 'métriques, analytics, rapports', motsCles: ['métrique', 'métriques', 'kpi', 'analytics', 'trafic', 'conversion', 'tableau de bord', 'posthog', 'rapport'] },
  { cle: 'service-client', nom: 'Service client', alias: ['sav', 'support'], niveau: 'technicien', liberte: 'demande-d-abord', mission: 'tickets, avis, boîte mail clients ; toute réponse envoyée demande ton accord', specialite: 'tickets, avis, SAV', motsCles: ['ticket', 'avis client', 'réclamation', 'sav', 'support client', 'réputation', 'boîte mail'] },
]

export const COMBINAISONS: ReadonlyArray<{ id: string; nom: string; recommandee: boolean; maillons: string[] }> = [
  { id: '1', nom: 'Fermer la boucle (lundi)', recommandee: true, maillons: ['chef', 'relecteur', 'toi', 'builder'] },
  { id: '2', nom: 'Du fichier au client', recommandee: true, maillons: ['veilleur', 'marketeur', 'plume', 'toi', 'veilleur', 'conseiller'] },
  { id: '3', nom: 'Dernier kilomètre', recommandee: true, maillons: ['relecteur', 'toi', 'builder', 'cm'] },
  { id: '4', nom: "Cimetière d'idées (mensuel)", recommandee: false, maillons: ['chef', 'conseiller', 'toi'] },
  { id: '5', nom: 'Garde-fou outils', recommandee: false, maillons: ['conseiller', 'toi'] },
  { id: '6', nom: 'Nuit productive', recommandee: false, maillons: ['chef', 'builder', 'relecteur'] },
  { id: '7', nom: 'Contenu → réseaux', recommandee: false, maillons: ['marketeur', 'plume', 'createur', 'cm', 'veilleur'] },
  { id: '8', nom: 'Refonte prospect', recommandee: false, maillons: ['veilleur', 'createur', 'builder', 'relecteur', 'plume'] },
  { id: '9', nom: 'Santé du système (matin)', recommandee: false, maillons: ['maintenance', 'chef'] },
  { id: '10', nom: 'Veille outils (mensuel)', recommandee: false, maillons: ['veilleur', 'conseiller', 'toi', 'maintenance'] },
]

export const normaliser = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().normalize('NFC')

// Noms reconnus (clé, nom, alias normalisés), les plus longs d'abord : « community manager » avant « community ».
const NOMS: ReadonlyArray<{ cle: string; nom: string }> = EMPLOYES.flatMap((e) =>
  [e.cle, e.nom, ...e.alias].map((n) => ({ cle: e.cle, nom: normaliser(n) })),
).sort((a, b) => b.nom.length - a.nom.length)

export const resoudreNom = (texte: string): string | null => {
  const n = normaliser(texte.trim())
  return NOMS.find((x) => x.nom === n)?.cle ?? null
}

// `@nom` en tout début de message seulement ; le nom doit se terminer net (fin ou non-lettre).
export function lireArobase(message: string): { cle: string; reste: string } | null {
  if (!message.startsWith('@')) return null
  const apres = message.slice(1)
  const norm = normaliser(apres)
  const trouve = NOMS.find((x) => norm.startsWith(x.nom) && !/[\p{L}\p{N}]/u.test(norm.charAt(x.nom.length)))
  if (!trouve) return null
  // Reporte la longueur normalisée sur le texte d'origine (l'accent peut changer la longueur).
  let i = 0
  let n = 0
  for (const c of apres) {
    if (n >= trouve.nom.length) break
    n += normaliser(c).length
    i += c.length
  }
  return { cle: trouve.cle, reste: apres.slice(i).trim() }
}

// Ordre = priorité : `impeccable-finish-reviewer` (Créateur) avant `.*reviewer` ; `.*reviewer` avant `everything-claude-code:.*`. Source : note « attribution des outils v2 ».
const AGENTS: ReadonlyArray<[RegExp, string]> = [
  [/^impeccable-(asset-producer|documenter|manual-edit-applier|finish-reviewer)$/, 'createur'],
  [/^(quality-reviewer|reality checker|evidence collector|.*reviewer)$/, 'relecteur'],
  [/^(dev-builder|security-auditor|plan|explore|everything-claude-code:.*|vercel:.*)$/, 'builder'],
  [/^(content-builder|content creator|document generator)$/, 'plume'],
  [/^(ui designer|whimsy injector)$/, 'createur'],
  [/^(ux researcher|research synthesist)$/, 'enqueteur'],
  [/^(business strategist|executive summary generator)$/, 'conseiller'],
  [/^chief of staff$/, 'chef'],
  [/^(seo specialist|ai citation strategist|aeo foundations architect|brand guardian)$/, 'marketeur'],
  [/^web-fetch$/, 'veilleur'],
  [/^(statusline-setup|claude-code-guide)$/, 'maintenance'],
]

export const employePourAgent = (subagentType: string): string | null => {
  const t = subagentType.trim().toLowerCase()
  return AGENTS.find(([re]) => re.test(t))?.[1] ?? null
}
