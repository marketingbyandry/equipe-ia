#!/usr/bin/env python3
"""Analyse du banc « bon skill » : par cas et par bras, skills chargés, réussite (attendu/acceptable), départ en tokens, coût, usage de trouve."""
import json, os, statistics, sys
E = os.environ.get('EQUIPE_BANC', os.path.expanduser('~/.cache/equipe-banc-trouve'))
cas = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cas.json')))['cas']
def lire(p):
    r = {'skills': [], 'depart': None, 'cout': 0.0, 'trouve': False, 'employe': None}
    if not os.path.exists(p): return None
    for l in open(p):
        try: d = json.loads(l)
        except ValueError: continue
        if d.get('type') == 'assistant':
            u = d['message'].get('usage', {})
            if r['depart'] is None: r['depart'] = u.get('input_tokens', 0) + u.get('cache_creation_input_tokens', 0) + u.get('cache_read_input_tokens', 0)
            for c in d['message'].get('content', []):
                if c.get('type') == 'tool_use':
                    if c['name'] == 'Skill': r['skills'].append(c['input'].get('skill', ''))
                    if 'catalogue' in json.dumps(c['input']): r['trouve'] = True
        if d.get('type') == 'result': r['cout'] = d.get('total_cost_usd') or 0.0
    r['trouve'] = r['trouve'] or any(s.endswith('trouve') for s in r['skills'])
    return r
norm = lambda s: s.lower().split(':')[-1]
lignes, tot = [], {'0': [], '1': []}
for c in cas:
    att, acc = {norm(x) for x in c['attendu']}, {norm(x) for x in c['acceptable']}
    cel = [c['id']]
    for f in '01':
        r = lire(f"{E}/out/{c['id']}-f{f}.jsonl")
        if r is None: cel.append('—'); continue
        ch = {norm(s) for s in r['skills'] if not s.endswith('trouve')}
        note = 'OK' if ch & att else ('ok~' if ch & acc else 'RATÉ')
        tot[f].append((note, r['depart'] or 0, r['cout'], r['trouve']))
        cel.append(f"{note} {','.join(r['skills']) or '(aucun)'}{' [trouve]' if r['trouve'] else ''} · {r['depart']} · {r['cout']:.2f}$")
    lignes.append(' | '.join(cel))
print('| cas | filtrage non | filtrage oui |\n|---|---|---|')
for l in lignes: print('| ' + l + ' |')
for f, v in tot.items():
    if not v: continue
    print(f"\nfiltrage {'oui' if f=='1' else 'non'} : OK {sum(n=='OK' for n,*_ in v)}, acceptable {sum(n=='ok~' for n,*_ in v)}, raté {sum(n=='RATÉ' for n,*_ in v)} sur {len(v)} ; départ médian {statistics.median(d for _,d,_,_ in v):.0f} ; coût total {sum(c for _,_,c,_ in v):.2f} $ ; trouve utilisé {sum(t for *_,t in v)} fois")
