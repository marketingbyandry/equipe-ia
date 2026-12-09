---
name: trouve
description: Trouve LE skill le plus adapté quand aucun skill de ta liste ne couvre exactement la tâche, ou avant une tâche spécialisée. Le filtrage de l'Équipe ne montre que ta boîte ; plus de 370 skills restent en réserve, décrits mot pour mot dans un catalogue — stack et frameworks (Nuxt, Vue, Nest, Prisma, Postgres, Redis, Bun, Docker, iOS, React Native, Python), sécurité et audits (OWASP, CSP, pentest, secrets), SEO et visibilité IA, scraping et veille (firecrawl, crawl, leads), marketing (campagnes, e-mails, CRO, pricing, backlinks, réseaux), stratégie (étude de marché, modèle économique, concurrence), finance et gestion (factures, paie, impôts, trésorerie), documents (PDF, Word, Excel, slides), design et motion, vidéo, Obsidian, Notion, Vercel, Shopify. À utiliser aussi quand Antoine demande « y a-t-il un skill pour… ».
---

# Trouve : le meilleur skill, même hors de ta boîte

Catalogue : `~/.claude/equipe-ia/catalogue.md` (une ligne par skill : `- nom — description mot pour mot — chemin du SKILL.md`, rangé par employé). Il est gros : ne le lis jamais en entier, cherche dedans.

## Méthode
1. **Termes.** Tire de la tâche 3 à 6 termes : le domaine, l'outil ou la techno, l'action, en français et en anglais (ex. « audit SEO » → `seo|search console|référencement|audit`).
2. **Recherche.** `grep -i -E "terme1|terme2|terme3" ~/.claude/equipe-ia/catalogue.md`. Chaque ligne trouvée porte la description complète : compare-les comme tu comparerais ta liste de skills.
3. **Élargis si besoin.** Moins de 2 candidats sérieux : synonymes, domaine voisin, puis la section de l'employé concerné (`sed -n '/^## Plume$/,/^## /p'`).
4. **Choisis.** Le skill dont la description colle le mieux à la tâche (spécialisé avant généraliste). Plusieurs complémentaires : un skill de méthode (brainstorming, debugging, TDD) puis le skill de domaine.
5. **Charge-le.** Outil `Skill` avec le nom exact. S'il est refusé ou absent, lis le SKILL.md au chemin indiqué et suis-le (ses fichiers voisins se lisent depuis le même dossier).
6. **Rien en local.** Seulement alors, cherche dans l'écosystème public (`npx skills find <termes>`, méthode du skill `find-skills`) et demande l'accord d'Antoine avant toute installation.

## Règles
- Le skill d'un autre employé s'utilise librement ; un outil MCP hors de ta boîte passe par `demander_a` (sa liberté prime).
- Dis en une ligne quel skill tu as retenu et pourquoi.
- Catalogue absent ou périmé : `python3 -I <dossier du mod equipe-ia>/scripts/catalogue.py`.
