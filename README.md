# equipe-ia

Mod Claude Code « Équipe » : un panneau latéral qui liste les 10 employés IA spécialisés d'Antoine (Chef d'orchestre, Conseiller, Marketeur, Relecteur, Builder, Créateur, Plume, Community manager, Veilleur, Maintenance) avec leurs outils. Dans n'importe quelle session, un clic ou `@nom` « réveille » un employé : sa fiche, ses règles et ses 5 dernières interventions sont réinjectées, et le travail lui est attribué durablement dans son journal Obsidian.

Les notes `Agents HQ/Équipe/<Employé>.md` du vault sont la seule source de vérité. Le mod n'appelle aucun modèle.

## Installation

```
/plugin marketplace add marketingbyandry/equipe-ia
/plugin install equipe-ia@equipe-ia
```

Test local : `claude --plugin-dir <dossier du dépôt>`. Option `vault` (défaut `~/Documents/Obsidian Vault`).

Première fois : `npx tsx scripts/creer-fiches.ts` crée les 10 notes depuis `Agents HQ/Projets/Équipe IA — attribution des outils.md` (`--dry` pour simuler, jamais d'écrasement d'une note existante).

## Usage

- `/equipe` ouvre ou ferme le panneau (onglets Employés et Combinaisons). Clic sur un employé : il devient titulaire ; clic sur le titulaire : « Libérer ».
- `@createur fais X`, `@cm …`, `@chef …` en tout début de message : réveille l'employé (clé, nom ou alias, accents ignorés) puis transmet le reste.
- Le mod propose un employé (bande au-dessus de la saisie) quand un message contient au moins 2 de ses mots-clés ; il ne change jamais de titulaire sans clic ou `@nom`.
- Le titulaire apparaît dans la barre d'état (`◆ Nom`). Les commits simples reçoivent `--trailer "Employé: <nom>"`.
- Journal automatique : une ligne datée à la fin de la session, au changement de titulaire (avec « passation → »), et à chaque délégation à un sous-agent.
- Community manager : toute publication est refusée tant que tu n'as pas cliqué « Autoriser une publication » ou écrit « ok publie » (un seul appel). Veilleur : lecture seule. Maintenance : avertissement avant une commande destructrice.

## Mode Auto

Interrupteur « Auto : oui/non » dans `/equipe` (défaut : non, retenu entre les sessions ; la barre d'état affiche `◆ Nom · auto`). Quand il est oui, le mod change de titulaire tout seul si :

- le meilleur employé a au moins 3 mots-clés dans le message et au moins 2 de plus que le titulaire actuel ;
- la dernière bascule date d'au moins 3 messages ;
- il n'est ni Community manager ni à liberté `demande-d-abord` (la bande propose alors, comme avant) ;
- aucun `@nom` n'a été écrit à la main dans la session (il suspend l'Auto jusqu'à la fin de la session), et aucune combinaison n'est en cours.

Une bascule suit le chemin du clic : ligne de journal du sortant (passation), puis réveil de l'entrant, puis toast « ↪ Nom prend la main · @ancien pour revenir ». En cas d'égalité entre deux candidats, Haiku (`claude-haiku-5-5`, via `$.model.complete`, 2 s) choisit ; en cas d'échec, pas de bascule. Sans titulaire, l'Auto ne bascule pas.

## Limites (v1)

- Au milieu d'une conversation, la section de réveil est jointe au premier message qui suit le réveil ; elle est aussi ajoutée au prompt système à chaque composition, relue dans la note (une nouvelle ligne de journal du titulaire peut donc modifier ce prompt).
- Un commit composé (`&&`, `;`, heredoc…) ne reçoit pas le trailer : la consigne injectée demande au modèle de l'ajouter.
- Jarvis est affiché en lecture seule (nombre de restes ouverts). Le Chef d'orchestre et Jarvis ne proposent pas encore de réveil (v1.1).
- Spec et plan : `docs/superpowers/`.
