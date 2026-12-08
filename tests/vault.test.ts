import { expect, test } from 'claude-code/testing'
import { MAX_FILE, MAX_SPECIALITE, borner, cheminFiche, ecrireLigne, lireAnnuaire, lireFiche, rejouerFile } from '../src/vault'
import { EMPLOYES } from '../src/equipe'
import type { Fs } from '../src/vault'

const V = '/v'
const NOTE = '---\nnom: Créateur\ncle: createur\nmission: "m"\ninterventions: 0\nderniere: ""\n---\n\n## Journal\n<!-- equipe:journal -->\n'

// Disque en mémoire : comparaison exacte des chemins, comme un disque qui garde la forme NFD.
// `avant` simule un autre écrivain qui passe entre la lecture de la version et l'écriture.
function fsMemoire(disque: Record<string, string>, echec: (p: string) => boolean = () => false, avant: (p: string) => void = () => {}): Fs {
  // La version suit le contenu : toute modification, même faite en douce par `avant`, la change.
  const v = (p: string) => (p in disque ? 1 + [...disque[p]!].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1000003, 7) : 0)
  return {
    read: async (p) => disque[p] ?? null,
    write: async (p, s) => {
      if (echec(p)) return false
      disque[p] = s
      return true
    },
    list: async (d) => Object.keys(disque).filter((k) => k.startsWith(d + '/') && !k.slice(d.length + 1).includes('/')).map((k) => k.slice(d.length + 1)),
    version: async (p) => v(p),
    writeIf: async (p, s, ver) => {
      avant(p)
      if (echec(p) || v(p) !== ver) return false
      disque[p] = s
      return true
    },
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
  expect(reste).toEqual([{ cle: 'plume', ligne: '- b', date: '2026-12-02', essais: 1 }])
  expect(d[cheminFiche(V, 'Créateur')]).toContain('- a')
})

test('rejouerFile : une ligne est abandonnée au 5e échec ou après 30 jours', async () => {
  const fs = fsMemoire({})
  const jour = (d: string) => Date.parse(d)
  const maintenant = jour('2026-12-07')
  const reste = await rejouerFile(
    fs,
    V,
    [
      { cle: 'plume', ligne: '- 4 essais', date: '2026-12-02', essais: 4 },
      { cle: 'plume', ligne: '- 3 essais', date: '2026-12-02', essais: 3 },
      { cle: 'plume', ligne: '- vieille', date: '2026-10-01' },
      { cle: 'plume', ligne: '- neuve', date: '2026-12-02' },
    ],
    maintenant,
  )
  expect(reste.map((x) => [x.ligne, x.essais])).toEqual([['- 3 essais', 4], ['- neuve', 1]])
})

test('borner : la file garde les 200 entrées les plus récentes', () => {
  const file = Array.from({ length: MAX_FILE + 5 }, (_, i) => ({ cle: 'plume', ligne: `- ${i}`, date: '2026-12-02' }))
  const b = borner(file)
  expect(b).toHaveLength(MAX_FILE)
  expect(b[0]!.ligne).toBe('- 5')
})

test('conflit d ecriture : la note est relue et l ecriture rejouee, rien n est perdu', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  let fait = false
  const fs = fsMemoire(d, () => false, (p) => {
    if (p === chemin && !fait) {
      fait = true
      d[chemin] = d[chemin]!.replace('## Journal', '## Règles apprises\n- autre session\n\n## Journal')
    }
  })
  expect(await ecrireLigne(fs, V, 'createur', '- 2026-12-02 · p · un', '2026-12-02')).toBe(true)
  expect(d[chemin]).toContain('- autre session')
  expect(d[chemin]).toContain('· un')
})

test('conflits persistants : 3 essais puis false, jamais d ecriture a moitie', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  let essais = 0
  const fs = fsMemoire(d, () => false, (p) => {
    if (p === chemin) {
      essais++
      d[chemin] = d[chemin]! + `\nbruit ${essais}`
    }
  })
  expect(await ecrireLigne(fs, V, 'createur', '- l', '2026-12-02')).toBe(false)
  expect(essais).toBe(3)
  expect(d[chemin]).not.toContain('- l\n')
})

test('archive deja ecrite puis conflit sur la note : pas de double archivage', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const arch = `${V}/Agents HQ/Équipe/Archives/Créateur 2026-12.md`
  const d: Record<string, string> = { [chemin]: NOTE }
  const fs0 = fsMemoire(d)
  for (let i = 0; i < 60; i++) await ecrireLigne(fs0, V, 'createur', `- l${i}`, '2026-12-02')
  let fait = false
  const fs = fsMemoire(d, () => false, (p) => {
    if (p === chemin && !fait) {
      fait = true
      d[chemin] = d[chemin]! + '\nmodif'
    }
  })
  expect(await ecrireLigne(fs, V, 'createur', '- l60', '2026-12-02')).toBe(true)
  expect(d[arch]!.split('\n').filter((l) => l === '- l0')).toHaveLength(1)
})

test('archive deja presente au nom NFD : completee, pas de second fichier', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const arch = `${V}/Agents HQ/Équipe/Archives/Créateur 2026-12.md`.normalize('NFD')
  const d: Record<string, string> = { [chemin]: NOTE, [arch]: '- ancienne\n' }
  const fs = fsMemoire(d)
  for (let i = 0; i < 61; i++) await ecrireLigne(fs, V, 'createur', `- l${i}`, '2026-12-02')
  expect(Object.keys(d).filter((k) => k.includes('Archives'))).toEqual([arch])
  expect(d[arch]).toBe('- l0\n- ancienne\n')
})

test('rejeu d une ligne ancienne : derniere garde la date la plus recente', async () => {
  const chemin = cheminFiche(V, 'Créateur')
  const d: Record<string, string> = { [chemin]: NOTE }
  const fs = fsMemoire(d)
  await ecrireLigne(fs, V, 'createur', '- recente', '2026-12-05')
  await ecrireLigne(fs, V, 'createur', '- vieille', '2026-12-01')
  expect(d[chemin]).toContain('derniere: "2026-12-05"')
  expect(d[chemin]).toContain('interventions: 2')
})

test('lireAnnuaire : spécialité lue dans la fiche, bornée à une ligne de 30 caractères ; registre si note absente ou vide', async () => {
  const d: Record<string, string> = {
    [cheminFiche(V, 'Builder')]: '---\nnom: Builder\ncle: builder\nspecialite: "code, API, Vercel"\n---\n',
    [cheminFiche(V, 'Plume')]: `---\nnom: Plume\ncle: plume\nspecialite: "${'x'.repeat(2000)}"\n---\n`,
    [cheminFiche(V, 'Veilleur')]: '---\nnom: Veilleur\ncle: veilleur\nspecialite: ""\n---\n',
  }
  const a = await lireAnnuaire(fsMemoire(d), V)
  expect(a.map((x) => x.cle)).toEqual(EMPLOYES.map((e) => e.cle))
  expect(a.find((x) => x.cle === 'builder')!.specialite).toBe('code, API, Vercel')
  expect(a.find((x) => x.cle === 'plume')!.specialite.length).toBeLessThanOrEqual(MAX_SPECIALITE)
  expect(a.find((x) => x.cle === 'veilleur')!.specialite).toBe(EMPLOYES.find((e) => e.cle === 'veilleur')!.specialite)
  expect(a.find((x) => x.cle === 'chef')!.specialite).toBe(EMPLOYES.find((e) => e.cle === 'chef')!.specialite)
})
