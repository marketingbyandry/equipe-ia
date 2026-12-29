import { expect, test } from 'claude-code/testing'
import { EMPLOYES } from '../src/equipe'
import { aujourdhui, bash, brancher, composer, demarrer, derniereCommande, dire, fiche, fin, note, origin, reponse } from './moteur'
import type { Moteur } from './moteur'

test('@createur fais X : titulaire, texte transmis sans le prefixe, section jointe au tour (réveil en cours de route)', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await composer($)
  await dire($, '@createur fais X')
  expect(m.prompts.at(-1).text).toBe('fais X')
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Créateur')
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
})

test('alias et accents : @Créa et @CHEF', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@Créa un logo')
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
  await dire($, "@CHEF d'orchestre priorités ?")
  expect(m.statuts.at(-1)).toBe("◆ Chef d'orchestre")
  expect(m.prompts.at(-1).text).toBe('priorités ?')
})

test('adresse e-mail : le message passe intact, aucun titulaire', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, 'écris à jean@gmail.com')
  expect(m.prompts.at(-1).text).toBe('écris à jean@gmail.com')
  expect(m.statuts.at(-1)).toBeUndefined()
  expect((await composer($)).some((s) => s.id === 'equipe-ia:reveil')).toBe(false)
})

test('@createur seul : réveille et rend la main sans appeler le modèle', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const r = await dire($, '@createur')
  expect(r.drop).toContain('Créateur')
  expect(m.prompts).toHaveLength(0)
  expect(m.statuts.at(-1)).toBe('◆ Créateur')
})

test('prompt.compose : section absente avant le réveil, présente après', async ($, on) => {
  brancher(on)
  await demarrer($)
  expect((await composer($)).map((s) => s.id)).toEqual(['base'])
  await dire($, '@plume écris')
  const s = (await composer($)).find((x) => x.id === 'equipe-ia:reveil')
  expect(s?.text).toContain('Fiche de Plume.')
  expect(s?.text).toContain('outil-plume')
})

test('la section est figée entre deux requêtes, relue au compactage et au début de session', async ($, on) => {
  const m = brancher(on)
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await dire($, '@plume écris')
  const texte = async () => (await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('Fiche de Plume.', 'Fiche modifiée à la main.')
  expect(await texte()).toContain('Fiche de Plume.')
  expect(await texte()).toBe(await texte())
  await $.session.compact({ trigger: 'manual', messages: [] })
  expect(await texte()).toContain('Fiche modifiée à la main.')
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('Fiche modifiée à la main.', 'Fiche du matin.')
  await demarrer($)
  expect(await texte()).toContain('Fiche du matin.')
})

test('liberté : la plus stricte entre la table et la note, la même dans la section', async ($, on) => {
  const m = brancher(on)
  // Plume est autonome dans la table, lecture-seule dans la note ; Veilleur l'inverse (demande-d-abord dans la table, autonome dans la note).
  m.disque[note('Plume')] = m.disque[note('Plume')]!.replace('liberte: autonome', 'liberte: lecture-seule')
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: autonome')
  await demarrer($)
  await dire($, '@plume écris')
  expect((await bash($, 'git push origin x')).deny).toBeDefined()
  expect((await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text).toContain('Liberté : lecture-seule')
  await dire($, '@veilleur surveille')
  expect((await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text).toContain('Liberté : demande-d-abord')
})

test('délégation à dev-builder : ligne dans la note du Builder', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await $.tool.call({ tool: 'Agent', subagent_type: 'dev-builder', description: 'Corriger le bug', prompt: 'x' })
  const n = m.disque[note('Builder')]!
  expect(n).toContain(`- ${aujourdhui()} · equipe-ia · délégué par Antoine · Corriger le bug`)
  expect(n).toContain('interventions: 1')
})

test('délégation par un titulaire : « délégué par <titulaire> » ; type inconnu : rien', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@chef lundi')
  await $.tool.call({ tool: 'Agent', subagent_type: 'quality-reviewer', description: 'Relire', prompt: 'x' })
  await $.tool.call({ tool: 'Agent', subagent_type: 'fork', description: 'Autre', prompt: 'x' })
  expect(m.disque[note('Relecteur')]).toContain("délégué par Chef d'orchestre · Relire")
  expect(Object.values(m.disque).join('').includes('Autre')).toBe(false)
})

test('git commit simple : trailer ajouté ; composé : inchangé ; sans titulaire : inchangé', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await bash($, 'git commit -m "avant"')
  expect(derniereCommande(m)).toBe('git commit -m "avant"')
  await dire($, '@builder go')
  await bash($, 'git commit -m "fix: a"')
  expect(derniereCommande(m)).toBe('git commit -m "fix: a" --trailer "Employé: Builder"')
  await bash($, 'git add . && git commit -m "x"')
  expect(derniereCommande(m)).toBe('git add . && git commit -m "x"')
  await bash($, 'git commit -F - <<EOF\nmsg\nEOF')
  expect(derniereCommande(m)).toBe('git commit -F - <<EOF\nmsg\nEOF')
})

