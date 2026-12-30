import type { Boite, Combo } from '../types'
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'
import type { Liberte } from '../src/fiche'
import { EMPLOYES, employePourAgent, lireArobase } from '../src/equipe'
import { choisirAuto, choisirParComprehension, comprendre, trancherEgalite } from '../src/auto'
import { titrePr } from '../src/carrefours'
import { VIDE } from '../src/etat'
import { extraireFait, extrairePr, ligneDelegation, nomProjet } from '../src/journal'
import { agitMcp, ajouterTrailer, decider, estAccordEnvoi, estAccordPublication, estEnvoi, estPublication, plusStricte, refusAppele, refusHorsBoite } from '../src/liberte'
import { estPassage, suggerer } from '../src/suggestion'
import { lireFiche } from '../src/vault'
import { filtrerInstructionsMcp, filtrerListeSkills, agentOffert, outilOffert } from '../src/filtrage'
import { PANNEAU, boiteDe, figerFiltre, figerSocle, autoActif, consommerAccord, majAccords, noterRefus, perimerAccords, identifierSousAgent, releverAgents, ecrireAutoSession, figerSection, aujourdhui, employe, ecrireOuFile, fsDe, journaliserSession, lireAutoSession, proc, purgerAttentes, rafraichir, rejouer, restaurer, reveiller, suspendreSiRemplace, tronquer } from './actions'
import type { Dollar } from './actions'
import { SPEC_OUTIL, enregistrerCommande, enregistrerEquipe, finirTour, lignesEnCours, rendreAppel } from './commande'
import { alerteCollision, carrefourMessage, carrefourSousAgent, fermerSession, finSousAgent, presenceSousAgent, purgerTraces, traceFichier, traceRendu } from './carrefours'
import { enregistrerPanneau } from './panneau'
import { oublierPlafond, oublierRelectures, rendreRelecture, surFinDeTour } from './relecture'

// Atomes d'état : le scan du moteur exige une déclaration locale dans chaque fichier qui les lit ou les écrit.
const titulaire = atom({ plugin: 'equipe-ia', key: 'titulaire' } as const, null)
const combo = atom({ plugin: 'equipe-ia', key: 'combo' } as const, null as Combo | null, { shape: 'combo-1' })
const ignores = atom({ plugin: 'equipe-ia', key: 'ignores' } as const, [] as string[], { shape: 'ignores-1' })
const sectionFigee = atom({ plugin: 'equipe-ia', key: 'section' } as const, null)
const libertePosee = atom({ plugin: 'equipe-ia', key: 'liberte' } as const, null)
const suggestion = atom({ plugin: 'equipe-ia', key: 'suggestion' } as const, null)
const passage = atom({ plugin: 'equipe-ia', key: 'passage' } as const, false)
const depuisReveil = atom({ plugin: 'equipe-ia', key: 'depuisReveil' } as const, VIDE, { shape: 'depuis-reveil-1' })
const memos = atom({ plugin: 'equipe-ia', key: 'memos' } as const, {} as Record<string, string>, { shape: 'memos-1' })
const contextePending = atom({ plugin: 'equipe-ia', key: 'contextePending' } as const, false)
// Dernière section de réveil vue par le modèle : celle du premier compose (prompt système figé), puis celle jointe à un message ('' : composé sans section ; null : rien encore, ou compactage).
const composee = atom({ plugin: 'equipe-ia', key: 'composee' } as const, null)
const enCours = atom({ plugin: 'equipe-ia', key: 'enCours' } as const, [] as string[], { shape: 'en-cours-1' })
const appelsInternes = atom({ plugin: 'equipe-ia', key: 'appelsInternes' } as const, 0)
const filtre = atom({ plugin: 'equipe-ia', key: 'filtre' } as const, null as Boite | null, { shape: 'filtre-1' })
const filtreStrict = atom({ plugin: 'equipe-ia', key: 'filtreStrict' } as const, false)
const panneauOuvert = atom({ plugin: 'equipe-ia', key: 'panneauOuvert' } as const, false)

function log($: Dollar, nom: string, err: unknown): void {
  try {
    $.ui.log(`equipe-ia: ${nom} ${String(err)}`, { to: 'debug' })
  } catch {
    // moteur déjà arrêté : rien à faire
  }
}

