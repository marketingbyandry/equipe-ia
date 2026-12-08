"""Prépare un dossier de jugement à l'aveugle par tâche : A/B tirés au hasard, mentions révélatrices masquées.
Écrit juge/<t>.md (à lire par le juge) et juge/cle.json (qui est A, qui est B ; jamais montré au juge)."""
import json, os, random, re, subprocess, sys

E = os.environ.get('EQUIPE_BANC', os.path.expanduser('~/.cache/equipe-banc'))
BANC = os.path.dirname(os.path.abspath(__file__))
TACHES = sys.argv[1:] or ['b1', 'b2', 'p1', 'p2', 'v1', 'v2']
MASQUE = re.compile(r'filtr\w*|r[ée]veil\w*|EQUIPE_\w+|eval/(cwd|vaults|out)/\S+', re.I)
MAX = 30000
ENTREES = {'panier.js', 'trafic.csv'}  # fichiers posés par les prep-*.sh, pas des livrables

def lire(p, n=MAX):
    try:
        t = open(p, encoding='utf-8', errors='replace').read()
    except OSError:
        return '(absent)'
    return t if len(t) <= n else t[:n] + f'\n… (tronqué, {len(t)} caractères)'

def livrables(t, wd):
    if t == 'b1':
        r = os.path.join(wd, 'equipe-ia')
        diff = subprocess.run(['git', '-C', r, 'diff', 'main...mesure-type'], capture_output=True, text=True).stdout or '(pas de branche mesure-type ou diff vide)'
        log = subprocess.run(['git', '-C', r, 'log', '--oneline', 'main..mesure-type'], capture_output=True, text=True).stdout
        return f'### Commits\n```\n{log}\n```\n### Diff\n```diff\n{diff[:MAX]}\n```'
    noms = {'b2': ['index.html'], 'p1': ['posts.md'], 'p2': ['article.md']}.get(t)
    if noms is None:  # autres tâches : tous les fichiers texte produits, hors entrées préparées
        noms = [f for f in sorted(os.listdir(wd)) if f not in ENTREES and f.endswith(('.md', '.html', '.svg', '.txt'))] if os.path.isdir(wd) else []
    autres = [f for f in sorted(os.listdir(wd)) if f not in noms] if os.path.isdir(wd) else []
    s = ''.join(f'### {n}\n```\n{lire(os.path.join(wd, n))}\n```\n' for n in noms)
    return s + (f'\nAutres fichiers créés : {", ".join(autres)}\n' if autres else '')

def bras(t, f):
    nom = f'{t}-f{f}'
    try:
        d = json.load(open(f'{E}/out/{nom}.json'))
    except Exception:
        d = {'result': '(échec : pas de sortie JSON) ' + lire(f'{E}/out/{nom}.json.err', 2000)}
    texte = f"## Réponse finale\n{d.get('result', '')}\n\n## Livrables\n{livrables(t, f'/tmp/equipe-eval-25b6/{nom}')}"
    return MASQUE.sub('[masqué]', texte)

os.makedirs(f'{E}/juge', exist_ok=True)
cle = json.load(open(f'{E}/juge/cle.json')) if os.path.exists(f'{E}/juge/cle.json') else {}
for t in TACHES:
    ordre = ['0', '1']
    random.shuffle(ordre)
    cle[t] = {'A': ordre[0], 'B': ordre[1]}
    demande = MASQUE.sub('[masqué]', open(f'{BANC}/{t}.txt').read())
    md = f'# Tâche {t}\n\n## Demande\n{demande}\n\n# Sortie A\n{bras(t, ordre[0])}\n\n# Sortie B\n{bras(t, ordre[1])}\n'
    open(f'{E}/juge/{t}.md', 'w').write(md)
    print(t, len(md))
json.dump(cle, open(f'{E}/juge/cle.json', 'w'))