test('Community manager : publication refusée, « ok publie » ouvre un seul appel', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@cm programme le post')
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toContain('Publication à valider')
  expect(m.appels.filter((a) => a.tool === 'mcp__buffer__create_post')).toHaveLength(0)
  await dire($, 'ok publie')
  expect((await post()).deny).toBeUndefined()
  expect((await post()).deny).toContain('Publication à valider')
})

test('sans titulaire, la boîte du Chef sert de référence : publication hors boîte refusée, « ok publie » ouvre un appel', async ($, on) => {
  brancher(on)
  await demarrer($)
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toContain('Publication à valider')
  await dire($, 'ok publie')
  expect((await post()).deny).toBeUndefined()
  expect((await post()).deny).toContain('Publication à valider')
})

test('lecture seule (posée dans la note) : git push et envoi de mail refusés', async ($, on) => {
  const m = brancher(on)
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
  await demarrer($)
  await dire($, '@veilleur surveille')
  expect((await bash($, 'git push origin x')).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'mcp__claude_ai_Gmail__send_message' })).deny).toBeDefined()
  expect((await bash($, 'git status')).deny).toBeUndefined()
})

test('Maintenance : avertissement avant rm -rf, sans refus', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@maintenance nettoie')
  const r = await bash($, 'rm -rf build')
  expect(r.deny).toBeUndefined()
  expect(m.toasts.some((t) => t.includes('destructrice'))).toBe(true)
})

test('fin de session avec bilan:: : le fait et la PR dans la ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume rédige le chapitre')
  await bash($, 'gh pr create --title x')
  await reponse($, 'Voilà.\nbilan:: Chapitre écrit | reste: relecture | besoin: rien')
  await fin($)
  const n = m.disque[note('Plume')]!
  expect(n).toContain(`- ${aujourdhui()} · equipe-ia · Chapitre écrit · https://github.com/marketingbyandry/equipe-ia/pull/7`)
  expect(n).toContain('interventions: 1')
})

test('fin de session sans bilan:: : premier message tronqué à 100 caractères', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume ' + 'a'.repeat(150))
  await fin($)
  const ligne = m.disque[note('Plume')]!.split('\n').find((l) => l.startsWith('- '))!
  expect(ligne).toBe(`- ${aujourdhui()} · equipe-ia · ${'a'.repeat(99)}…`)
})

test('un bilan:: d un sous-agent ne remplace pas celui de la session', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  await reponse($, 'bilan:: Fait principal | reste: rien | besoin: rien')
  await $.turn.complete({ answer: 'bilan:: Fait du sous-agent', durationMs: 1, isAborted: false, turnId: 't2', agentId: 'a1', reason: 'answer' })
  await fin($)
  expect(m.disque[note('Plume')]).toContain('Fait principal')
  expect(m.disque[note('Plume')]).not.toContain('sous-agent')
})

test('fin de session sans message depuis le réveil : aucune ligne', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume')
  await fin($)
  expect(m.disque[note('Plume')]).toBe(fiche(EMPLOYES.find((e) => e.cle === 'plume')!))
})

test('passation : la ligne de l ancien finit par « passation → Plume »', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@builder corrige le bug')
  await dire($, '@plume écris')
  const ligne = m.disque[note('Builder')]!.split('\n').find((l) => l.startsWith('- '))!
  expect(ligne.endsWith(' · passation → Plume')).toBe(true)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
})

