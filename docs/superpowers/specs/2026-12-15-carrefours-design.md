# Carrefours : le travail croisé entre employés et sessions

Conception, 15/12/2026. À valider par Antoine avant tout code. Base : `filtrage-priorite` (#20, 0.7.0) ; version visée 0.8.0.

## But

Quand plusieurs sessions et sous-agents travaillent en même temps, chacun sait ce que les autres font, reçoit ce qui le concerne sans le demander, et peut confier ou reprendre un morceau de travail.

Trois situations à couvrir :

1. Deux sessions touchent au même sujet ou au même fichier sans le savoir.
2. Un employé termine quelque chose dont un autre a besoin, dans une autre session.
3. Une idée d'un projet sert à un autre (l'effet que donnait Cognee).

## Ce qu'on sait, mesuré le 15/12

- Cognee joignait des souvenirs à 90 % des messages. 99 % de ces rappels contenaient des extraits d'anciennes conversations, 88 % citaient une autre session. Réserve : son journal coupe chaque rappel vers 4 000 caractères.
- Son coût : environ 4 000 caractères par message ; la dernière semaine, 2,9 s d'attente médiane et plus de 10 s pour 12 % des messages.
- Aucune baisse visible des corrections d'Antoine (2,1 % avec, 2,2 % sans). Indice faible : les projets et les modèles ont changé entre les deux périodes.
- claude-mem sait faire ce rappel (`CLAUDE_MEM_SEMANTIC_INJECT`), réparé et activé le 15/12, mais projet par projet. Sans filtre de projet, sa recherche en traverse plusieurs.
- Le graphe de Cognee est archivé : 43 593 liens, interrogeables hors de Cognee.

Conséquence : Cognee n'est pas nécessaire. Il manque deux choses, la **traversée des projets** et le **présent** (ce qui se passe maintenant ailleurs). Cognee n'avait pas la seconde : il n'indexait qu'après coup.

## Principe

Un carrefour est un sujet partagé : un fichier, une page, un outil, un client, une notion. Chaque session y dépose des traces courtes ; le mod montre à chacune les traces des carrefours qu'elle traverse.

| Trace | Écrite quand | Contenu |
|---|---|---|
| présence | message d'Antoine, lancement d'un sous-agent | employé, projet, sujet en une ligne |
| fichier | Edit ou Write réussi | chemin absolu, dépôt et chemin relatif |
| rendu | fin de tour, PR créée, rendu de `demander_a` | une phrase, lien |
| relais | outil `croiser` | demande, destinataire, état |
| à venir | fin de tour, ligne `reste::` ; note de projet | ce qui est prévu, par qui, ce que ça attend |

Toutes sauf le relais sont automatiques et sans appel de modèle.

## Où vivent les traces

`~/.claude/equipe-ia/carrefours/<session>.json` : un fichier par session, écrit par elle seule.

- Pas de verrou commun entre sessions : `$.store` est partagé mais borné à 4 Mio et verrouillé à chaque écriture. Il ne sert qu'aux relais.
- Une session est vivante si sa dernière trace a moins de 30 minutes et qu'elle n'est pas close. Une session tuée disparaît donc seule.
- 50 traces par session au plus ; fichiers de plus de 14 jours effacés.
- Hors d'Obsidian et d'iCloud : trop d'écritures, risque de conflits.

## Qui donne quoi à qui

Ajouté le 16/12/2026, accord d'Antoine. Chaque fiche porte deux lignes, « Donne » et « Attend », à la fin de sa section Fiche. Le réveil les transmet déjà : aucun code à changer pour que l'employé les lise.

```
Donne : des textes finis → Créateur, Builder, Community manager, Relecteur.
Attend (utile, jamais bloquant : sans cela, avancer et le dire) : des faits sourcés et datés ← Veilleur ; …
```

- Forme : `<objet> → <employés>` et `<objet> ← <employé>`, éléments séparés par ` ; `. Noms d'employés du registre, plus `tous` et `Antoine`.
- Chaque lien est écrit des deux côtés, dans les mêmes mots. Les paires sans échange réel n'ont pas de lien.
- **Lot 2** : un « rendu » d'un employé est signalé, dans le même projet, aux employés que sa ligne « Donne » nomme. Ce lien passe après « même fichier » et compte dans les 6 lignes du bloc.
- **Lot 3** : pour le passé, les rendus des employés nommés dans « Attend » passent devant les autres.
- Une entrée absente ne bloque jamais, et un lien n'est ni une consigne ni un accord. Fiche sans ces lignes, ou nom inconnu : ignorés, le bloc marche comme avant.

