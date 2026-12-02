#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest=".claude-plugin/types/claude-code/index.d.ts"
src=$(ls -td /private/tmp/claude-*/bundled-skills/*/*/plugin-authoring/types/claude-code.d.ts 2>/dev/null | head -n 1 || true)
if [ -n "$src" ]; then
  mkdir -p "$(dirname "$dest")"
  cp "$src" "$dest"
elif [ ! -f "$dest" ]; then
  echo "Erreur : aucun claude-code.d.ts trouvé (ni dans /private/tmp/claude-*/bundled-skills, ni dans $dest)." >&2
  exit 1
fi
npx -y -p typescript@5.6.3 tsc -p .
