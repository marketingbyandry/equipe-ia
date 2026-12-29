export type Combo = { id: string; index: number }
export type Boite = { outils: string[]; agents: string[] }
export type Demande = { cle: string; outil: string }
export type DepuisReveil = { premierMessage: string | null; fait: string | null; prs: string[] }

declare module 'claude-code' {
  interface PluginState {
    'equipe-ia': {
      // Clé de l'employé titulaire de la session (null : aucun).
      titulaire: string | null
      combo: Shaped<Combo | null>
      // Employés dont la suggestion est masquée jusqu'à la fin de la session.
      ignores: Shaped<string[]>
      // Refus de publication ou de dépense notés depuis le dernier message d'Antoine, et accords (employé, outil) que « ok publie » en a tirés.
      refusPublication: Shaped<Demande[]>
      accordsPublication: Shaped<Demande[]>
      // Employé proposé par la bande (null : aucune).
      suggestion: string | null
      // La bande propose « Passer à <suivant> ».
      passage: boolean
      depuisReveil: Shaped<DepuisReveil>
      // Ce que chaque employé avait en cours quand on lui a pris la main, par clé : son mémo de reprise.
      memos: Shaped<Record<string, string>>
      // La section de réveil n'a pas encore été montrée au modèle dans cette conversation.
      contextePending: boolean
      // Section de réveil et liberté en vigueur, figées au réveil, à la restauration et au compactage.
      section: string | null
      liberte: string | null
      // Section de réveil portée par le dernier prompt.compose ('' : sans section ; null : pas encore composé).
      composee: string | null
      // Filtrage de la session principale : socle ∪ boîte du titulaire, figée jusqu'à la compaction (null : pas de filtre).
      filtre: Shaped<Boite | null>
      // Mode strict : tool.offer et agent.offer cachent ce qui est hors liste (en priorité, seules les listes de skills et d'instructions MCP suivent la liste).
      filtreStrict: boolean
      panneauOuvert: boolean
      // Onglet du panneau : 'employes' ou 'combinaisons'.
      onglet: string
      // Compteur incrémenté après chaque action du panneau : il force le nouveau rendu.
      rev: number
      // Commande interne : appels à demander_a depuis le dernier message d'Antoine, et lignes « en cours » du panneau.
      appelsInternes: number
      enCours: Shaped<string[]>
      // Relecture concurrente : pastille du panneau (null : aucune relecture automatique dans cette session).
      relecture: string | null
      // Relecteur automatique en vol (son id) et relectures déjà payées dans cette session : tenus par le moteur, la mémoire du mod repart à vide à chaque rechargement.
      relecteurAuto: Shaped<{ id: string | null; compte: number }>
    }
  }
}
