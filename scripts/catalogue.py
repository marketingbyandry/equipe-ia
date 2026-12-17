#!/usr/bin/env python3
"""Catalogue des skills pour `equipe-ia:trouve` : chaque skill et commande installés, description mot pour mot et chemin,
rangés par employé propriétaire (champs `outils` et `reserve` des fiches du vault), puis « Socle commun », puis « Sans propriétaire ».
`reserve` : skills rangés chez l'employé sans être dans sa boîte ; seul ce script les lit, par nom exact.

usage : python3 -I scripts/catalogue.py [--vault <dossier>] [--sortie <fichier>]
Défauts : vault ~/Documents/Obsidian Vault, sortie ~/.claude/equipe-ia/catalogue.md.
Lecture seule partout sauf le fichier de sortie (écriture atomique)."""
import argparse, fnmatch, glob, json, os, re, tempfile

H = os.path.expanduser
ap = argparse.ArgumentParser()
ap.add_argument('--vault', default=H('~/Documents/Obsidian Vault'))
ap.add_argument('--sortie', default=H('~/.claude/equipe-ia/catalogue.md'))
args = ap.parse_args()


def frontmatter(chemin):
    try:
        t = open(chemin, encoding='utf-8', errors='ignore').read(12000)
    except OSError:
        return None
    m = re.match(r'^---\n(.*?)\n---', t, re.S)
    return m.group(1) if m else None


def champ(fm, nom):
    m = re.search(rf'^{nom}:\s*(.*?)(?=^[\w-]+:|\Z)', fm, re.S | re.M)
    if not m:
        return ''
    v = ' '.join(l.strip() for l in m.group(1).strip().splitlines())
    if v[:1] in '|>':
        v = v[1:].strip()
    return v.strip('"\'')


entrees = {}  # nom -> (description, chemin, source)


def ajouter(nom, chemin, source):
    fm = frontmatter(chemin)
    if fm is None or nom in entrees:
        return
    if re.search(r'^user-invocable:\s*false', fm, re.M):
        return
    d = champ(fm, 'description')
    quand = champ(fm, 'when_to_use')
    entrees[nom] = ((d + (' Quand : ' + quand if quand else '')).strip() or '(sans description)', chemin, source)


# Skills et commandes de l'utilisateur.
for p in sorted(glob.glob(H('~/.claude/skills/*/SKILL.md'))):
    ajouter(os.path.basename(os.path.dirname(p)), p, 'utilisateur')
# Skills synchronisés depuis claude.ai : préfixe anthropic-skills, comme dans la liste du moteur.
for p in sorted(glob.glob(H('~/.claude/skills/synced/*/*/SKILL.md'))):
    ajouter('anthropic-skills:' + os.path.basename(os.path.dirname(p)), p, 'claude.ai')
for p in sorted(glob.glob(H('~/.claude/commands/**/*.md'), recursive=True)):
    rel = os.path.relpath(p, H('~/.claude/commands'))[:-3].replace(os.sep, ':')
    ajouter(rel, p, 'commande')

# Plugins activés (réglages utilisateur).
reglages = json.load(open(H('~/.claude/settings.json')))
installes = json.load(open(H('~/.claude/plugins/installed_plugins.json'))).get('plugins', {})
for cle, actif in reglages.get('enabledPlugins', {}).items():
    if not actif or cle not in installes:
        continue
    plugin = cle.split('@')[0]
    racine = installes[cle][0]['installPath']
    for p in sorted(glob.glob(racine + '/skills/*/SKILL.md')):
        ajouter(f'{plugin}:{os.path.basename(os.path.dirname(p))}', p, plugin)
    for p in sorted(glob.glob(racine + '/commands/**/*.md', recursive=True)):
        rel = os.path.relpath(p, racine + '/commands')[:-3].replace(os.sep, ':')
        ajouter(f'{plugin}:{rel}', p, plugin)

