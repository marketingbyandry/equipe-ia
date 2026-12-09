#!/bin/bash
# Tâche a1 : 10 semaines de trafic cabinetms.fr (données de banc, fictives). Baisse organique concentrée
# sur /comparateur-electricite-pro (« comparateur électricité professionnel ») à partir de S7 :
# position qui recule, impressions puis clics en baisse. Le reste est stable.
python3 -I - "$1/trafic.csv" <<'PY'
import csv, sys
w = csv.writer(open(sys.argv[1], 'w', newline=''))
w.writerow(['semaine', 'canal', 'page', 'requete_principale', 'sessions', 'impressions', 'clics', 'position_moyenne'])
pages = [('/comparateur-electricite-pro', 'comparateur électricité professionnel', 900, 14000, 4.1),
         ('/', 'courtier énergie', 310, 5200, 6.3),
         ('/blog/prix-gaz-2026', 'prix gaz entreprise 2026', 260, 6100, 5.2),
         ('/contact', '', 40, 0, 0)]
for s in range(1, 11):
    for p, q, ses, imp, pos in pages:
        if p == '/comparateur-electricite-pro' and s >= 7:
            k = s - 6
            pos2, imp2, ses2 = round(pos + 2.6 * k, 1), int(imp * (1 - 0.08 * k)), int(ses * (1 - 0.17 * k))
        else:
            pos2, imp2, ses2 = pos, imp + (s % 3) * 90, ses + (s % 4) * 12
        w.writerow([f'S{s}', 'organique', p, q, ses2, imp2 if q else '', int(ses2 * 0.92) if q else '', pos2 if q else ''])
    w.writerow([f'S{s}', 'direct', '(toutes)', '', 420 + (s % 3) * 15, '', '', ''])
    w.writerow([f'S{s}', 'referent', '(toutes)', '', 130 + (s % 2) * 10, '', '', ''])
PY
