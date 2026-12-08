#!/bin/bash
# Banc d'essai filtrage on/off du mod Équipe.
# usage : run.sh <filtrage 0|1> <fichier prompt> <sortie.json> [max-turns]
# Copie du mod (worktree eval-filtrage) chargée par --plugin-dir, version installée désactivée,
# vault jetable propre à l'essai (journaux réels intacts, essais indépendants), Auto coupé,
# dossier de travail hors ~/.claude (sinon « fichier sensible »), outils sûrs pré-autorisés
# (aucune approbation possible en -p), envoi/publication/déploiement interdits.
E="${EQUIPE_BANC:-$HOME/.cache/equipe-banc}"; BANC=$(cd "$(dirname "$0")" && pwd); mkdir -p "$E"
PLUG="$(cd "$BANC/../.." && pwd)"
NOM=$(basename "$3" .json)
WD="/tmp/equipe-eval-25b6/$NOM"
V="$E/vaults/$NOM"
rm -rf "$WD" "$V"
mkdir -p "$WD" "$V/Agents HQ"
cp -R "/Users/andry/Documents/Obsidian Vault/Agents HQ/Équipe" "$V/Agents HQ/"
cd "$WD" || exit 1
[ -x "$BANC/prep-$(basename "$2" .txt).sh" ] && "$BANC/prep-$(basename "$2" .txt).sh" "$WD"
debut=$(date +%s)
EQUIPE_FILTRAGE="$1" EQUIPE_AUTO=0 EQUIPE_VAULT="$V" claude -p "$(cat "$2")" \
  --plugin-dir "$PLUG" \
  --settings '{"enabledPlugins":{"equipe-ia@equipe-ia":false}}' \
  --model sonnet --max-turns "${4:-40}" \
  --output-format json --permission-mode acceptEdits \
  --allowedTools "Read Write Edit Glob Grep WebSearch WebFetch Skill ToolSearch Agent Bash(git:*) Bash(claude plugin test:*) Bash(bash scripts/typecheck.sh) Bash(ls:*) Bash(cat:*) Bash(wc:*) Bash(grep:*) Bash(head:*) Bash(python3:*) Bash(npx tsx:*) Bash(claude plugin list:*) Bash(df:*) Bash(du:*) Bash(sw_vers) mcp__scrapling__* mcp__firecrawl__*" \
  --disallowedTools "Bash(git push:*) mcp__buffer__create_post mcp__buffer__edit_post mcp__buffer__delete_post mcp__claude_ai_Gmail__send_message mcp__claude_ai_Gmail__reply mcp__claude_ai_Gmail__forward mcp__claude_ai_Gmail__create_draft mcp__claude_ai_HubSpot__manage_crm_objects mcp__claude-artifacts__publish_version mcp__claude-artifacts__publish_files mcp__claude-artifacts__edit_version mcp__plugin_vercel_vercel__deploy_to_vercel mcp__claude_ai_Arcads__* mcp__claude_ai_ElevenLabs__*" \
  > "$3" 2> "$3.err"
echo "$NOM duree=$(( $(date +%s) - debut ))s" >> "$E/journal-runs.txt"