// Mode Auto : Haiku comprend la demande ; s'il échoue, secours par mots-clés (arbitre Haiku en cas d'égalité), seulement s'il y a un titulaire. Même chemin que le clic ; rend true si la bascule a eu lieu.
async function tenterAuto($: Dollar, texte: string, ancien: string | null): Promise<boolean> {
  if (!(await autoActif($)) || (await read($, combo)) !== null) return false
  const { suspendu, compteur, precedent, retourInterdit } = await lireAutoSession($)
  await ecrireAutoSession($, { compteur: compteur + 1, retourInterdit: null })
  if (suspendu) return false
  const fiches = await Promise.all(EMPLOYES.map((x) => lireFiche(fsDe($), proc.vault, x.cle)))
  const etat = { depuisBascule: compteur + 1, suspendu }
  const demander = (maxTokens: number, timeoutMs: number) => async (prompt: string) => {
    const r = await $.model.complete({ model: 'claude-haiku-5-5', prompt, maxTokens, timeoutMs })
    if (!r.isAnswered) throw new Error(r.reason)
    return r.text
  }
  const c = await comprendre(texte, precedent, ancien ?? 'aucun', fiches, demander(60, 2500))
  let cle: string | null = null
  if (c !== null) {
    cle = choisirParComprehension(c, ancien, { suspendu, retourInterdit, interrompus: Object.keys(await read($, memos)) })
  } else if (ancien !== null) {
    const choix = choisirAuto(texte, fiches, ancien, etat)
    cle = choix === null ? null : 'cle' in choix ? choix.cle : await trancherEgalite(texte, choix.egalite, demander(10, 2000))
  }
  if (cle === null) return false
  await ecrireAutoSession($, { compteur: 0, retourInterdit: ancien })
  await reveiller($, cle)
  $.ui.toast(`↪ ${employe(cle)?.nom ?? cle} prend la main · ${[c?.raison, ancien === null ? null : `@${ancien} pour revenir`].filter(Boolean).join(' · ')}`)
  return true
}

// Initialisation du processus : au démarrage de la session, et à nouveau si le mod est rechargé en cours de session
// (fichiers du mod modifiés, changement de branche) : l'état en mémoire (vault, projet, titulaire) repart alors à vide
// et session.start ne repasse pas. Sans elle, demander_a appelle au nom d'Antoine au lieu du titulaire et les libertés ne s'appliquent plus.
async function initialiser($: Dollar, cwd: string): Promise<void> {
  const home = (await $.env.get('HOME')) ?? ''
  // EQUIPE_VAULT : vault de rechange pour ce processus (bancs d'essai : les journaux réels restent intacts).
  const vault = (await $.env.get('EQUIPE_VAULT')) || proc.vaultOption
  proc.vault = vault.startsWith('~') ? home + vault.slice(1) : vault
  proc.aPrevenu = false
  await oublierRelectures($)
  proc.releve = (await $.env.get('EQUIPE_RELEVE_AGENTS')) === '1'
  const depot = await $.session.repo().catch(() => null)
  proc.projet = nomProjet(cwd, depot?.remote ?? null)
  proc.depot = depot?.root ?? null
  await $.command.register({ name: 'equipe', description: 'Ouvre ou ferme le panneau Équipe' })
  await $.tool.register(SPEC_OUTIL)
  await enregistrerEquipe($)
  await rejouer($)
  await restaurer($)
  await purgerTraces($)
}

// Rattrapage après un rechargement : vault vide = processus pas initialisé depuis le dernier chargement du mod.
async function assurerInit($: Dollar): Promise<void> {
  if (proc.vault !== '') return
  await initialiser($, (await $.env.get('PWD')) ?? '')
}