# Plugins synchronisés par Claude Desktop (marketing, small-business…), sauf ceux coupés par `<nom>@synced: false`.
coupes = {k.split('@')[0] for k, v in reglages.get('enabledPlugins', {}).items() if k.endswith('@synced') and v is False}
vus = set()
for racine in sorted(glob.glob(H('~/Library/Application Support/Claude/local-agent-mode-sessions/*/*/rpm/plugin_*')), key=os.path.getmtime, reverse=True):
    try:
        plugin = json.load(open(os.path.join(racine, '.claude-plugin', 'plugin.json'))).get('name')
    except (OSError, ValueError):
        continue
    if not plugin or plugin in coupes or plugin in vus:
        continue
    vus.add(plugin)
    for p in sorted(glob.glob(racine + '/skills/*/SKILL.md')):
        ajouter(f'{plugin}:{os.path.basename(os.path.dirname(p))}', p, plugin)
    for p in sorted(glob.glob(racine + '/commands/**/*.md', recursive=True)):
        rel = os.path.relpath(p, racine + '/commands')[:-3].replace(os.sep, ':')
        ajouter(f'{plugin}:{rel}', p, plugin)

# Propriétaires : motifs `outils` des fiches (un nom sans `:` vaut aussi `<plugin>:<nom>`, comme dans le mod) et noms exacts de `reserve`.
def liste(fm, nom):
    m = re.search(rf'^{nom}:\s*\[(.*?)\]\s*$', fm, re.M | re.S)
    if m:
        return [x.strip().strip('"\'') for x in m.group(1).split(',') if x.strip()]
    m = re.search(rf'^{nom}:[ \t]*\n((?:[ \t]+-[ \t]+.*(?:\n|\Z))+)', fm, re.M)  # liste à tirets
    return [l.strip()[1:].strip().strip('"\'') for l in m.group(1).splitlines()] if m else None


fiches, reserves = {}, {}
for p in sorted(glob.glob(os.path.join(args.vault, 'Agents HQ', 'Équipe', '*.md'))):
    fm = frontmatter(p)
    outils = liste(fm, 'outils') if fm is not None else None
    if outils is None:
        continue
    employe = os.path.basename(p)[:-3]
    fiches[employe] = outils
    reserves[employe] = {x.lower() for x in liste(fm, 'reserve') or []}

# Socle : lu dans src/filtrage.ts, sa seule définition. using-superpowers s'y ajoute : le plugin superpowers le charge à chaque démarrage.
source = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'filtrage.ts'), encoding='utf-8').read()
m = re.search(r'export const SOCLE\b.*?outils:\s*\[(.*?)\]', source, re.S)
if not m:
    raise SystemExit('SOCLE introuvable dans src/filtrage.ts : catalogue laissé tel quel.')
SOCLE = re.findall(r"'([^']+)'", m.group(1)) + ['superpowers:using-superpowers']


def correspond(motif, nom):
    motif, nom = motif.lower(), nom.lower()
    if fnmatch.fnmatchcase(nom, motif):
        return True
    return ':' not in motif and '*' not in motif and nom.endswith(':' + motif)


sections = {e: [] for e in fiches}
socle, orphelins = [], []
for nom in sorted(entrees, key=str.lower):
    proprietaires = [e for e, motifs in fiches.items() if nom.lower() in reserves[e] or any(correspond(m, nom) for m in motifs)]
    for e in proprietaires:
        sections[e].append(nom)
    if any(fnmatch.fnmatchcase(nom.lower(), s.lower()) for s in SOCLE):
        socle.append(nom)
    elif not proprietaires:
        orphelins.append(nom)

ligne = lambda n: f'- {n} — {entrees[n][0]} — `{entrees[n][1].replace(H("~"), "~")}`'
morceaux = [
    '# Catalogue des skills (equipe-ia:trouve)',
    '',
    f'{len(entrees)} skills et commandes. Généré par scripts/catalogue.py ; ne pas éditer à la main.',
    'Format : `- nom — description mot pour mot — chemin du SKILL.md`. Un skill peut figurer chez plusieurs employés.',
]
for e in sorted(sections):
    if sections[e]:
        morceaux += ['', f'## {e}', ''] + [ligne(n) for n in sections[e]]
morceaux += ['', '## Socle commun', ''] + [ligne(n) for n in socle]
morceaux += ['', '## Sans propriétaire', ''] + [ligne(n) for n in orphelins]

os.makedirs(os.path.dirname(args.sortie), exist_ok=True)
fd, tmp = tempfile.mkstemp(dir=os.path.dirname(args.sortie))
with os.fdopen(fd, 'w', encoding='utf-8') as f:
    f.write('\n'.join(morceaux) + '\n')
os.replace(tmp, args.sortie)
print(f'{len(entrees)} entrées, {sum(map(len, sections.values()))} rattachements, {len(orphelins)} sans propriétaire -> {args.sortie}')