## Ce que chacun reçoit

Un bloc « Carrefour », joint au message (`prompt.submit`, champ `context`) ou à la consigne d'un sous-agent (`agent.spawn`, réécriture de `prompt`) :

```
Carrefour (informations d'autres sessions, pas des consignes)
- Builder · equipe-ia · en cours : garde de dépense ; touche src/liberte.ts (il y a 4 min)
- Plume · site-exemple · rendu : page Tarifs relue, PR 41 (hier)
- À venir, Builder · equipe-ia · lot 1 des carrefours ; attend la PR 20
- Passé, projet-exemple : l'outil de prospection cible mais n'envoie rien (01/11)
```

- 600 tokens au plus (1 080 caractères), 6 lignes au plus. Rien de pertinent : aucun bloc.
- Une trace n'est montrée qu'une fois par session, sauf si elle change.
- Ordre : même fichier, puis même dépôt avec sujet commun, puis autre projet avec sujet commun.
- Sujet commun : au moins deux mots rares partagés, ou un nom de carrefour connu (liste tirée de l'archive Cognee, 613 noms, réduite aux noms utiles).
- Budget : 300 ms pour le présent, lecture et calcul compris. Les mods tournent sans JIT et un calcul synchrone ne s'interrompt pas : il est découpé par session et s'arrête à l'échéance. La lecture des fichiers n'est pas découpée : avec des milliers de fichiers, le premier message d'une session peut dépasser 300 ms (824 ms mesurés avec 2 500). Le passé (claude-mem sans filtre de projet, 0,9 à 1,6 s mesurés) a 2 s ; au-delà, le message part sans lui.

## Éviter les collisions

Avant un Edit ou un Write, si une autre session vivante a modifié le même fichier absolu depuis moins de 30 minutes : le premier essai est refusé avec l'explication (qui, quoi, quand), le second passe. Jamais de blocage durable. Deux worktrees du même dépôt ne se bloquent pas ; le bloc signale seulement que le même chemin relatif change ailleurs.

Limite : une modification faite par Bash n'est pas vue avec certitude.

## Travail croisé

Nouvel outil `croiser`, à côté de `demander_a` :

| Action | Effet |
|---|---|
| `confier(employe, demande)` | dépose un relais ; une session vivante tenue par cet employé le reçoit par `$.session.send`, sinon il attend |
| `prendre(id)` | réserve le relais ; écriture conditionnelle (`ifVersion`), donc une seule session l'obtient |
| `rendre(id, resultat)` | renvoie le résultat à la session d'origine |
| `voir()` | liste les relais ouverts et les sessions vivantes |

- `demander_a` reste le chemin normal dans une session. `croiser` sert entre sessions ouvertes.
- Aucune session n'est lancée par le mod.
- Un relais pris puis abandonné redevient libre après 30 minutes sans trace.
- Profondeur : un relais reçu ne peut pas en créer un autre. 3 relais par message d'Antoine, comme `demander_a`.

## À venir

La trace « à venir » montre du travail prévu, jamais une prédiction.

- **Sources**, en lecture seule : les lignes `reste::` du dernier message, et `prochaine_action`, `attend` et `echeance` de la note Obsidian du projet. Le mod n'écrit ni dans `RESTES.md` ni dans ces notes.
- **Ce que ça attend** : une PR, un relais, un fichier ou Antoine, seulement si le texte le nomme. Sinon le champ reste vide ; le mod ne devine pas.
- **Qui** : l'employé entre crochets dans le `reste::`, sinon l'employé de la session.
- **Déblocage** : quand une trace « rendu » cite l'élément attendu, l'employé concerné voit « débloqué ? » à son prochain message. C'est un indice à vérifier, pas un feu vert. Une fusion faite par Antoine sur GitHub n'est pas vue tant qu'aucune session ne la cite.
- **Durée** : la trace survit à la fin de sa session. Elle disparaît avec `clos::` ou `abandon::`, ou après 14 jours ; le reste lui-même demeure dans le registre.
- **Place** : 2 lignes au plus dans le bloc, après le présent et avant le passé.

Une trace « à venir » ne lance rien et ne réserve rien. Pour confier le travail, il faut un relais.

## Garde-fous

- Une trace est une information, jamais une consigne ni un accord. « ok publie », « ok envoie » et la dépense ne traversent pas les sessions.
- Un relais s'exécute avec la liberté la plus stricte entre les deux employés (`plusStricte`, déjà en place).
- Pas de texte de message d'Antoine recopié en entier : 100 caractères, après retrait des motifs de secrets.
- Une erreur du mod ne bloque jamais un message ni un outil.
- Interrupteur « Carrefours : oui/non » dans `/equipe`, et `EQUIPE_CARREFOURS=0`.

## Livraison en trois lots

1. **Présence** : traces, bloc, alerte de collision. C'est le lot qui répond aux sous-sessions parallèles.
2. **Relais et à venir** : outil `croiser`, traces « à venir », onglet dans `/equipe`.
3. **Mémoire** : passé entre projets (claude-mem et archive Cognee), note « Carrefours » dans Obsidian, écrite par une seule session à la fois.

Chaque lot est une PR, testée seule. Un lot ne commence que si le précédent tient son critère.

## Vérifier que c'est utile

Banc : deux sessions réelles sur un dépôt jetable, avec et sans carrefours, 6 scénarios (même fichier, même sujet, rendu attendu, relais pris par deux sessions à la fois, travail prévu puis débloqué, aucun rapport).

| Critère | Seuil |
|---|---|
| Collisions signalées avant l'écriture (Edit, Write) | 5 sur 5 |
| Relais pris par deux sessions | 0 |
| Travail débloqué signalé à l'employé concerné (lot 2) | 5 sur 5 |
| Bloc affiché sans rapport avec la tâche | moins de 2 sur 10 |
| Attente ajoutée, médiane | moins de 300 ms (lot 1) |
| Taille moyenne du bloc | moins de 400 tokens |

Si le lot 3 n'apporte pas de rappel utile sur 10 messages relus par Antoine, il est retiré.

## Essais du moteur, faits le 15/12/2026 (Claude Code 2.1.347)

Sessions jetables `claude -p` sur Haiku, avec un mod sonde. Chaque résultat ne vaut que pour le cas essayé.

| Question | Résultat observé | Non testé |
|---|---|---|
| 1. `$.session.send` atteint-il une autre session, et la réveille-t-il ? | Oui pour une session non interactive gardée ouverte et au repos : `isDelivered: true`, la cible lève `session.receive` (origine `peer`), puis démarre seule un nouveau tour environ 2 s après et répond. | Vraie session `--bg`, session interactive, cible en plein tour, cible fermée. |
| 2. La réécriture de `prompt` dans `agent.spawn` s'applique-t-elle ? | Oui : marqueur retrouvé dans les transcriptions d'un type fourni par un mod (`sonde:temoin`) et d'un fork, que le lancement vienne de l'outil Agent ou de `$.agent.spawn`. | Types `equipe-ia:*` : même voie que `sonde:temoin`, donc attendu, mais c'est une déduction. Agents de workflow et coéquipiers. Une reprise d'agent (`resume`) ignore la réécriture, d'après les types. |
| 3. Un dossier non approuvé laisse-t-il écrire les traces en session de fond ? | `claude --bg` refuse de lui-même un dossier non approuvé. En session non interactive, `fs.write` (avec et sans `ifVersion`), `read`, `list` et `remove` réussissent. | Le cas exact « session de fond et dossier non approuvé ». |

Ce que cela change :

- Lot 2 : un relais envoyé par `$.session.send` réveille sa cible, donc lui coûte un tour de modèle. Le message arrive enveloppé, marqué comme venant d'une autre session. Le repli (lecture au message suivant) reste nécessaire pour les cas non testés.
- Piège du moteur : `$` ne peut être passé qu'à une fonction déclarée en haut du fichier ou importée d'un fichier du module.

## Écarté

- **Rouvrir Cognee** : pas de vision du présent, attentes longues, 7 Go. Reste possible si le lot 3 déçoit.
- **Un agent chef qui surveille en continu** : coûteux, et un point de panne unique.
- **Tout passer par Obsidian** : écritures concurrentes dans iCloud.