export const register: Register = (on, options) => {
  proc.vaultOption = String(options.vault ?? '~/Documents/Obsidian Vault')
  enregistrerPanneau(on)
  enregistrerCommande(on)

  on('session.start', async ($, e, next) => {
    try {
      await initialiser($, e.cwd)
    } catch (err) {
      log($, 'session.start', err)
    }
    return next(e)
  })

  on('command.run', { command: 'equipe' }, async ($) => {
    try {
      if (await read($, panneauOuvert)) {
        await $.ui.close({ id: PANNEAU })
        await update($, panneauOuvert, () => false)
        return { text: 'Panneau Équipe fermé.' }
      }
      await $.ui.open({ id: PANNEAU, title: 'Équipe' })
      await update($, panneauOuvert, () => true)
      return { text: 'Panneau Équipe ouvert.' }
    } catch (err) {
      log($, 'command.run equipe', err)
      return { text: 'Échec de /equipe, voir le journal de debug.' }
    }
  })

  // Fermé par la personne (Échap) ou par le mod : l'état suit, le prochain /equipe rouvre.
  on('ui.close', async ($, e, next) => {
    if (e.id === PANNEAU) await update($, panneauOuvert, () => false).catch(() => undefined)
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    try {
      await assurerInit($)
      if (e.command !== undefined || e.isMeta !== undefined || !['composer', 'bridge', 'sdk'].includes(e.origin?.kind ?? '')) return next(e)
      let texte = e.text
      await update($, appelsInternes, () => 0)
      const a = lireArobase(texte)
      if (a) {
        await suspendreSiRemplace($)
        await reveiller($, a.cle)
        if (a.reste === '') return { drop: `${employe(a.cle)?.nom ?? a.cle} réveillé : écris la suite de ta demande.` }
        texte = a.reste
      }
      await majAccords($, estAccordPublication(texte) || estAccordEnvoi(texte), estAccordEnvoi(texte))
      // Avant le premier message du titulaire : la passation journalise le sortant sans ce message, qui appartient à l'entrant.
      const bascule =
        a === null &&
        (await tenterAuto($, texte, await read($, titulaire)).catch((err) => {
          log($, 'auto', err)
          return false
        }))
      // Le message devient « précédent » quel que soit le chemin (@nom, Auto coupé, combinaison).
      await ecrireAutoSession($, { precedent: tronquer(texte, 300) }).catch((err) => log($, 'auto/precedent', err))
      const cle = await read($, titulaire)
      if (cle === null) await figerSocle($).catch((err) => log($, 'filtrage/socle', err))
      if (cle !== null) await update($, depuisReveil, (d) => (d.premierMessage === null ? { ...d, premierMessage: tronquer(texte, 100) } : d))
      // Hors bascule Auto, jamais de changement de titulaire ici : seulement une proposition que la bande affiche.
      if (bascule) {
        // reveiller a déjà vidé la suggestion.
      } else if ((await read($, combo)) !== null && estPassage(texte)) {
        await update($, passage, () => true)
      } else {
        const fiches = await Promise.all(EMPLOYES.map((x) => lireFiche(fsDe($), proc.vault, x.cle)))
        const dejaIgnores = await read($, ignores)
        await update($, suggestion, () => suggerer(texte, fiches, dejaIgnores, cle))
      }
      let context = e.context
      if (await read($, contextePending)) {
        // Réveil au milieu d'une conversation : le prompt système déjà composé n'a pas cette section, elle est jointe à ce message (prompt.compose la porte ensuite).
        // Premier tour (rien composé) ou section déjà composée : prompt.compose suffit, pas de doublon.
        const section = await read($, sectionFigee)
        const dejaCompose = await read($, composee)
        if (section !== null && dejaCompose !== null && dejaCompose !== section) {
          context = [...(e.context ?? []), section]
          await update($, composee, () => section)
        }
        await update($, contextePending, () => false)
      }
      const bloc = await carrefourMessage($, texte, await read($, titulaire))
      if (bloc !== null) context = [...(context ?? []), bloc]
      return next({ ...e, text: texte, context })
    } catch (err) {
      log($, 'prompt.submit', err)
      return next(e)
    }
  })

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    try {
      const section = await read($, sectionFigee)
      await update($, composee, (v) => v ?? section ?? '')
      if (section !== null) return { sections: [...r.sections, { id: 'equipe-ia:reveil', text: section, scope: 'session' as const }] }
    } catch (err) {
      log($, 'prompt.compose', err)
    }
    return r
  })

  // Carrefours : le bloc s'ajoute à la consigne d'un sous-agent. Pas à une reprise (sa consigne est figée) ni à un agent de workflow (un par étape : trop de traces, et la réécriture n'y est pas essayée).
  on('agent.spawn', async ($, e, next) => {
    if (e.resume !== undefined || e.workflow !== undefined) return next(e)
    await assurerInit($).catch((err) => log($, 'reinit', err))
    const bloc = await carrefourSousAgent($, e)
    const r = await next(bloc === null ? e : { ...e, prompt: `${e.prompt}\n\n${bloc}` })
    if (r.deny === undefined && r.agentId !== undefined) await presenceSousAgent($, r.agentId, e)
    return r
  })

  on('tool.call', async ($, e, next) => {
    try {
      await assurerInit($)
    } catch (err) {
      log($, 'reinit', err)
    }
    await releverAgents($, `tool.call ${e.tool} ${e.agentId ?? 'principal'}`).catch((err) => log($, 'relevé', err))
    let sortant = e
    let cible: string | null = null
    let description = ''
    let par = 'Antoine'
    try {
      if (e.agentId !== undefined && proc.expires.has(e.agentId)) return { deny: "Cet employé appelé n'est plus attendu (délai dépassé) : aucune action permise." }
      // Un sous-agent appelé par demander_a agit sous la liberté de l'appelé (la plus stricte de la table et de sa fiche), pas du titulaire.
      const sousAgent = await identifierSousAgent($, e.agentId)
      if (sousAgent.refus !== undefined) return { deny: sousAgent.refus }
      const cleDeLAppele = sousAgent.cle ?? undefined
      const emp = employe(cleDeLAppele ?? (await read($, titulaire)))
      const effective = (cleDeLAppele !== undefined && emp ? plusStricte(plusStricte(emp.liberte, (await lireFiche(fsDe($), proc.vault, emp.cle)).liberte), proc.planchers.get(e.agentId!) ?? 'autonome') : ((await read($, libertePosee)) ?? emp?.liberte ?? null)) as Liberte | null
      const outil: string = e.tool
      // Outil MCP qui agit (ni lecture ni connexion), hors de la boîte de référence (titulaire, ou Chef sans titulaire comme pour figerSocle) : garde hors boîte, quel que soit le mode de filtrage.
      // Un appelé de demander_a n'y passe pas : ses outils viennent de son type.
      const cleRef = emp?.cle ?? 'chef'
      const horsBoite = cleDeLAppele === undefined && agitMcp(outil) && !outilOffert(outil, await boiteDe($, cleRef))
      if (emp || horsBoite) {
        // L'autorisation se consomme dans le callback de update : deux publications parallèles, une seule passe.
        const soumis = (horsBoite && refusHorsBoite(outil, e) !== null) || (effective === 'demande-d-abord' && (estPublication(outil, e) || estEnvoi(outil))) || (cleDeLAppele !== undefined && refusAppele(outil, e) !== null)
        const autorisee = soumis && (await consommerAccord($, cleRef, outil))
        const d = decider({ liberte: effective, cle: cleRef, outil, args: e, commande: e.tool === 'Bash' ? e.command : undefined, sousType: e.tool === 'Agent' ? e.subagent_type : undefined, autorisationPublication: autorisee, enSousAgent: cleDeLAppele !== undefined, horsBoite })
        if (d.refuser !== undefined) {
          if (soumis && !autorisee) await noterRefus($, cleRef, outil)
          return { deny: d.refuser }
        }
        if (d.avertir !== undefined) $.ui.toast(d.avertir)
        if (emp && e.tool === 'Bash') {
          const commande = ajouterTrailer(e.command, emp.nom)
          if (commande !== null) sortant = { ...e, command: commande }
        }
      }
      if (e.tool === 'Agent') {
        cible = employePourAgent(e.subagent_type ?? '')
        description = e.description
        par = emp?.nom ?? 'Antoine'
      }
    } catch (err) {
      log($, 'tool.call', err)
      // Un doute sur un sous-agent dès qu'un appel a eu lieu (liste des agents illisible…) : on refuse, on ne laisse pas passer.
      if (e.agentId !== undefined && (proc.appeles.size > 0 || proc.agents.size > 0)) return { deny: 'Contrôle de liberté impossible pour ce sous-agent : refusé par prudence.' }
    }
    const ecrit = e.tool === 'Edit' || e.tool === 'Write' ? e.file_path : null
    if (ecrit !== null) {
      const refus = await alerteCollision($, ecrit, e.agentId)
      if (refus !== null) return { deny: refus }
    }
    const ran = await next(sortant)
    if (ecrit !== null && ran.deny === undefined && ran.isError !== true) await traceFichier($, ecrit, e.agentId, await read($, titulaire).catch(() => null))
    try {
      // Journalisée seulement si l'appel n'a pas été refusé.
      if (cible !== null && ran.deny === undefined) await ecrireOuFile($, cible, ligneDelegation({ date: aujourdhui(), projet: proc.projet, par, description }))
    } catch (err) {
      log($, 'tool.call/delegation', err)
    }
    try {
      if (e.tool === 'Bash' && /\bgh\s+pr\s+create\b/.test(e.command) && ran.deny === undefined && ran.isError !== true) {
        const sortie = (ran.result as { stdout?: string } | undefined)?.stdout ?? ran.text ?? ''
        const url = extrairePr(sortie)
        if (url !== null) {
          await update($, depuisReveil, (d) => ({ ...d, prs: [...d.prs, url] }))
          await traceRendu($, { cle: 'pr', employe: await read($, titulaire), sujet: titrePr(e.command), lien: url, agent: e.agentId })
        }
      }
    } catch (err) {
      log($, 'tool.call/pr', err)
    }
    return ran
  })

  // Compactage : la note est relue, la section figée suit.
  on('session.compact', async ($, e, next) => {
    try {
      await figerSection($)
      await update($, composee, () => null)
      await figerFiltre($, true)
    } catch (err) {
      log($, 'session.compact', err)
    }
    return next(e)
  })

  // Filtrage : la session principale seulement (un sous-agent a ses outils par son type), jamais d'outil natif.
  // Caché en mode strict seulement : en priorité, un outil hors boîte reste appelable (un outil caché l'est aussi à l'appel).
  on('tool.offer', async ($, e, next) => {
    if (e.agentId !== undefined || !e.tool.startsWith('mcp__') || !(await read($, filtreStrict))) return next(e)
    const b = await read($, filtre)
    return b === null || outilOffert(e.tool, b) ? next(e) : { isOffered: false }
  })

  // Les types equipe-ia:* ne servent qu'à demander_a : ils ne sont jamais listés pour le modèle. Les autres ne sont cachés qu'en mode strict.
  on('agent.offer', async ($, e, next) => {
    if (e.agent.startsWith('equipe-ia:')) return { isOffered: false }
    const b = (await read($, filtreStrict)) ? await read($, filtre) : null
    return b === null || e.agentId !== undefined || agentOffert(e.agent, b) ? next(e) : { isOffered: false }
  })

  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    const b = e.agentId === undefined ? await read($, filtre) : null
    return b === null ? next(e) : { text: filtrerListeSkills(e.text, b) }
  })

  on('prompt.attachment', { type: 'mcp_instructions_delta' }, async ($, e, next) => {
    const b = e.agentId === undefined ? await read($, filtre) : null
    return b === null ? next(e) : { text: filtrerInstructionsMcp(e.text, b) }
  })

  on('turn.complete', async ($, e, next) => {
    await releverAgents($, `turn.complete ${e.agentId ?? 'principal'}`).catch((err) => log($, 'relevé', err))
    // Relecture concurrente : personne ne la demande, elle part d'elle-même si ce tour a touché du code. Elle voit tous les turn.complete,
    // et c'est elle qui écarte ceux des sous-agents : son garde est le seul, à l'endroit où `e.agentId` se lit.
    await surFinDeTour($, e).catch((err) => log($, 'turn.complete/relecture', err))
    // Un sous-agent a son propre turn.complete : seul celui de la boucle principale compte ; celui d'un employé appelé rend son travail à demander_a.
    if (e.agentId !== undefined) {
      const relu = await rendreRelecture($, e.agentId, e.answer, e.isAborted, e.usage).catch((err) => {
        log($, 'turn.complete/relecture', err)
        return false
      })
      if (!relu && proc.appeles.size > 0) await rendreAppel($, e.agentId, e.answer, e.reason).catch((err) => log($, 'turn.complete/appel', err))
      await finSousAgent($, e.agentId)
    } else {
      try {
        const fait = (await read($, titulaire)) !== null ? extraireFait(e.answer) : null
        if (fait !== null) await update($, depuisReveil, (d) => ({ ...d, fait }))
      } catch (err) {
        log($, 'turn.complete', err)
      }
      // Carrefours : un rendu, si la réponse en annonce un (ligne bilan::). Les autres fins de tour n'apprennent rien aux autres sessions.
      const rendu = e.isAborted ? null : extraireFait(e.answer)
      if (rendu !== null) await traceRendu($, { cle: 'tour', employe: await read($, titulaire).catch(() => null), sujet: rendu, lien: extrairePr(rendu) ?? extrairePr(e.answer) })
      // Fin (ou interruption) du tour : l'accord d'Antoine ne vaut que pour ce tour, Échap arrête les appels lancés pendant ce tour ; restent seules les lignes « en cours » des appels qui courent encore.
      try {
        await perimerAccords($)
        await finirTour($, e.isAborted)
        purgerAttentes()
        await update($, enCours, () => lignesEnCours())
        await rafraichir($)
      } catch (err) {
        log($, 'turn.complete/purge', err)
      }
    }
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    try {
      const cle = await read($, titulaire)
      if (cle !== null) {
        await journaliserSession($, cle)
        // Un /clear ou une reprise ne relance pas session.start : sans remise à zéro, la même ligne serait réécrite.
        await update($, depuisReveil, () => VIDE)
        if (e.reason === 'clear') await reveiller($, null)
      }
      // Hors du titulaire : la main peut avoir été rendue (« Libérer ») avant le /clear, et le plafond de relectures doit repartir à zéro quand même.
      if (e.reason === 'clear') await oublierPlafond($)
    } catch (err) {
      log($, 'session.end', err)
    }
    await fermerSession($, e.sessionId)
    // Le texte du dernier message ne reste pas dans le store après la session.
    await ecrireAutoSession($, { precedent: null }).catch((err) => log($, 'session.end/precedent', err))
    return next(e)
  })
}
