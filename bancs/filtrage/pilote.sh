#!/bin/bash
# Pilote : 6 tâches x 2 bras (filtrage 0/1), 4 essais en parallèle.
E="${EQUIPE_BANC:-$HOME/.cache/equipe-banc}"; BANC=$(cd "$(dirname "$0")" && pwd); mkdir -p "$E"
chmod +x "$BANC/run.sh" "$BANC/prep-b1.sh"
mkdir -p "$E/out"
for t in ${*:-b1 b2 p1 p2 v1 v2}; do
  for f in 0 1; do
    echo "$f $BANC/$t.txt $E/out/$t-f$f.json"
  done
done | xargs -P 4 -L 1 "$BANC/run.sh"
echo FIN >> "$E/journal-runs.txt"
