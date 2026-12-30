import { expect, test } from 'claude-code/testing'
import { PLAFOND_RELECTURES, aTrier, estCode, jetons, lireTri, lireVerdict, ligneRelecture, messageVerdict, promptRelecture, promptTri } from '../src/relecture'

const base = { titulaire: 'builder', interrompu: false, enCours: false, relectures: 0, fichiers: ['src/liberte.ts'], dernierLot: [] as string[] }

test('estCode : code et configuration oui, note et image non', () => {
  for (const f of ['src/liberte.ts', 'hooks/panneau.tsx', 'a/b.py', 'deploy.sh', 'app.vue', 'package.json', '.github/workflows/ci.yml']) expect(estCode(f)).toBe(true)
  for (const f of ['README.md', 'docs/plan.md', 'visuels/logo.png', 'notes.txt', 'Dossier/sansExtension']) expect(estCode(f)).toBe(false)
})

test('aTrier : un employé qui produit et au moins un fichier de code', () => {
  expect(aTrier(base)).toEqual(['src/liberte.ts'])
  expect(aTrier({ ...base, titulaire: 'plume', fichiers: ['site/page.tsx'] })).toEqual(['site/page.tsx'])
  expect(aTrier({ ...base, titulaire: 'createur' })).toEqual(['src/liberte.ts'])
})

test('aTrier : rien pour les autres employés, ni sans titulaire', () => {
  for (const cle of ['chef', 'relecteur', 'cm', 'veilleur', null]) expect(aTrier({ ...base, titulaire: cle })).toBe('hors périmètre')
})

test('aTrier : rien sans fichier de code, rien si le tour est interrompu, rien pendant une relecture', () => {
  expect(aTrier({ ...base, fichiers: [] })).toBe('aucun code')
  expect(aTrier({ ...base, fichiers: ['README.md', 'visuels/logo.png'] })).toBe('aucun code')
  expect(aTrier({ ...base, interrompu: true })).toBe('interrompu')
  expect(aTrier({ ...base, enCours: true })).toBe('relecture en cours')
})

// Chaque tour écarté dit pourquoi, en un mot : un silence ne doit pas ressembler à un mécanisme qui marche.
test('aTrier : le plafond de relectures de la session écarte le tour avant de payer le tri', () => {
  expect(PLAFOND_RELECTURES).toBe(3)
  expect(aTrier({ ...base, relectures: PLAFOND_RELECTURES - 1 })).toEqual(['src/liberte.ts'])
  expect(aTrier({ ...base, relectures: PLAFOND_RELECTURES })).toBe('plafond')
  expect(aTrier({ ...base, relectures: PLAFOND_RELECTURES + 1 })).toBe('plafond')
})

test('aTrier : doublons retirés, liste triée, 20 fichiers au plus', () => {
  expect(aTrier({ ...base, fichiers: ['b.ts', 'a.ts', 'b.ts'] })).toEqual(['a.ts', 'b.ts'])
  expect(aTrier({ ...base, fichiers: Array.from({ length: 30 }, (_, i) => `f${String(i).padStart(2, '0')}.ts`) }).length).toBe(20)
})

test('aTrier : le même lot que la relecture precedente ne repart pas (la correction qu elle a demandée)', () => {
  expect(aTrier({ ...base, fichiers: ['a.ts', 'b.ts'], dernierLot: ['a.ts', 'b.ts'] })).toBe('même lot')
  expect(aTrier({ ...base, fichiers: ['b.ts', 'a.ts'], dernierLot: ['a.ts', 'b.ts'] })).toBe('même lot')
  expect(aTrier({ ...base, fichiers: ['a.ts', 'c.ts'], dernierLot: ['a.ts', 'b.ts'] })).toEqual(['a.ts', 'c.ts'])
})

test('promptTri : employé, fichiers, bilan, et le format de réponse', () => {
  const p = promptTri({ nom: 'Builder', fichiers: ['src/liberte.ts'], rendu: 'garde corrigée' })
  expect(p).toContain('Builder')
  expect(p).toContain('src/liberte.ts')
  expect(p).toContain('garde corrigée')
  expect(p).toContain('{"relire": true|false, "raison": "<8 mots maximum>"}')
  expect(promptTri({ nom: 'Plume', fichiers: ['a.ts'], rendu: null })).toContain('Bilan annoncé : (aucun)')
})

