# Équipe IA — mod Claude Code « Équipe »

Date : 2026-12-02 · Cadrage validé par Antoine (« suis toutes tes recommandations et ok »).

## But

Un panneau latéral (ouvrir/fermer par `/equipe`), sur le modèle de `/lecons` du mod Mémoire de projet, qui liste les employés IA spécialisés d'Antoine avec leurs outils. Dans n'importe quelle session, un clic « réveille » un employé : il devient titulaire de la session, sa fiche et son historique sont réinjectés, et le travail lui est attribué durablement (journal), au-delà de la session.

Succès : (1) depuis n'importe quelle session, `/equipe` ouvre/ferme le panneau et un clic change le titulaire ; (2) une nouvelle session où l'on réveille le même employé reçoit sa fiche, ses règles et ses 5 dernières interventions ; (3) chaque session avec titulaire laisse une ligne datée dans le journal de l'employé, sans action manuelle ; (4) le titulaire est visible dans la barre d'état.

## Principes

- **Antoine est le visionnaire.** Aucun employé ne fournit l'idée (règle du Playbook « Fais-le avec Claude »). Trois niveaux : Visionnaire (Antoine), Manager, Technicien.
- **Pas de second annuaire ni de second cerveau.** Source de vérité : les notes Obsidian `Agents HQ/Équipe/<Employé>.md`. Le mod lit et écrit ces notes ; `$.store` ne sert qu'à l'état technique (titulaire par session, file d'écritures en échec).
- **Changement d'employé semi-automatique** : le mod propose, Antoine clique. Jamais de changement de titulaire sans clic ou `@nom` (une erreur d'interprétation attribuerait mal le travail).
- **Jarvis reste à part** (registre des restes par chantier, `~/agentic-os/employes`) : affiché en lecture seule.
- **Un seul graphe partagé** : les notes entrent dans graphify ; rien de spécifique à construire.
- YAGNI : la v1 couvre panneau, réveil, suggestion, journal, attribution, liberté. Le reste est listé en v1.1/v2.

## L'équipe (10 + Jarvis)

