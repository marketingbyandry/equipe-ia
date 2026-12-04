export type Combo = { id: string; index: number }
export type DepuisReveil = { premierMessage: string | null; fait: string | null; prs: string[] }
export type Rendu = { appele: string; demandeur: string; courte: string; heure: string; issue: 'livré' | 'pas rendu à temps' | 'interrompu'; texte: string | null; note: string | null }

declare module 'claude-code' {
  interface PluginState {
    'equipe-ia': {
      // Clé de l'employé titulaire de la session (null : aucun).
      titulaire: string | null
      combo: Shaped<Combo | null>
      // Employés dont la suggestion est masquée jusqu'à la fin de la session.
      ignores: Shaped<string[]>
      // Une publication autorisée, consommée par le premier appel qui la porte.
      autorisationPublication: boolean
      // Employé proposé par la bande (null : aucune).
      suggestion: string | null
      // La bande propose « Passer à <suivant> ».
      passage: boolean
      depuisReveil: Shaped<DepuisReveil>
      // La section de réveil n'a pas encore été montrée au modèle dans cette conversation.
      contextePending: boolean
      // Section de réveil et liberté en vigueur, figées au réveil, à la restauration et au compactage.
      section: string | null
      liberte: string | null
      panneauOuvert: boolean
      // Onglet du panneau : 'employes' ou 'combinaisons'.
      onglet: string
      // Compteur incrémenté après chaque action du panneau : il force le nouveau rendu.
      rev: number
      // Commande interne : appels à demander_a depuis le dernier message d'Antoine, et lignes « en cours » du panneau.
      appelsInternes: number
      enCours: Shaped<string[]>
      // Derniers rendus terminés de la session (3 au plus, le plus récent d'abord).
      rendus: Shaped<Rendu[]>
      // Rendu affiché en entier dans le panneau (null : la liste).
      renduOuvert: Shaped<Rendu | null>
    }
  }
}