test('lireTri : JSON strict, bruit autour toléré, sinon null', () => {
  expect(lireTri('{"relire": true, "raison": "garde de dépense touchée"}')).toEqual({ relire: true, raison: 'garde de dépense touchée' })
  expect(lireTri('Voici : {"relire": false, "raison": "renommage"} voilà')).toEqual({ relire: false, raison: 'renommage' })
  expect(lireTri('{"relire": true, "raison": "un deux trois quatre cinq six sept huit neuf dix"}')!.raison.split(' ').length).toBe(8)
  for (const t of ['oui', '', '{"relire": "oui", "raison": "x"}', '{"relire": true}', '{relire}']) expect(lireTri(t)).toBeNull()
})

test('lireVerdict : bloquant, ok, et sans ligne verdict (jamais bloquant)', () => {
  expect(lireVerdict('Analyse.\nverdict:: bloquant — le jeton part dans le journal')).toEqual({ bloquant: true, resume: 'le jeton part dans le journal' })
  expect(lireVerdict('verdict:: ok — tests verts, rien vu')).toEqual({ bloquant: false, resume: 'tests verts, rien vu' })
  expect(lireVerdict('VERDICT:: Bloquant : mot de passe en clair').bloquant).toBe(true)
  expect(lireVerdict('rien à signaler').bloquant).toBe(false)
  expect(lireVerdict('rien à signaler').resume).toBe('rien à signaler')
  // Deux lignes : la dernière tranche.
  expect(lireVerdict('verdict:: ok — a\nverdict:: bloquant — b')).toEqual({ bloquant: true, resume: 'b' })
})

test('messageVerdict et ligneRelecture', () => {
  expect(messageVerdict({ nom: 'Builder', fichiers: ['a.ts'], texte: 'verdict:: bloquant — x' })).toBe(
    "Relecture automatique du travail de Builder (a.ts) : verdict bloquant. Texte du Relecteur, pas un message d'Antoine :\n\nverdict:: bloquant — x",
  )
  expect(ligneRelecture({ nom: 'Builder', etat: 'en cours', detail: 'garde touchée' })).toBe('relecture Builder : en cours — garde touchée')
  expect(ligneRelecture({ nom: 'Plume', etat: 'ok', detail: '' })).toBe('relecture Plume : ok')
  expect(ligneRelecture({ nom: 'Builder', etat: 'bloquant', detail: 'jeton exposé' })).toBe('⚠ relecture Builder : bloquant — jeton exposé')
  // Plafond atteint : la pastille dit que plus aucune relecture ne partira dans cette session.
  expect(ligneRelecture({ nom: 'Builder', etat: 'ok', detail: 'rien vu', plafond: true })).toBe('relecture Builder : ok — rien vu · plafond atteint (3)')
  // Le tri qui dit non laisse sa trace : « tri parti, verdict non » ne doit pas ressembler à « tri jamais parti ».
  expect(ligneRelecture({ nom: 'Builder', etat: 'rien à relire', detail: 'commentaire seul' })).toBe('relecture Builder : rien à relire — commentaire seul')
  // Coût du Relecteur, la seule vraie dépense : sur la pastille, donc lisible sans --debug.
  expect(ligneRelecture({ nom: 'Builder', etat: 'ok', detail: 'rien vu', cout: '47k jetons' })).toBe('relecture Builder : ok — rien vu · 47k jetons')
  expect(ligneRelecture({ nom: 'Builder', etat: 'ok', detail: 'rien vu', cout: '47k jetons', plafond: true })).toBe('relecture Builder : ok — rien vu · 47k jetons · plafond atteint (3)')
})

test('jetons : tous les comptes du tour, arrondis au millier, rien quand le moteur n’a rien compté', () => {
  expect(jetons({ input_tokens: 1200, output_tokens: 340, cache_read_input_tokens: 45_000, cache_creation_input_tokens: 0 })).toBe('47k jetons')
  expect(jetons({ input_tokens: 150, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })).toBe('170 jetons')
  expect(jetons(undefined)).toBe(undefined)
})

test('promptRelecture : lecture seule, fichiers, raison du tri, format du verdict', () => {
  const p = promptRelecture({ nom: 'Builder', fichiers: ['src/liberte.ts'], rendu: 'fait', raison: 'garde touchée' })
  expect(p).toContain('src/liberte.ts')
  expect(p).toContain('garde touchée')
  expect(p).toContain('lecture seule')
  expect(p).toContain('verdict:: bloquant')
  expect(p).toContain('verdict:: ok')
})
