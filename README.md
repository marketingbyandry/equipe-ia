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

Interrupteur « Auto : oui/non » dans `/equipe` (défaut : non, retenu entre les sessions ; la barre d'état affiche `◆ Nom · auto`, ou `· auto (pause)` quand il est suspendu). Quand il est oui, le mod change de titulaire tout seul, à partir de la compréhension de ta demande :

- Haiku (`claude-haiku-5-5`, via `$.model.complete`, 2,5 s) reçoit la mission de chaque employé, le titulaire, ton message précédent et le message actuel, et répond en JSON `{cle, confiance, raison}` ;
- bascule si la confiance est haute et que l'employé diffère du titulaire ; une bascule est possible à chaque message (pas d'espacement), seul le retour vers l'ancien titulaire est refusé au message qui suit une bascule (`@nom` reste possible) ;
- jamais vers le Community manager ni un employé à liberté `demande-d-abord`, d'après la table du mod et non le frontmatter d'une fiche (la bande propose alors, comme avant) ;
- un choix manuel (`@nom` ou clic) qui remplace un titulaire déjà présent suspend l'Auto pour la session ; le premier choix de la session en est le point de départ. Sans titulaire, Haiku est quand même appelé (titulaire « aucun ») et réveille l'employé choisi (toast sans « @ancien pour revenir »), sans secours par mots-clés : la bande de suggestion suffit. Pendant une combinaison, rien ne bascule ; un `@nom` dans le même message gagne toujours.

Secours (avec un titulaire seulement) : si Haiku échoue (réponse invalide, clé inconnue, délai), l'ancienne règle par mots-clés s'applique (au moins 3 mots-clés, 2 de plus que le titulaire, une bascule tous les 3 messages ; égalité départagée par Haiku, sinon pas de bascule). Le message part toujours, quoi qu'il arrive. Ton message précédent, envoyé à Haiku comme contexte, est gardé dans le store pour la session et effacé à sa fin.

Une bascule suit le chemin du clic : ligne de journal du sortant (passation), puis réveil de l'entrant, puis toast « ↪ Nom prend la main · raison · @ancien pour revenir ».

## Commande interne

L'employé en place peut demander un rendu à un autre employé avec l'outil `demander_a(employe, demande, contexte?)` (par exemple le Builder demande la palette et le logo au Créateur). L'appelé travaille dans un sous-agent qui porte sa section de réveil (fiche, règles, outils, agents préférés) plus la demande ; son rendu revient comme résultat de l'outil s'il est prêt en 5 secondes (limite de temps d'un hook d'outil) ; sinon l'outil le dit et le rendu arrive ensuite dans le fil, par la notification du sous-agent, et la ligne de journal s'écrit alors. L'employé en place ne change pas.

- Toast au départ : « ↪ Demandeur demande à Appelé : demande ». Pendant le travail, `/equipe` affiche « en cours : Appelé → pour Demandeur ».
- Trace : les 3 derniers rendus terminés de la session restent listés dans `/equipe`, sous les lignes « en cours » (« rendu 20:38 · Marketeur → pour Conseiller : demande… » ; un échec s'écrit « sans rendu 20:38 · … (pas rendu à temps) » ou « (interrompu) »). Un clic sur une ligne ouvre le texte complet du rendu, « Retour » revient à la liste (texte tronqué à 2 000 caractères, avec le chemin de la note) ; fermer le panneau revient aussi à la liste. La liste est vidée à la fin de la session (`/clear` compris), et les appels encore suivis sont arrêtés pour que rien n'arrive dans la conversation suivante.
- Barre d'état : « ◆ Titulaire · ↪ Appelé » tant qu'un appel est en cours (plusieurs appelés séparés par des virgules).
- Rendu tardif (arrivé dans le fil) : toast « ✓ Marketeur a rendu pour Conseiller » ; plusieurs rendus à moins de 3 s d'intervalle donnent un seul toast (« 2 rendus arrivés : Marketeur, Créateur »). Le message suivant d'Antoine reçoit aussi un contexte qui demande à l'employé d'annoncer l'intégration du rendu.
- Annonce imposée : la description de l'outil et la section de réveil demandent d'écrire « ↪ Je demande au <Appelé> : … » avant l'appel, puis « Rendu du <Appelé> intégré : … » en l'utilisant.
- Archive : chaque rendu livré est écrit en entier dans `Agents HQ/Équipe/Rendus/<AAAA-MM-JJ HHMM> <Appelé> pour <Demandeur>.md` (frontmatter `date`, `appele`, `demandeur`, `demande`, `issue`), sans jamais écraser une note existante (écriture refusée si la note existe, suffixe ` 2`, ` 3`…) ; rien n'est écrit si le dossier des fiches `Agents HQ/Équipe` est introuvable, et les échecs ne sont pas archivés. La ligne du journal de l'appelé contient le lien `[[…]]`.
- Journal de l'appelé : « date · projet · rendu pour Demandeur : demande · livrables », et son compteur d'interventions augmente.
- Garde-fous : un seul niveau (`demander_a` est refusé dans le sous-agent), 3 appels au plus par message d'Antoine, pas d'appel à soi-même, clé inconnue refusée, pas de demande sans employé en place.
- La liberté de l'appelé s'applique à son sous-agent (Community manager : publication refusée sans accord ; Veilleur : lecture seule). Dans ce sous-agent, la publication et tout outil non lecture des serveurs ElevenLabs, Arcads et Raylight (un nom qui contient `get_`, `list_`, `search`, `view_`, `probe`, `show_` ou `read_` est en lecture) demandent l'accord d'Antoine (« ok publie », un seul appel, valable pour le tour en cours) ; l'outil `Agent` y est refusé. Si un appelé dépasse le délai, tout lui est refusé tant qu'il vit.
- Si l'appelé ne rend rien en 10 minutes (ou si le tour est interrompu), la ligne « en cours » disparaît, le mod tente d'arrêter le sous-agent (`TaskStop`, au mieux) et tout lui est refusé tant qu'il vit.
- Les refus nomment le cas (« Publication » ou « Dépense de crédits (ElevenLabs/Arcads) ») et disent comment autoriser (« ok publie », un seul appel).
- Chaque section de réveil rappelle l'outil à l'employé.

## Limites (v1)

- Au milieu d'une conversation, la section de réveil est jointe au premier message qui suit le réveil ; elle est aussi ajoutée au prompt système à chaque composition, relue dans la note (une nouvelle ligne de journal du titulaire peut donc modifier ce prompt).
- Un commit composé (`&&`, `;`, heredoc…) ne reçoit pas le trailer : la consigne injectée demande au modèle de l'ajouter.
- Jarvis est affiché en lecture seule (nombre de restes ouverts). Le Chef d'orchestre et Jarvis ne proposent pas encore de réveil (v1.1).
- Spec et plan : `docs/superpowers/`.
