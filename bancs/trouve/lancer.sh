#!/bin/bash
# 26 cas × 2 bras, 4 sessions en parallèle. Sortie : $EQUIPE_BANC/out/<id>-f<0|1>.jsonl
E="${EQUIPE_BANC:-$HOME/.cache/equipe-banc-trouve}"; BANC=$(cd "$(dirname "$0")" && pwd); mkdir -p "$E/out"; chmod +x "$BANC/run.sh"
python3 -I -c "
import json,sys
for c in json.load(open(sys.argv[1]))['cas']:
  for f in '01': print('\0'.join([f,c['id'],c['projet'],c['requete'],sys.argv[2]+'/out/'+c['id']+'-f'+f+'.jsonl']),end='\0\0')
" "$BANC/cas.json" "$E" | python3 -I -c "
import sys,subprocess,concurrent.futures as cf
jobs=[j.split('\0') for j in sys.stdin.read().split('\0\0') if j]
with cf.ThreadPoolExecutor(4) as ex: list(ex.map(lambda a: subprocess.run(['$BANC/run.sh',*a]), jobs))
print(len(jobs),'sessions')"