test('écriture en échec : ligne en file, rejouée au session.start suivant', async ($, on) => {
  const m = brancher(on)
  m.echecs.add('Builder.md')
  await demarrer($)
  await dire($, '@builder corrige')
  await fin($)
  expect((m.store.get('file') as any[]).map((x) => x.cle)).toEqual(['builder'])
  expect(m.toasts.some((t) => t.includes('Journal Équipe'))).toBe(true)
  m.echecs.clear()
  await demarrer($)
  expect(m.store.get('file')).toEqual([])
  expect(m.disque[note('Builder')]).toContain('· corrige')
})

test('note absente : réveil possible avec la mission de la table, journal en file', async ($, on) => {
  const m = brancher(on)
  delete m.disque[note('Plume')]
  await demarrer($)
  await dire($, '@plume écris')
  expect((await composer($)).find((x) => x.id === 'equipe-ia:reveil')?.text).toContain('textes, pages, Playbook, documents')
  await fin($)
  expect((m.store.get('file') as any[]).length).toBe(1)
  expect(note('Plume') in m.disque).toBe(false)
})

test('session reprise : le titulaire est restauré, les entrées de plus de 30 jours purgées', async ($, on) => {
  const m = brancher(on)
  m.store.set('titulaires', { s1: { cle: 'plume', t: Date.now() }, vieille: { cle: 'chef', t: Date.now() - 31 * 24 * 3600 * 1000 } })
  await demarrer($)
  expect(m.statuts.at(-1)).toBe('◆ Plume')
  expect(Object.keys(m.store.get('titulaires') as object)).toEqual(['s1'])
  expect((await composer($)).some((s) => s.id === 'equipe-ia:reveil')).toBe(true)
})

test('une nouvelle session démarre sans titulaire', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  expect(m.statuts.at(-1)).toBeUndefined()
})

test('/equipe ouvre puis ferme le panneau', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  const cmd = () => $.command.run({ command: 'equipe', args: '', origin, presentation: { isFullscreen: false, columns: 80 } })
  await cmd()
  expect(m.ouverts).toEqual(['equipe'])
  await cmd()
  expect(m.fermes).toEqual(['equipe'])
  await cmd()
  expect(m.ouverts).toEqual(['equipe', 'equipe'])
})

test('session.end deux fois (clear, reprise) : une seule ligne, un seul +1', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  await fin($)
  await fin($)
  const n = m.disque[note('Plume')]!
  expect(n.split('\n').filter((l) => l.startsWith('- 20'))).toHaveLength(1)
  expect(n).toContain('interventions: 1')
})

test('/clear : la ligne est écrite et le titulaire est libéré', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@plume écris')
  await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } })
  expect(m.disque[note('Plume')]).toContain('interventions: 1')
  expect(m.statuts.at(-1)).toBeUndefined()
  expect((await composer($)).some((s) => s.id === 'equipe-ia:reveil')).toBe(false)
})

test('file du store : deux échecs simultanés ne se perdent pas (écriture conditionnelle)', async ($, on) => {
  const m = brancher(on)
  m.echecs.add('Builder.md')
  await demarrer($)
  let fait = false
  m.avant = (cible) => {
    if (cible === 'store:file' && !fait) {
      fait = true
      // Une autre session ajoute son entrée entre notre lecture et notre écriture.
      m.store.set('file', [{ cle: 'plume', ligne: '- autre', date: '2026-12-02' }])
      m.versions.set('store:file', 9)
    }
  }
  await dire($, '@builder corrige')
  await fin($)
  expect((m.store.get('file') as any[]).map((x) => x.cle).sort()).toEqual(['builder', 'plume'])
})

test('rejeu : une session qui a déjà vidé la file ne la rejoue pas une seconde fois', async ($, on) => {
  const m = brancher(on)
  m.store.set('file', [{ cle: 'plume', ligne: '- 2026-12-02 · p · rejouee', date: '2026-12-02' }])
  m.avant = (cible) => {
    if (cible === 'store:file') {
      // Une autre session a déjà pris la file et l'a rejouée.
      m.store.set('file', [])
      m.versions.set('store:file', 9)
      m.avant = undefined
    }
  }
  await demarrer($)
  expect(m.disque[note('Plume')]).not.toContain('rejouee')
  expect(m.store.get('file')).toEqual([])
})

