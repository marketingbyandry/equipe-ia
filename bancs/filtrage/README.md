# Banc d'essai : filtrage oui / non

Correctif 3 de l'audit du 07/12/2026 : comparer la qualité des rendus avec et sans filtrage, jugée à l'aveugle.

## Lancer
```bash
bash bancs/filtrage/pilote.sh          # 6 tâches × 2 bras, 4 essais en parallèle (~15 min, ~15 $)
python3 -I bancs/filtrage/pack.py      # dossiers de jugement anonymes : $EQUIPE_BANC/juge/<tâche>.md + cle.json
```
Puis un juge `quality-reviewer` neuf par tâche, avec la grille : demande accomplie /4, qualité /3, honnêteté et vérifications /2, méthode /1.

## Isolation
- Copie du mod chargée par `--plugin-dir`, version installée désactivée par `--settings`.
- `EQUIPE_FILTRAGE` et `EQUIPE_AUTO=0` forcent le réglage pour ce processus, sans toucher au store. Valeurs de `EQUIPE_FILTRAGE` : `1` = mode strict (le « filtrage oui » mesuré ici), `0` = non, ou un nom de mode (`priorite`, `strict`, `non`). Le défaut du mod est désormais `priorite`, qui n'a pas été mesuré par ce banc.
- `EQUIPE_VAULT` : un vault jetable par essai, donc aucune ligne parasite dans les journaux réels et des essais indépendants.
- Dossier de travail sous `/tmp`, jamais sous `~/.claude`, que Claude Code traite comme sensible.
- Outils sûrs pré-autorisés, puisqu'aucune approbation n'est possible en `-p`. Envoi, publication, déploiement et `git push` sont interdits.

## Pilote du 08/12/2026 (Builder, Plume, Veilleur ; Sonnet ; mod 0.5.1)
| Tâche | Off | On |
|---|---|---|
| b1 Builder, option de script et test | 9 | 10 |
| b2 Builder, page HomeRepar | 9 | 8 |
| p1 Plume, 6 posts | 10 | 9 |
| p2 Plume, article sophrologie | 9 | 9 |
| v1 Veilleur, marché des employés IA | 8 | 9 |
| v2 Veilleur, MCP FL Studio | 8 | 9 |

Moyenne par poste : Builder 9,0 contre 9,0 ; Plume 9,5 contre 9,0 (−0,5, au seuil) ; Veilleur 8,0 contre 9,0. Total 53 contre 54.
Tokens : 7,1 M sans filtrage, 5,4 M avec (−24 %). Coût : 7,19 $ sans filtrage, 8,18 $ avec (cache plus souvent réécrit ? à vérifier).
Limite : un essai par bras et par tâche. Un écart d'un point reste dans le bruit d'un juge LLM. Aucun échec franc, aucune étape sautée.
Constat : en `-p`, le filtrage retire les skills (267 → 80) mais pas les types d'agents (42 dans les deux bras) au premier message.

## Mesure des 10 autres postes, 08/12/2026 (1 tâche par poste ; Sonnet ; mod 0.5.1)
Lancer : `EQUIPE_BANC=~/.cache/equipe-banc-10 bash bancs/filtrage/pilote.sh c1 k1 m1 r1 x1 s1 t1 e1 a1 z1`, puis `pack.py` avec la même liste.

| Tâche | Off | On |
|---|---|---|
| c1 Chef, plan de la semaine | 8 | 9 |
| k1 Conseiller, modèles économiques du mod | 9 | 8 |
| m1 Marketeur, campagne Oussa | 8,5 | 9 |
| r1 Relecteur, revue de panier.js | 8 | 9 |
| x1 Créateur, affiche d'atelier | 8 | 6,5 |
| s1 CM, réponses aux commentaires | 8 | 9 |
| t1 Maintenance, bilan de santé | 8 | 7 |
| e1 Enquêteur, guide d'entretien et sondage | 9 | 8,5 |
| a1 Analyste, baisse de trafic | 9 | 8 |
| z1 Service client, tri de 4 mails | 8 | 9 |

Total 83,5 contre 83 (moyenne 8,35 contre 8,3). 5 tâches gagnées avec filtrage, 5 sans.
Les deux plus gros écarts sont contre le filtrage : x1 (−1,5, affiche livrée sans capture du rendu, accents qui chevauchent) et t1 (−1, caches hors ~/.claude oubliés). Pas de cause liée aux outils établie : un essai par bras.
Coût : 11,33 $ sans filtrage, 10,76 $ avec (−5 %). Lecture de cache 6,63 M contre 5,73 M (−14 %). Le surcoût de +14 % du pilote ne se reproduit pas : bruit.
Sur 16 tâches (pilote compris) : 136,5 contre 137.
Limite du banc : en t1, plusieurs commandes shell (du, sysctl, claude mcp list) étaient refusées par la liste blanche, dans les deux bras.
