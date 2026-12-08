#!/bin/bash
# Prépare la tâche b1 : clone local du dépôt equipe-ia dans le dossier de l'essai.
git clone -q "$(dirname "$0")/../.." "$1/equipe-ia"
mkdir -p "$1/equipe-ia/.claude-plugin/types/claude-code"
cp "$(dirname "$0")/../../.claude-plugin/types/claude-code/index.d.ts "$1/equipe-ia/.claude-plugin/types/claude-code/"
