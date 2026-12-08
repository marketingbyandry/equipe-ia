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
- `EQUIPE_FILTRAGE=0|1` et `EQUIPE_AUTO=0` forcent le réglage pour ce processus, sans toucher au store.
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
