import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Combo } from '../types'
import { anciennete, compterRestes } from '../src/affichage'
import { COMBINAISONS, EMPLOYES } from '../src/equipe'
import { chaine, nomDe } from '../src/reveil'
import { empruntsValides } from '../src/filtrage'
import { lireFiche } from '../src/vault'
import { basculerCarrefours, carrefoursActifs } from './carrefours'
import { PANNEAU, aujourdhui, autoActif, basculerAuto, basculerFiltrage, modeFiltrage, demarrerCombo, employe, fsDe, majAccords, passer, proc, rafraichir, reveiller, suspendreSiRemplace, tronquer } from './actions'
import type { Dollar, ModeFiltrage } from './actions'

const NOM_MODE: Record<ModeFiltrage, string> = { priorite: 'priorité', strict: 'strict', non: 'non' }

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const combo = atom({ plugin: 'equipe-ia', key: 'combo' } as const, null as Combo | null, { shape: 'combo-1' })
const ignores = atom({ plugin: 'equipe-ia', key: 'ignores' } as const, [] as string[], { shape: 'ignores-1' })
const suggestion = atom({ plugin: 'equipe-ia', key: 'suggestion' } as const, null)
const passage = atom({ plugin: 'equipe-ia', key: 'passage' } as const, false)
const enCours = atom({ plugin: 'equipe-ia', key: 'enCours' } as const, [] as string[], { shape: 'en-cours-1' })
const memos = atom({ plugin: 'equipe-ia', key: 'memos' } as const, {} as Record<string, string>, { shape: 'memos-1' })
const onglet = atom({ plugin: 'equipe-ia', key: 'onglet' } as const, 'employes')
const relecture = atom({ plugin: 'equipe-ia', key: 'relecture' } as const, null)
const rev = atom({ plugin: 'equipe-ia', key: 'rev' } as const, 0)

function suivant(c: Combo): string {
  const m = COMBINAISONS.find((x) => x.id === c.id)?.maillons[c.index + 1]
  return m === undefined ? 'Terminer' : `Passer à ${nomDe(m)}`
}

// Une action du panneau : une erreur est journalisée (jamais propagée), et le panneau se redessine toujours.
async function agir($: Dollar, nom: string, tache: () => Promise<void>): Promise<void> {
  try {
    await tache()
  } catch (err) {
    try {
      $.ui.log(`equipe-ia: panneau ${nom} ${String(err)}`, { to: 'debug' })
    } catch {
      // moteur déjà arrêté : rien à faire
    }
  }
  await rafraichir($)
}

// Restes ouverts de Jarvis (lecture seule) ; null si aucun RESTES.md.
async function restesJarvis($: Dollar): Promise<number | null> {
  const fs = fsDe($)
  const dossier = ((await $.env.get('HOME')) ?? '') + '/.aos-employes'
  let total: number | null = null
  for (const nom of await fs.list(dossier)) {
    const md = await fs.read(`${dossier}/${nom}/RESTES.md`)
    if (md !== null) total = (total ?? 0) + compterRestes(md)
  }
  return total
}

