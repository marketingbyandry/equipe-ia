# equipe-ia

Mod Claude Code « Équipe » : un panneau latéral qui liste les 13 employés IA spécialisés d'Antoine (Chef d'orchestre, Conseiller, Marketeur, Relecteur, Builder, Créateur, Plume, Community manager, Veilleur, Maintenance, Enquêteur, Analyste, Service client) avec leurs outils. Dans n'importe quelle session, un clic ou `@nom` « réveille » un employé : sa fiche, ses règles et ses 5 dernières interventions sont réinjectées, et le travail lui est attribué durablement dans son journal Obsidian.

Les notes `Agents HQ/Équipe/<Employé>.md` du vault sont la seule source de vérité. Le mod n'appelle aucun modèle.

## Installation

```
/plugin marketplace add marketingbyandry/equipe-ia
/plugin install equipe-ia@equipe-ia
```

Test local : `claude --plugin-dir <dossier du dépôt>`. Option `vault` (défaut `~/Documents/Obsidian Vault`).

Première fois : `npx tsx scripts/creer-fiches.ts` crée les 13 notes depuis `Agents HQ/Projets/Équipe IA — attribution des outils v2 2026-12-07.md` (`--dry` pour simuler, jamais d'écrasement d'une note existante). `--maj` remplace en plus, dans les notes existantes, les seules lignes `outils:` et `agents:` du frontmatter (écriture conditionnelle ; le journal n'est jamais touché). Les compléments validés (skills `ig-*`, `x-*`, `firecrawl-*`, `customer-support:*`, `launch`, `pricing`…) sont dans `COMPLEMENTS` de `src/creer-fiches.ts` ; un motif sans skill installé est sans effet.

## Usage

- `/equipe` ouvre ou ferme le panneau (onglets Employés et Combinaisons). Clic sur un employé : il devient titulaire ; clic sur le titulaire : « Libérer ».
- `@createur fais X`, `@cm …`, `@chef …` en tout début de message : réveille l'employé (clé, nom ou alias, accents ignorés) puis transmet le reste.
- Le mod propose un employé (bande au-dessus de la saisie) quand un message contient au moins 2 de ses mots-clés ; il ne change jamais de titulaire sans clic ou `@nom`.
- Le titulaire apparaît dans la barre d'état (`◆ Nom`). Les commits simples reçoivent `--trailer "Employé: <nom>"`.
- Journal automatique : une ligne datée à la fin de la session, au changement de titulaire (avec « passation → »), et à chaque délégation à un sous-agent.
- Enquêteur et Service client (demande-d-abord) et Analyste (lecture seule) ont leur ligne dans la table des libertés. Les employés demande-d-abord ne peuvent pas **envoyer** sans accord : Gmail `send_message`, `reply`, `forward`, HubSpot `manage_marketing_email`, et tout outil MCP d'envoi de sondage ou de campagne (les brouillons `create_draft` et les lectures restent permis). Même mécanisme que la publication, avec ses propres mots : refus noté, puis un message qui commence par « ok envoie » (ou le bouton « Autoriser un envoi ») autorise un seul appel de ce couple (employé, outil), pour le tour. « ok publie » n'autorise pas un envoi, ni l'inverse.
- Community manager : toute publication est refusée jusqu'à ton accord. L'accord est ciblé : le refus est noté (employé, outil), puis un message qui **commence par** « ok publie » (ou le bouton « Autoriser une publication » du panneau) autorise un seul appel de ce couple, pour le tour en cours. Sans refus préalable, « ok publie » n'ouvre rien ; un autre message entre-temps périme le refus. Veilleur : lecture seule en liste blanche (voir plus bas). Maintenance : avertissement avant une commande destructrice.
- Outil MCP d'un autre employé, c'est-à-dire hors de la boîte de référence (celle du titulaire, ou du Chef d'orchestre sans titulaire : socle, fiche, emprunts), quel que soit le mode de filtrage :
  - publier, envoyer ou dépenser (ElevenLabs, Arcads, Raylight hors lecture) attend ton accord. Même accord ciblé : refus noté, puis « ok publie » en tête de message (« ok envoie » pour un envoi), un seul appel ;
  - détruire (`delete`, `remove`, `trash`, `destroy`, `purge`) ou écrire (même critère que les emprunts : `create`, `update`, `manage`, `exec`…) affiche un avertissement, sans bloquer ;
  - lire reste libre. S'authentifier (`authenticate`, `complete_authentication`) n'est ni publier ni dépenser. Un employé appelé par `demander_a` n'y passe pas : ses outils viennent de son type.

## Mode Auto

Interrupteur « Auto : oui/non » dans `/equipe` (défaut : non, retenu entre les sessions ; la barre d'état affiche `◆ Nom · auto`, ou `· auto (pause)` quand il est suspendu). Quand il est oui, le mod change de titulaire tout seul, à partir de la compréhension de ta demande :

- Haiku (`claude-haiku-5-5`, via `$.model.complete`, 2,5 s) reçoit la mission de chaque employé, le titulaire, ton message précédent et le message actuel, et répond en JSON `{cle, confiance, raison}` ;
- bascule si la confiance est haute et que l'employé diffère du titulaire ; une bascule est possible à chaque message (pas d'espacement), seul le retour vers l'ancien titulaire est refusé au message qui suit une bascule (`@nom` reste possible) ;
- jamais vers le Community manager ni un employé à liberté `demande-d-abord`, d'après la table du mod et non le frontmatter d'une fiche (la bande propose alors, comme avant) ;
- un choix manuel (`@nom` ou clic) qui remplace un titulaire déjà présent suspend l'Auto pour la session ; le premier choix de la session en est le point de départ. Sans titulaire, Haiku est quand même appelé (titulaire « aucun ») et réveille l'employé choisi (toast sans « @ancien pour revenir »), sans secours par mots-clés : la bande de suggestion suffit. Pendant une combinaison, rien ne bascule ; un `@nom` dans le même message gagne toujours.

Secours (avec un titulaire seulement) : si Haiku échoue (réponse invalide, clé inconnue, délai), l'ancienne règle par mots-clés s'applique (au moins 3 mots-clés, 2 de plus que le titulaire, une bascule tous les 3 messages ; égalité départagée par Haiku, sinon pas de bascule). Le message part toujours, quoi qu'il arrive. Ton message précédent, envoyé à Haiku comme contexte, est gardé dans le store pour la session et effacé à sa fin.

Une bascule suit le chemin du clic : ligne de journal du sortant (passation), puis réveil de l'entrant, puis toast « ↪ Nom prend la main · raison · @ancien pour revenir ».

## Filtrage et sous-agents dédiés (0.5.0)

Pour réduire les tokens, la session principale range ce qu'elle montre au modèle autour du socle commun et de la boîte du titulaire (note d'attribution v2 : un outil, un propriétaire). Au réveil, le mod calcule socle ∪ (`outils`, `agents` et emprunts valides de la fiche).

- **Trois modes**, interrupteur « Filtrage : priorité / strict / non » dans `/equipe` : un clic passe au mode suivant, retenu dans le store. Un ancien réglage `true` vaut priorité, `false` vaut non. `EQUIPE_FILTRAGE=priorite|strict|non` force le mode pour un processus ; `1` vaut strict (l'ancien « oui » des bancs d'essai) et `0` vaut non.
  - **priorité (défaut)** : la boîte ordonne, elle ne cache rien d'appelable. Tous les agents et tous les outils MCP restent offerts. Seules la liste des skills (attachement `skill_listing`, avec un pied qui renvoie vers `trouve`) et les instructions des serveurs MCP (`mcp_instructions_delta`) sont réduites à la liste ; la section « Boîte à outils » du Réveil reste la liste à utiliser en priorité.
  - **strict** : l'ancien filtrage (0.5.0 à 0.6.1). En plus, `tool.offer` (outils MCP seulement, les natifs sont toujours offerts) et `agent.offer` cachent ce qui est hors liste ; un outil caché est aussi refusé à l'appel. Une chose change par rapport à avant : la garde « outil MCP d'un autre employé » (voir Usage) s'y applique aussi. Par exemple, après `@cm` puis `@builder`, Buffer reste offert par l'union des boîtes, mais le Builder attend « ok publie ».
  - **non** : rien n'est réduit.
- Pourquoi priorité par défaut : un skill absent de la liste se charge par son nom exact, alors qu'un agent ou un outil MCP caché est injoignable (Buffer depuis une session sans le Community manager le 11/12, `dev-builder` disparu après une reprise le 12/12). Et en session neuve, strict n'allégeait pas le premier envoi : le moteur y met les listes entières d'agents et d'outils MCP, puis ajoute un avis de retrait qui nomme chaque type et chaque outil retiré (5,4 à 6,3 k tokens, mesuré sur 8 sessions du 10 au 12/12). Poids des listes par mode et par boîte : `bun run bancs/demarrage/mesure.ts` (voir l'en-tête du script).
- **Filtrage progressif (0.6.0).** Premier message sans titulaire (ni `@nom` ni bascule Auto) : socle ∪ boîte du Chef d'orchestre. Ensuite la liste s'élargit : chaque employé réveillé ajoute sa boîte, rien n'est retiré tant que le processus vit (un changement agit au prochain envoi). La compaction et l'interrupteur repartent du seul titulaire, une reprise aussi (`claude --resume`, `claude -c`) : la liste n'est pas gardée avec la conversation, `restaurer` la refait pour le seul titulaire restauré. En priorité, cela ne touche plus que les skills et les instructions MCP.
- **Réserve atteignable : skill `equipe-ia:trouve`** (dans le socle). Il cherche dans `~/.claude/equipe-ia/catalogue.md` (chaque skill et commande installés, description mot pour mot, chemin, rangés par employé) puis charge le skill retenu, même hors de la boîte. Régénérer le catalogue après une installation : `python3 -I scripts/catalogue.py`.
- Motifs : `nom`, `prefix:*`, `mcp__x__*` ; un nom sans `:` vaut aussi `<plugin>:<nom>`. Un libellé de connecteur (Fireflies, Zoho Desk, Slack…) désigne le serveur du même nom ; les libellés plus longs sont dans la table `LIBELLES` de `src/filtrage.ts` (Gmail en lecture, HubSpot CRM, Notion pages…). Un libellé inconnu n'ouvre rien : à ajouter dans la table. Le type `general-purpose` reste offert (socle).
- Le socle commun comprend aussi l'agent `quality-reviewer` (la relecture avant livraison reste possible quel que soit le titulaire) et les skills `superpowers:systematic-debugging` et `superpowers:requesting-code-review`.
- La section de réveil porte une ligne « Annuaire » : les 13 clés et leur spécialité (champ `specialite` de chaque fiche, 3 mots, coupé à 30 caractères ; défaut du registre), environ 210 tokens mesurés, jamais tronquée et la consigne `demander_a(clé, …)` pour tout outil d'un autre employé.
- Types « légers » : le type `equipe-ia:plume` (et ses variantes de plancher) part des outils de `content-builder` (Read, Write, Edit, WebSearch, WebFetch, plus `Artifact` s'il est listé) et n'ajoute que les MCP de sa fiche effectivement connectés (Drive, Notion, Claude Docs), sans le socle MCP : démarrage visé autour de 9 500 tokens au lieu d'environ 20 000. La liste est `NATIFS_LEGERS` dans `src/commande.ts`, les autres employés gardent tous leurs natifs ; `content-builder` reste rattaché à la Plume dans la table des agents.
- Chaque employé a un type d'agent `equipe-ia:<clé>` (section de réveil + consignes, outils natifs + MCP de sa boîte, sans CLAUDE.md), caché du modèle, avec une variante par plancher de liberté de l'appelant (`equipe-ia:<clé>-demande-d-abord`, `-lecture-seule`) enregistrée au démarrage : l'invite affiche la bonne liberté dès le premier appel. `demander_a` réenregistre la variante utile (fiche et outils à jour) puis la lance, au lieu de `general-purpose` ; le moteur n'applique un réenregistrement qu'au tour suivant, donc une fiche modifiée en cours de session n'agit qu'à l'appel d'après (la garde de liberté, elle, s'applique toujours).
- Mesure : `npx tsx scripts/mesurer-tokens.ts` donne la médiane des tokens du premier appel (input + cache_creation + cache_read) par type d'agent, lue dans `~/.claude/projects/*/*/subagents/`. Référence au 07/12/2026 : `general-purpose` 61 553 (216 sous-agents), `dev-builder` 9 606, `quality-reviewer` 9 360 (types dédiés avec leur propre invite).

## Partager un outil entre employés

Propriété de fiche `emprunts: [...]` (noms exacts ou motifs `mcp__x__get_*`) : outils MCP d'autres employés que l'employé utilise directement, sans `demander_a`. Seuls les outils MCP se prêtent ; un skill (`vercel:deploy`, `ig-*`) ou un agent s'obtient par `demander_a`.

- Modes priorité et non : tout outil MCP reste offert. Un emprunt valide entre dans la boîte : pas d'avertissement, et en priorité les instructions de son serveur apparaissent. Hors emprunt, l'outil d'un autre employé suit la garde décrite dans Usage (accord pour publier, envoyer ou dépenser ; avertissement pour détruire ou écrire).
- Mode strict : la liste devient socle ∪ boîte ∪ emprunts valides. Dans tous les modes, le sous-agent `equipe-ia:<clé>` reçoit ses emprunts valides dans ses outils. Seule la lecture est admise : un motif d'écriture (`graphql|sql|create|update|delete|send|publish|edit|manage|write|remove|move|generate|submit|exec`), une publication, un outil non lecture d'ElevenLabs, Arcads ou Raylight, un `*` qui ne suit pas un préfixe de lecture complet (`get_`, `list_`, `read_`, `view_`, `search_`), un libellé de connecteur ou un skill est ignoré (la casse ne contourne rien : les noms MCP y sont sensibles), avec un avertissement « Emprunts ignorés » dans le panneau. Ainsi `mcp__claude_ai_Posthog__exec`, outil fourre-tout, ne s'emprunte pas. En strict, il reste caché aux autres employés (à demander à l'Analyste par `demander_a`). En priorité et en non, il est appelable par tous, avec l'avertissement d'écriture hors boîte.
- Emprunts par défaut (`--maj` les ajoute seulement si la ligne manque, sans toucher à un réglage existant) : Builder `mcp__claude_ai_Figma__get_*`, Relecteur `…Figma__get_screenshot`, Marketeur et Conseiller `mcp__analytics-mcp__run_report`, Community manager `…Google_Drive__read_file_content`.

## Commande interne

L'employé en place, ou la session principale quand personne n'est en place, peut demander un rendu à un autre employé avec l'outil `demander_a(employe, demande, contexte?)` (par exemple le Builder demande la palette et le logo au Créateur). L'appelé travaille dans un sous-agent de type `equipe-ia:<clé>` dont l'invite système porte sa section de réveil (fiche, règles, outils, agents préférés), la demande étant le premier message ; son rendu revient comme résultat de l'outil s'il est prêt en 5 secondes (limite de temps d'un hook d'outil) ; sinon l'outil le dit et le rendu arrive ensuite dans le fil, par la notification du sous-agent, et la ligne de journal s'écrit alors. L'employé en place ne change pas.

- Toast au départ : « ↪ Demandeur demande à Appelé : demande ». Pendant le travail, `/equipe` affiche « en cours : Appelé → pour Demandeur ».
- Journal de l'appelé : « date · projet · rendu pour Demandeur : demande · livrables », et son compteur d'interventions augmente.
- Garde-fous : un seul niveau (`demander_a` est refusé dans le sous-agent), 3 appels au plus par message d'Antoine, pas d'appel à soi-même, clé inconnue refusée. Sans titulaire, la session principale appelle, notée Antoine (journal, toast) ; l'appelé garde sa liberté et ses garde-fous.
- La liberté du sous-agent est la plus stricte entre l'appelant (celle qu'il avait au lancement), l'appelé (table) et la note de l'appelé : un Veilleur ne contourne pas sa lecture seule en déléguant au Builder. Dans ce sous-agent, la publication et tout outil non lecture des serveurs ElevenLabs, Arcads et Raylight (un nom qui contient `get_`, `list_`, `search`, `view_`, `probe`, `show_` ou `read_` est en lecture) demandent l'accord d'Antoine (même accord ciblé, un seul appel) ; l'outil `Agent` y est refusé. Pendant un appel, un sous-agent qu'on ne relie ni à l'appel ni à l'outil Agent est refusé. Ceux que le modèle lance avec l'outil Agent (Explore, dev-builder…) restent permis, sous la liberté du titulaire. Passent aussi les agents lancés par Antoine, les forks de la session principale, les teammates et les sous-agents que ces agents lancent à leur tour (les petits-enfants d'un Explore). Sans titulaire, rien n'est contrôlé pour ces agents, pendant un appel comme hors appel ; mais dès le premier appel, avec ou sans titulaire, une liste des agents illisible les fait refuser par prudence. Les agents de Workflow et les forks propres au moteur (compaction, mémoire) n'apparaissent pas dans la liste des agents : ils restent refusés pendant un appel. Un sous-agent lancé depuis un appelé (skill en fork) n'a aucune action permise, que l'appel soit en cours, fini ou expiré. Si un appelé dépasse le délai, tout lui est refusé tant qu'il vit.
- Si l'appelé ne rend rien en 10 minutes (ou si le tour est interrompu), la ligne « en cours » disparaît, le mod tente d'arrêter le sous-agent (`TaskStop`, au mieux) et tout lui est refusé tant qu'il vit.
- Les refus nomment le cas (« Publication » ou « Dépense de crédits (ElevenLabs/Arcads) ») et disent comment autoriser (« ok publie » en tête de message, un seul appel).
- Chaque section de réveil rappelle l'outil à l'employé.