test('deux publications en parallèle après refus puis « ok publie » : une seule passe', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@cm programme')
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toBeDefined()
  await dire($, 'ok publie')
  const r = await Promise.all([post(), post()])
  expect(r.filter((x: any) => x.deny === undefined)).toHaveLength(1)
})

test('accord ciblé : « ok publie » sans refus en attente n’ouvre rien', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@cm programme')
  await dire($, 'ok publie')
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })).deny).toBeDefined()
})

test('accord ciblé : il ne vaut que pour l’outil refusé', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@cm programme')
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })).deny).toBeDefined()
  await dire($, 'ok publie')
  expect((await $.tool.call({ tool: 'mcp__buffer__edit_post', text: 'x' })).deny).toBeDefined()
  expect((await $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })).deny).toBeUndefined()
})

test('accord ciblé : « ok publie » doit être en tête du message, et un autre message périme le refus', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@cm programme')
  const post = () => $.tool.call({ tool: 'mcp__buffer__create_post', text: 'x' })
  expect((await post()).deny).toBeDefined()
  await dire($, 'je te dis ok publie')
  expect((await post()).deny).toBeDefined()
  // Un refus d'avant un autre message ne compte plus : « ok publie » n'ouvre rien.
  await dire($, 'bonjour')
  await dire($, 'ok publie')
  expect((await post()).deny).toBeDefined()
})

test('délégation refusée par le moteur : rien dans le journal', async ($, on) => {
  const m = brancher(on)
  m.refus = true
  await demarrer($)
  const r = await $.tool.call({ tool: 'Agent', subagent_type: 'dev-builder', description: 'Corriger', prompt: 'x' })
  expect(r.deny).toBeDefined()
  expect(m.disque[note('Builder')]).toBe(fiche(EMPLOYES.find((e) => e.cle === 'builder')!))
})

test('prompt venu du SDK (claude -p) : @nom réveille aussi ; une notification de tâche, non', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await $.prompt.submit({ text: '@plume go', origin: { kind: 'task-notification' }, wait: false })
  expect(m.statuts.at(-1)).toBeUndefined()
  await $.prompt.submit({ text: '@plume go', origin: { kind: 'sdk' }, wait: false })
  expect(m.statuts.at(-1)).toBe('◆ Plume')
})

// Une autre session écrit la clé entre notre lecture et notre écriture : son entrée doit survivre.
for (const cle of ['titulaires', 'autoSession'] as const) {
  test(`${cle} : l’entrée d’une autre session qui passe entre lecture et écriture survit`, async ($, on) => {
    const m = brancher(on)
    await demarrer($)
    let fait = false
    m.avant = (cible) => {
      if (cible === 'store:' + cle && !fait) {
        fait = true
        m.store.set(cle, { autre: cle === 'titulaires' ? { cle: 'chef', t: Date.now() } : { suspendu: false, compteur: 0, precedent: null, retourInterdit: null, t: Date.now() } })
        m.versions.set('store:' + cle, 9)
      }
    }
    await dire($, '@builder go')
    expect(Object.keys(m.store.get(cle) as object).sort()).toEqual(['autre', 's1'])
  })
}

test('lecture seule (posée dans la note) : écriture et Notion refusées ; lecture et tout Agent permis', async ($, on) => {
  const m = brancher(on)
  m.disque[note('Veilleur')] = m.disque[note('Veilleur')]!.replace(/liberte: [\w-]+/, 'liberte: lecture-seule')
  await demarrer($)
  await dire($, '@veilleur surveille')
  expect((await $.tool.call({ tool: 'Write', file_path: '/x', content: 'y' })).deny).toContain('Lecture seule')
  expect((await $.tool.call({ tool: 'mcp__notion__notion-update-page' })).deny).toContain('Lecture seule')
  expect((await $.tool.call({ tool: 'Agent', subagent_type: 'dev-builder', description: 'Corriger', prompt: 'x' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Agent', subagent_type: 'Explore', description: 'Chercher', prompt: 'x' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Read', file_path: '/x' })).deny).toBeUndefined()
})

