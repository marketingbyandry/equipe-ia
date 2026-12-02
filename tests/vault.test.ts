import { expect, test } from 'claude-code/testing'
import { cheminFiche, ecrireLigne, lireFiche, rejouerFile } from '../src/vault'
import type { Fs } from '../src/vault'

const V = '/v'
const NOTE = '---\nnom: Créateur\ncle: createur\nmission: "m"\ninterventions: 0\nderniere: ""\n---\n\n## Journal\n<!-- equipe:journal -->\n'

// Disque en mémoire : comparaison exacte des chemins, comme un disque qui garde la forme NFD.
function fsMemoire(disque: Record<string, string>, echec: (p: string) => boolean = () => false): Fs {
  return {
    read: async (p) => disque[p] ?? null,
    write: async (p, s) => {
      if (echec(p)) return false
      disque[p] = s
      return true
    },
    list: async (d) => Object.keys(disque).filter((k) => k.startsWith(d + '/') && !k.slice(d.length + 1).includes('/')).map((k) => k.slice(d.length + 1)),
  }
}

test('cheminFiche : NFC', () => {
  expect(cheminFiche(V, 'Créateur')).toBe('/v/Agents HQ/Équipe/Créateur.md')
})

test('note au nom NFD sur le disque : trouvee', async () => {
  const d = { [`${V}/Agents HQ/Équipe`.normalize('NFC') + '/' + 'Créateur.md'.normalize('NFD')]: NOTE }
  const f = await lireFiche(fsMemoire(d), V, 'createur')
  expect(f.lisible).toBe(true)
  expect(f.nom).toBe('Créateur')
})

test('dossier ET note en NFD : trouvee', async () => {
  const d = { [`${V}/Agents HQ/Équipe/Créateur.md`.normalize('NFD')]: NOTE }
  expect((await lireFiche(fsMemoire(d), V, 'createur')).lisible).toBe(true)
})

test('note absente : lisible false, mission de la table', async () => {
  const f = await lireFiche(fsMemoire({}), V, 'plume')
  expect(f.lisible).toBe(false)
  expect(f.nom).toBe('Plume')
  expect(f.mission).toBe('textes, pages, Playbook, documents')
  expect(f.liberte).toBe('autonome')
})

test('deux ecritures, note modifiee entre les deux : tout est conserve', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  const fs = fsMemoire(d)
  expect(await ecrireLigne(fs, V, 'createur', '- 2026-12-02 · p · un', '2026-12-02')).toBe(true)
  d[chemin] = d[chemin]!.replace('## Journal', '## Règles apprises\n- ajoutée à la main\n\n## Journal')
  expect(await ecrireLigne(fs, V, 'createur', '- 2026-12-02 · p · deux', '2026-12-02')).toBe(true)
  const md = d[chemin]!
  expect(md).toContain('- ajoutée à la main')
  expect(md).toContain('- 2026-12-02 · p · un')
  expect(md.indexOf('· deux')).toBeLessThan(md.indexOf('· un'))
  expect(md).toContain('interventions: 2')
})

test('ecriture qui echoue : false', async () => {
  const d = { [cheminFiche(V, 'Créateur')]: NOTE }
  expect(await ecrireLigne(fsMemoire(d, () => true), V, 'createur', '- l', '2026-12-02')).toBe(false)
})

test('note absente ou illisible : false, rien ecrit', async () => {
  const d: Record<string, string> = { [cheminFiche(V, 'Plume')]: 'pas de frontmatter\n' }
  const fs = fsMemoire(d)
  expect(await ecrireLigne(fs, V, 'plume', '- l', '2026-12-02')).toBe(false)
  expect(await ecrireLigne(fs, V, 'builder', '- l', '2026-12-02')).toBe(false)
  expect(d[cheminFiche(V, 'Plume')]).toBe('pas de frontmatter\n')
  expect(Object.keys(d)).toHaveLength(1)
})

test('au-dela de 60 lignes : la plus ancienne va dans l archive du mois, en tete', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  const arch = `${V}/Agents HQ/Équipe/Archives/Créateur 2026-12.md`
  d[arch] = '- ancienne\n'
  const fs = fsMemoire(d)
  for (let i = 0; i < 61; i++) expect(await ecrireLigne(fs, V, 'createur', `- l${i}`, '2026-12-02')).toBe(true)
  expect(d[arch]).toBe('- l0\n- ancienne\n')
  expect(d[chemin]).not.toContain('- l0\n')
  expect(d[chemin]).toContain('- l60\n')
})

test('archive impossible a ecrire : note intacte, false', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  const fs = fsMemoire(d, (p) => p.includes('/Archives/'))
  for (let i = 0; i < 60; i++) await ecrireLigne(fs, V, 'createur', `- l${i}`, '2026-12-02')
  const avant = d[chemin]
  expect(await ecrireLigne(fs, V, 'createur', '- l60', '2026-12-02')).toBe(false)
  expect(d[chemin]).toBe(avant)
})

test('rejouerFile : renvoie ce qui reste en echec', async () => {
  const d = { [cheminFiche(V, 'Créateur')]: NOTE }
  const fs = fsMemoire(d)
  const reste = await rejouerFile(fs, V, [
    { cle: 'createur', ligne: '- a', date: '2026-12-02' },
    { cle: 'plume', ligne: '- b', date: '2026-12-02' },
  ])
  expect(reste).toEqual([{ cle: 'plume', ligne: '- b', date: '2026-12-02' }])
  expect(d[cheminFiche(V, 'Créateur')]).toContain('- a')
})