## Limites (v1)

- Au milieu d'une conversation, la section de réveil est jointe au premier message qui suit le réveil ; elle est aussi ajoutée au prompt système à chaque composition, relue dans la note (une nouvelle ligne de journal du titulaire peut donc modifier ce prompt).
- Un commit composé (`&&`, `;`, heredoc…) ne reçoit pas le trailer : la consigne injectée demande au modèle de l'ajouter.
- Jarvis est affiché en lecture seule (nombre de restes ouverts). Le Chef d'orchestre et Jarvis ne proposent pas encore de réveil (v1.1).
- Spec et plan : `docs/superpowers/`.

## Sécurité (0.4.2)

- **Lecture seule = liste blanche** : `Read`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, `ToolSearch`, `Skill`, `demander_a`, `Agent` de type `Explore` ou `Plan`, et les outils MCP dont le nom (après le dernier `__`) contient `get_`, `list_`, `search`, `read_`, `fetch`, `view_` ou `query` sans verbe d'écriture (`create`, `update`, `delete`, `send`, `publish`, `edit`…). Bash : seulement `ls`, `cat`, `head`, `tail`, `grep`, `wc`, `pwd`, `echo`, `which`, `stat`, `du`, `df`, `diff`, `find` (sans `-exec`/`-delete`) et `git log/status/diff/show…`, reliés par `&& || ; |`, sans redirection, `$`, backtick ni retour à la ligne. Tout le reste est refusé. Les noms contenant `graphql` ou `sql` sont refusés (ils peuvent porter une écriture). Les tirets valent des soulignés (`notion-search`, `list-items`).
- **File du journal** : une ligne en échec est abandonnée après 5 essais ou 30 jours, et la file garde les 200 entrées les plus récentes.
- `titulaires` et `autoSession` s'écrivent en lecture-écriture conditionnelle (`ifVersion`) comme la file.