export function enregistrerPanneau(on: Parameters<Register>[0]): void {
  on('ui.render', { component: 'Pane', requestId: PANNEAU }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    await read($, rev)
    const cle = await read($, titulaire)
    const c = await read($, combo)
    const actif = employe(cle)
    const travaux = await read($, enCours)
    // Relecture concurrente : son état reste ici, sauf un verdict bloquant, qui entre aussi dans le fil.
    const relu = await read($, relecture)
    // Mémos en attente de reprise : celui du titulaire a été consommé à son réveil, sa ligne n'en porte pas.
    const notes = await read($, memos)
    const fs = fsDe($)
    const fiches = await Promise.all(EMPLOYES.map((x) => lireFiche(fs, proc.vault, x.cle)))
    const restes = await restesJarvis($)
    const aujourd = aujourdhui()
    const ongletCourant = await read($, onglet)
    const auto = await autoActif($)
    const filtrage = await modeFiltrage($)
    const carrefours = await carrefoursActifs($)
    const empruntsIgnores = empruntsValides(fiches[EMPLOYES.findIndex((x) => x.cle === cle)]?.emprunts ?? []).ignores

    const ligne = (i: number) => {
      const emp = EMPLOYES[i]!
      const f = fiches[i]!
      const detail = [emp.mission, emp.liberte !== 'autonome' ? emp.liberte : null, anciennete(f.derniere, aujourd), f.lisible ? null : 'fiche manquante'].filter(Boolean).join(' · ')
      return (
        <Box key={emp.cle} flexDirection="column">
          <Box>
            {emp.cle === cle && <Text bold>◆ {emp.nom} </Text>}
            <Button
              key={`emp-${emp.cle}`}
              label={emp.cle === cle ? 'Libérer' : emp.nom}
              variant={emp.cle === cle ? undefined : 'primary'}
              onPress={() => agir($, 'employe', async () => {
                await suspendreSiRemplace($)
                await reveiller($, emp.cle === cle ? null : emp.cle)
              })}
            />
          </Box>
          <Text dimColor>{detail}</Text>
          {notes[emp.cle] !== undefined && <Text dimColor>{`en pause : ${tronquer(notes[emp.cle]!.replace(/\s+/g, ' '), 70)}`}</Text>}
        </Box>
      )
    }
    const groupe = (niveau: string) => EMPLOYES.map((x, i) => (x.niveau === niveau ? ligne(i) : null))

    return (
      <Box flexDirection="column">
        <Text bold>{cle !== null ? `titulaire : ${actif?.nom ?? cle}` : c !== null ? 'À toi' : 'aucun titulaire'}</Text>
        {empruntsIgnores.length > 0 && <Text key="emprunts-ignores">{`⚠ Emprunts ignorés (écriture, envoi ou dépense) : ${empruntsIgnores.join(', ')}`}</Text>}
        {travaux.map((t, i) => (
          <Text key={`en-cours-${i}`} dimColor>{`en cours : ${t}`}</Text>
        ))}
        {relu !== null && <Text key="relecture" dimColor={!relu.startsWith('⚠')}>{relu}</Text>}
        {actif?.liberte === 'demande-d-abord' && (
          <Box>
            <Button key="autoriser" label="Autoriser une publication" onPress={() => agir($, 'autoriser', () => majAccords($, true))} />
            <Button key="autoriser-envoi" label="Autoriser un envoi" onPress={() => agir($, 'autoriser-envoi', () => majAccords($, true, true))} />
          </Box>
        )}
        <Button key="auto" label={`Auto : ${auto ? 'oui' : 'non'}`} variant={auto ? 'primary' : undefined} onPress={() => agir($, 'auto', () => basculerAuto($))} />
        <Button key="filtrage" label={`Filtrage : ${NOM_MODE[filtrage]} (au prochain envoi ou à la compaction)`} variant={filtrage !== 'non' ? 'primary' : undefined} onPress={() => agir($, 'filtrage', () => basculerFiltrage($))} />
        <Button key="carrefours" label={`Carrefours : ${carrefours ? 'oui' : 'non'}`} variant={carrefours ? 'primary' : undefined} onPress={() => agir($, 'carrefours', () => basculerCarrefours($))} />
        <Box>
          <Button key="onglet-employes" label="Employés" variant={ongletCourant === 'employes' ? 'primary' : undefined} onPress={() => agir($, 'onglet', () => update($, onglet, () => 'employes').then(() => undefined))} />
          <Button key="onglet-combinaisons" label="Combinaisons" variant={ongletCourant === 'combinaisons' ? 'primary' : undefined} onPress={() => agir($, 'onglet', () => update($, onglet, () => 'combinaisons').then(() => undefined))} />
        </Box>
        {ongletCourant === 'employes' ? (
          <Box flexDirection="column">
            <Text bold>Visionnaire</Text>
            <Text>Toi</Text>
            <Text bold>Managers</Text>
            {groupe('manager')}
            <Text bold>Techniciens</Text>
            {groupe('technicien')}
            {restes !== null && <Text dimColor>{`Jarvis · ${restes} ${restes === 1 ? 'reste ouvert' : 'restes ouverts'}`}</Text>}
          </Box>
        ) : (
          <Box flexDirection="column">
            {c !== null && (
              <Box flexDirection="column">
                <Text>{chaine(c)}</Text>
                <Button key="passer" label={suivant(c)} variant="primary" onPress={() => agir($, 'passer', () => passer($))} />
              </Box>
            )}
            {COMBINAISONS.map((x) => (
              <Box key={x.id} flexDirection="column">
                <Button key={`combo-${x.id}`} label={`${x.recommandee ? '★ ' : ''}${x.nom}`} onPress={() => agir($, 'combo', () => demarrerCombo($, x.id))} />
                <Text dimColor>{x.maillons.map(nomDe).join(' → ')}</Text>
              </Box>
            ))}
          </Box>
        )}
      </Box>
    )
  })

  // Bande au-dessus de la saisie : propose, ne change jamais de titulaire sans clic.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, suggestion)
    const c = await read($, combo)
    const p = (await read($, passage)) && c !== null
    if (e.props.hasSurvey || (s === null && !p)) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    if (p && c !== null) {
      return (
        <Box>
          <Text>{`${suivant(c)} ? `}</Text>
          <Button key="passer-bande" label="Passer" variant="primary" onPress={() => agir($, 'passer-bande', () => passer($))} />
          <Button key="ignorer-passage" label="Ignorer" onPress={() => agir($, 'ignorer-passage', () => update($, passage, () => false).then(() => undefined))} />
        </Box>
      )
    }
    if (s === null) return next(e)
    return (
      <Box>
        <Text>{`${employe(s)?.nom ?? s} ? `}</Text>
        <Button key="reveiller" label="Réveiller" variant="primary" onPress={() => agir($, 'reveiller', async () => {
          await suspendreSiRemplace($)
          await reveiller($, s)
        })} />
        <Button
          key="ignorer"
          label="Ignorer"
          onPress={() =>
            agir($, 'ignorer', async () => {
              await update($, ignores, (l) => [...l, s])
              await update($, suggestion, () => null)
            })
          }
        />
      </Box>
    )
  })
}