| Niveau | Employé | Clé | Mission | Liberté |
|---|---|---|---|---|
| Manager | Chef d'orchestre | chef | priorités, plan, garde-fous | autonome |
| Manager | Conseiller | conseiller | stratégie, marché, modèle éco ; alimente le visionnaire sans décider | autonome |
| Manager | Marketeur | marketeur | public, canal, format ; adapte la Plume pour le Community manager | autonome |
| Manager | Relecteur | relecteur | contrôle avant livraison ; PR avec preuves ; notation de design 0-10 | autonome |
| Technicien | Builder | builder | code, sites, déploiement, sécurité | autonome |
| Technicien | Créateur | createur | s'inspire de tout visuellement et le transforme en rendu | autonome |
| Technicien | Plume | plume | textes, pages, Playbook, documents | autonome |
| Technicien | Community manager | cm | déploie sur les réseaux, programme, répond | **demande-d-abord** (publication) |
| Technicien | Veilleur | veilleur | veille, scraping, données publiques, veille outils mensuelle | **lecture-seule** (jamais d'envoi) |
| Technicien | Maintenance | maintenance | santé du Mac et de la stack ; avertit avant commande destructrice | autonome |

Attribution complète des skills, plugins, agents, connecteurs et MCP : note `Agents HQ/Projets/Équipe IA — attribution des outils.md`, recopiée dans les propriétés `outils` et `agents` de chaque fiche.

## Note d'un employé — `Agents HQ/Équipe/<Employé>.md`

```markdown
---
type: employe
nom: Créateur
cle: createur
alias: [créa]
niveau: technicien          # manager | technicien
manager: Marketeur          # rattachement par défaut (facultatif)
mission: "S'inspire de tout visuellement et le transforme en rendu"
liberte: autonome           # autonome | demande-d-abord | lecture-seule
mots_cles: [maquette, visuel, design, vidéo, image, logo, carrousel, inspiration, rendu, animation]
outils: [impeccable, design-taste-frontend, "ui-ux-pro-max:*", "hyperframes:*", Savee, Refero, Mobbin, Figma, ElevenLabs, Arcads, Raylight, Canva]
agents: [UI Designer, UX Researcher, Whimsy Injector]
interventions: 0
derniere: ""
---

# Créateur

## Fiche
Comment il travaille, ce qu'il ne fait jamais.

## Règles apprises
- (ajoutées quand Antoine valide une correction)

## Journal
<!-- equipe:journal -->
- 2026-12-02 · equipe-ia · Maquette du panneau · PR #1
```

Le journal est antéchronologique, inséré juste sous le marqueur `<!-- equipe:journal -->`. Au-delà de 60 lignes, les plus anciennes partent dans `Agents HQ/Équipe/Archives/<Employé> <AAAA-MM>.md`.

Chemin du vault : `~/Documents/Obsidian Vault` (lien vers iCloud) ; surchargeable par l'option `vault` du plugin (userConfig).

## Le mod

### Panneau latéral `/equipe`
- `/equipe` ouvre le panneau ; relancé panneau ouvert, il le ferme. En-tête : « titulaire : <nom> » ou « aucun titulaire ».
- Onglet **Employés** : groupés par niveau (Visionnaire : « Toi » ; Managers ; Techniciens), une ligne par employé : nom, mission courte, liberté si restreinte, ancienneté de la dernière intervention. Pied : « Jarvis · N restes ouverts » (comptés dans `~/.aos-employes/*/RESTES.md`, section « Ouverts » ; absent → ligne masquée).
- Onglet **Combinaisons** : les 10 chaînes ci-dessous. Clic → titulaire = premier maillon employé, chaîne affichée avec le maillon courant ; bouton « Passer à <suivant> ».
- Clic sur un employé → titulaire. Clic sur le titulaire → « Libérer ».
- Bouton « Autoriser une publication » visible quand le titulaire est en demande-d-abord.

### Barre d'état
`$.ui.status("◆ <nom>")` quand un titulaire est défini (avec « · <combinaison> » si active), vidé sinon. claude-hud reste la barre principale.

### Raccourci `@nom`
Un message qui commence par `@<clé, nom ou alias>` (insensible à la casse et aux accents : `@createur`, `@Créateur`, `@cm`, `@chef`) réveille l'employé puis transmet le reste du message.

### Suggestion (semi-automatique)
Sans titulaire, ou si le message ne correspond pas au titulaire : le mod compare le message aux `mots_cles` des fiches (comptage simple, sans appel modèle). Si un employé obtient au moins 2 correspondances et devance les autres, une bande au-dessus de la saisie propose « <Employé> ? [Réveiller] [Ignorer] ». Ignorer masque la suggestion pour cet employé jusqu'à la fin de la session. Dans une combinaison, quand un message d'Antoine contient « fini », « suivant » ou « ok » seul, la bande propose « Passer à <suivant> ».

Le Chef d'orchestre et Jarvis ne changent pas le titulaire eux-mêmes : la v1 expose seulement l'état lisible (`$.store` + journal) ; leur intégration (combinaison du jour dans la note Aujourd'hui, employé propriétaire d'un reste) est en v1.1.

### Réveil (réinjection)
À chaque composition du prompt système, si un titulaire est défini, le mod ajoute une section de portée session :
- nom, niveau, mission, liberté, manager ;
- `## Fiche` et `## Règles apprises` de sa note ;
- les 5 premières lignes du journal ;
- sa boîte à outils (`outils`, `agents`) avec la consigne : « utilise ces outils en priorité ; les MCP se chargent à la demande via ToolSearch ; emprunter un outil d'un autre employé est permis, le dire » ;
- si combinaison active : la chaîne et le maillon courant ;
- rappels : terminer par une ligne `bilan::` ; préfixer les `reste::` par `[<nom>]` ; ajouter `Employé: <nom>` aux commits composés.
Taille plafonnée à 6 000 caractères (fiche tronquée en dernier). La note est relue à chaque réveil et à chaque début de session (pas de cache).

### Persistance du titulaire
`$.state` (session) garde titulaire et combinaison. Une session reprise retrouve son titulaire via `$.store` indexé par identifiant de session (entrées de plus de 30 jours purgées). Une nouvelle session démarre sans titulaire.

### Journal automatique
- **Fin de session** avec titulaire, et à chaque changement de titulaire (pour l'ancien) : une ligne `- AAAA-MM-JJ · <projet> · <fait> · <livrables>` ; `<projet>` = nom du dépôt git (sinon nom du dossier) ; `<fait>` = partie « fait » de la dernière ligne `bilan::` produite depuis le réveil (sinon premier message d'Antoine depuis le réveil, tronqué à 100 caractères) ; `<livrables>` = URL des PR créées (sortie de `gh pr create` observée) sinon vide. Pas d'appel modèle. Pas de ligne si rien ne s'est passé depuis le réveil (aucun message).
- **Délégation** : un appel à l'outil Agent dont `subagent_type` correspond à un employé (table ci-dessous) ajoute dans le journal de cet employé `- AAAA-MM-JJ · <projet> · délégué par <titulaire|Antoine> · <description>`.
- **Passation** : changement de titulaire → « passation → <nouveau> » en fin de ligne de l'ancien.
- Met à jour `interventions` (+1) et `derniere` (date) dans le frontmatter.

Table agents → employés : dev-builder, security-auditor, everything-claude-code:* (sauf *reviewer), vercel:*, Plan → Builder ; quality-reviewer, Reality Checker, Evidence Collector, *code-reviewer, *security-reviewer, impeccable-finish-reviewer, impeccable-motion-reviewer → Relecteur ; content-builder, Content Creator, Document Generator → Plume ; UI Designer, UX Researcher, Whimsy Injector, impeccable-asset-producer, impeccable-documenter, impeccable-manual-edit-applier → Créateur ; Business Strategist, Executive Summary Generator → Conseiller ; Chief of Staff → Chef d'orchestre ; SEO Specialist, AI Citation Strategist, AEO Foundations Architect, Brand Guardian → Marketeur ; Research Synthesist, web-fetch, Explore → Veilleur ; statusline-setup, claude-code-guide → Maintenance. Autre type → pas de ligne.

### Attribution dans git
Avec titulaire, un `git commit` simple (une seule commande : pas de `&&`, `||`, `;`, `|`, ni de substitution `$(`) contenant `-m` ou `-F` reçoit ` --trailer "Employé: <nom>"` ajouté par le mod. Commandes composées : non modifiées (consigne injectée).

### Liberté (appliquée par le mod, seulement avec titulaire)
- **demande-d-abord** (Community manager) : refus des outils de publication — `mcp__buffer__create_post`, `mcp__buffer__edit_post`, `mcp__claude_ai_HubSpot__manage_social_posts`, et tout outil `mcp__plugin_small-business_tiktok__*` ou `mcp__claude_ai_Arcads__arcads_publish_*` / `arcads_prepare_tiktok_post` — avec le message « Publication à valider : clique « Autoriser une publication » dans /equipe ou écris « ok publie » ». Le bouton ou un message d'Antoine contenant « ok publie » ouvre une autorisation pour un seul appel.
- **lecture-seule** (Veilleur) : refus de `mcp__claude_ai_Gmail__send_message`, `reply`, `forward`, `create_draft`, `mcp__buffer__create_post/edit_post/delete_post`, `mcp__claude_ai_HubSpot__manage_*`, et de Bash contenant `git push`.
- **Maintenance** : toast d'avertissement avant Bash contenant `rm -rf`, `git reset --hard`, `git push --force`/`-f`, `launchctl unload`/`bootout`, `sudo `. Avertissement seulement.

## Combinaisons (onglet)

1. ★ Fermer la boucle (lundi) : Chef → Relecteur → Toi → Builder
2. ★ Du fichier au client : Veilleur → Marketeur → Plume → Toi → Veilleur → Conseiller
3. ★ Dernier kilomètre : Relecteur → Toi → Builder → Community manager
4. Cimetière d'idées (mensuel) : Chef → Conseiller → Toi
5. Garde-fou outils : Conseiller → Toi
6. Nuit productive : Chef → Builder → Relecteur
7. Contenu → réseaux : Marketeur → Plume → Créateur → Community manager → Veilleur
8. Refonte prospect : Veilleur → Créateur → Builder → Relecteur → Plume
9. Santé du système (matin) : Maintenance → Chef
10. Veille outils (mensuel) : Veilleur → Conseiller → Toi → Maintenance

« Toi » est un maillon d'attente : pas de titulaire pendant ce maillon, le panneau affiche « À toi » et le bouton « Passer à » reste disponible.

## Pannes

- Vault ou note absente : employé grisé « fiche manquante » ; réveil possible avec la mission de la table interne ; journal mis en file ; toast une fois par session.
- Écriture du journal impossible : ligne gardée dans `$.store` (file) et réécrite au début de la session suivante ; toast.
- Frontmatter illisible : employé grisé, aucune écriture sur la note.
- Journal : insertion sous le marqueur ; jamais de réécriture d'autre partie de la note ; marqueur absent → ajouté sous `## Journal` (créé en fin de note si absent).
- Hook en erreur : isolé, la session continue.

## Tests

`claude plugin test` : réveil par clic et par `@nom` (alias, accents) ; section injectée (contenu, plafond) ; suggestion (seuil, ignorer) ; journal fin de session avec et sans `bilan::`, et sans message ; délégation via Agent ; passation ; trailer sur commit simple et non-modification des composées ; refus Community manager puis autorisation unique ; refus Veilleur ; avertissement Maintenance ; note manquante ; écriture échouée → file puis rejeu. `claude plugin validate` sans erreur, `tsc` sans erreur. Essai réel : `/equipe`, clic Créateur, nouvelle session, re-clic, vérifier fiche et journal.

## Livraison

Dépôt privé `marketingbyandry/equipe-ia` avec `.claude-plugin/marketplace.json` ; installation utilisateur `/plugin install equipe-ia --marketplace marketingbyandry/equipe-ia` (même chemin que memoire-projet). Les 10 notes d'employés sont créées par `scripts/creer-fiches.ts` (n'écrase jamais une note existante).

## Hors v1

- v1.1 : rubrique « Non attribués » ; corrections → règles par employé via le Système Apprenant ; Chef (combinaison du jour) et Jarvis (propriétaire d'un reste) qui proposent un réveil ; voisinage graphify au réveil ; validation manager formelle (accepter / renvoyer avec motif).
- v2 : canal téléphone (Telegram perso ou WhatsApp Cloud API) ; lecture des journaux par Agentic OS.