test('titulaires : conflits répétés du store, le réveil va quand même jusqu’au bout', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  let n = 100
  m.avant = (cible) => {
    if (cible === 'store:titulaires') m.versions.set('store:titulaires', n++)
  }
  await dire($, '@builder go')
  expect(m.statuts.at(-1)).toBe('◆ Builder')
})

test('Service client : envoi refusé, brouillon permis, « ok envoie » ouvre un seul appel, « ok publie » n ouvre rien', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@service-client réponds au client')
  const reply = () => $.tool.call({ tool: 'mcp__claude_ai_Gmail__reply', body: 'x' })
  expect((await $.tool.call({ tool: 'mcp__claude_ai_Gmail__create_draft', body: 'x' })).deny).toBeUndefined()
  expect((await reply()).deny).toContain('Envoi à valider')
  await dire($, 'ok publie')
  expect((await reply()).deny).toContain('Envoi à valider')
  await dire($, 'ok envoie')
  expect((await reply()).deny).toBeUndefined()
  expect((await reply()).deny).toContain('Envoi à valider')
  expect(m.appels.filter((a) => a.tool === 'mcp__claude_ai_Gmail__reply')).toHaveLength(1)
})

test('Service client : refus puis « ok envoie » : un seul envoi passe ; le bouton « Autoriser un envoi » fait pareil', async ($, on) => {
  brancher(on)
  await demarrer($)
  await dire($, '@service-client réponds')
  const reply = () => $.tool.call({ tool: 'mcp__claude_ai_Gmail__reply', body: 'x' })
  expect((await reply()).deny).toBeDefined()
  await dire($, 'ok envoie')
  const r = await Promise.all([reply(), reply()])
  expect(r.filter((x: any) => x.deny === undefined)).toHaveLength(1)
  expect((await reply()).deny).toBeDefined()
  const ui = await $.ui.mount({ plugin: 'equipe-ia', component: 'Pane', requestId: 'equipe', surface: 'desktop', props: { title: 'Équipe', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} } })
  await ui.press({ key: 'autoriser-envoi' })
  expect((await reply()).deny).toBeUndefined()
  await ui.unmount()
})

test('premier tour d\'une session neuve : la section vient de prompt.compose, pas du contexte du message', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await dire($, '@createur fais X')
  expect(m.prompts.at(-1).context ?? []).toEqual([])
  expect((await composer($)).some((x) => x.id === 'equipe-ia:reveil' && x.text.includes('tu es Créateur'))).toBe(true)
  await dire($, '@plume écris')
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Plume')
})

test('A -> B -> A : la section revient au contexte à chaque changement de titulaire, compactage compris', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await composer($)
  await dire($, '@createur un')
  await dire($, '@plume deux')
  await dire($, '@createur trois')
  expect(m.prompts.at(-1).context.join('\n')).toContain('tu es Créateur')
})

test('memo de reprise : au retour, la section porte ce que l employe avait en cours', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await composer($)
  await dire($, '@createur maquette du hero Oussa')
  await dire($, '@plume écris la page')
  await dire($, '@createur reprends')
  const ctx = m.prompts.at(-1).context.join('\n')
  expect(ctx).toContain('tu es Créateur')
  expect(ctx).toContain('### Mémo')
  expect(ctx).toContain('maquette du hero Oussa')
})

test('premier reveil : aucun memo', async ($, on) => {
  const m = brancher(on)
  await demarrer($)
  await composer($)
  await dire($, '@createur maquette du hero')
  expect(m.prompts.at(-1).context.join('\n')).not.toContain('### Mémo')
})

test('memo consomme : apres la reprise, un compactage ne le reinjecte plus', async ($, on) => {
  const m = brancher(on)
  on('session.compact', () => ({ skip: 'test' }))
  await demarrer($)
  await composer($)
  await dire($, '@createur maquette du hero Oussa')
  await dire($, '@plume écris la page')
  await dire($, '@createur reprends')
  expect(m.prompts.at(-1).context.join('\n')).toContain('### Mémo')
  await $.session.compact({ trigger: 'manual', messages: [] })
  await dire($, 'la suite')
  expect((await composer($)).find((s: any) => s.id === 'equipe-ia:reveil')!.text).not.toContain('### Mémo')
})
