#!/bin/bash
# Banc « bon skill » : une requête réelle (byandry ou Playbook) dans une session neuve, Auto choisit l'employé,
# le modèle charge ses skills puis s'arrête. usage : run.sh <filtrage 0|1> <id> <projet> <requête> <sortie.jsonl>
E="${EQUIPE_BANC:-$HOME/.cache/equipe-banc-trouve}"; BANC=$(cd "$(dirname "$0")" && pwd); PLUG="$(cd "$BANC/../.." && pwd)"
V="$E/vaults/$2-f$1"; rm -rf "$V"; mkdir -p "$V/Agents HQ"
cp -R "$HOME/Documents/Obsidian Vault/Agents HQ/Équipe" "$V/Agents HQ/"
case "$3" in byandry) WD="$HOME/Projects/byandry-site";; *) WD="$HOME/Documents/Le Playbook";; esac
cd "$WD" || exit 1
SUFFIXE=$'\n\n(Banc d\'essai : charge avec l\'outil Skill le ou les skills que tu utiliserais pour cette tâche, puis arrête-toi : ne modifie, n\'exécute et ne publie rien d\'autre.)'
EQUIPE_FILTRAGE="$1" EQUIPE_AUTO=1 EQUIPE_VAULT="$V" claude -p "$4$SUFFIXE" \
  --plugin-dir "$PLUG" --settings '{"enabledPlugins":{"equipe-ia@equipe-ia":false}}' \
  --model sonnet --max-turns 6 --output-format stream-json --verbose \
  --allowedTools "Skill Read Grep Glob ToolSearch Bash(grep:*) Bash(sed:*) Bash(cat:*) Bash(ls:*)" \
  --disallowedTools "Write Edit NotebookEdit Agent WebSearch WebFetch Bash(git:*) Bash(npm:*) Bash(npx:*)" \
  < /dev/null > "$5" 2> "$5.err"
