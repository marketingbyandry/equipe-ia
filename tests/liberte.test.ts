import { expect, test } from 'claude-code/testing'
import { plusStricte, ajouterTrailer, decider, estAccordPublication, estPublication } from '../src/liberte'

const REFUS_CM = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou écris « ok publie »'
const cm = { liberte: 'demande-d-abord', cle: 'cm' } as const
const veilleur = { liberte: 'lecture-seule', cle: 'veilleur' } as const

test('cm : publication refusee sans autorisation, texte exact', () => {
  const d = decider({ ...cm, outil: 'mcp__buffer__create_post', autorisationPublication: false })
  expect(d).toEqual({ refuser: REFUS_CM })
})

test('cm : publication autorisee avec autorisation', () => {
  expect(decider({ ...cm, outil: 'mcp__buffer__create_post', autorisationPublication: true })).toEqual({})
})

test('cm : tous les outils de publication de la spec', () => {
  for (const outil of ['mcp__buffer__create_post', 'mcp__buffer__edit_post', 'mcp__claude_ai_HubSpot__manage_social_posts', 'mcp__plugin_small-business_tiktok__publish_video', 'mcp__claude_ai_Arcads__arcads_publish_video', 'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post'])
    expect(decider({ ...cm, outil, autorisationPublication: false }).refuser).toBe(REFUS_CM)
  expect(estPublication('mcp__buffer__list_posts')).toBe(false)
  expect(decider({ ...cm, outil: 'mcp__buffer__list_posts', autorisationPublication: false })).toEqual({})
  expect(decider({ ...cm, outil: 'Bash', commande: 'git push origin x', autorisationPublication: false })).toEqual({})
})

test('veilleur : envois et ecritures refuses', () => {
  for (const outil of ['mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_Gmail__create_draft', 'mcp__buffer__create_post', 'mcp__buffer__edit_post', 'mcp__buffer__delete_post', 'mcp__claude_ai_HubSpot__manage_contacts'])
    expect(decider({ ...veilleur, outil, autorisationPublication: false }).refuser).toBeDefined()
  expect(decider({ ...veilleur, outil: 'Bash', commande: 'git push origin x', autorisationPublication: false }).refuser).toBeDefined()
  expect(decider({ ...veilleur, outil: 'Bash', commande: 'git status', autorisationPublication: false })).toEqual({})
})

test('veilleur : une autorisation de publication ne leve pas la lecture seule', () => {
  expect(decider({ ...veilleur, outil: 'mcp__buffer__create_post', autorisationPublication: true }).refuser).toBeDefined()
})

test('maintenance : avertissement sans refus', () => {
  const m = { liberte: 'autonome', cle: 'maintenance' } as const
  for (const commande of ['rm -rf build', 'git reset --hard HEAD~1', 'git push --force origin x', 'git push -f', 'launchctl unload x.plist', 'launchctl bootout gui/501/x', 'sudo rm x']) {
    const d = decider({ ...m, outil: 'Bash', commande, autorisationPublication: false })
    expect(d.avertir).toBeDefined()
    expect(d.refuser).toBeUndefined()
  }
  expect(decider({ ...m, outil: 'Bash', commande: 'ls', autorisationPublication: false })).toEqual({})
  expect(decider({ liberte: 'autonome', cle: 'builder', outil: 'Bash', commande: 'rm -rf build', autorisationPublication: false })).toEqual({})
})

test('liberte null : rien', () => {
  expect(decider({ liberte: null, cle: null, outil: 'mcp__buffer__create_post', autorisationPublication: false })).toEqual({})
})

test('ajouterTrailer : commit simple', () => {
  expect(ajouterTrailer('git commit -m "fix: a"', 'Builder')).toBe('git commit -m "fix: a" --trailer "Employé: Builder"')
  expect(ajouterTrailer('git commit -am "x"', 'Builder')).toBe('git commit -am "x" --trailer "Employé: Builder"')
  expect(ajouterTrailer('git commit -F msg.txt', 'Plume')).toBe('git commit -F msg.txt --trailer "Employé: Plume"')
})

test('ajouterTrailer : composees, heredoc, substitution, autres commandes : null', () => {
  for (const c of [
    'git add . && git commit -m x',
    'git commit -m x || true',
    'git commit -m x; git push',
    'git commit -m x | cat',
    'git commit -m "$(cat <<EOF\nmsg\nEOF\n)"',
    'git commit -F - <<EOF',
    'git commit -m `date`',
    'git commit -m x\ngit push',
    'git commit',
    'git commit --amend',
    'git status -m',
    'git commit -m x -- fichier',
    'git commit -m x --trailer "Employé: Builder"',
  ])
    expect(ajouterTrailer(c, 'Builder')).toBeNull()
})

test('estAccordPublication', () => {
  expect(estAccordPublication('OK, publie !')).toBe(true)
  expect(estAccordPublication('ok publie')).toBe(true)
  expect(estAccordPublication('non, ne publie pas')).toBe(false)
  expect(estAccordPublication('ok')).toBe(false)
})

test('plusStricte : lecture-seule > demande-d-abord > autonome', () => {
  expect(plusStricte('autonome', 'lecture-seule')).toBe('lecture-seule')
  expect(plusStricte('lecture-seule', 'autonome')).toBe('lecture-seule')
  expect(plusStricte('demande-d-abord', 'autonome')).toBe('demande-d-abord')
  expect(plusStricte('autonome', 'demande-d-abord')).toBe('demande-d-abord')
  expect(plusStricte('autonome', 'autonome')).toBe('autonome')
  expect(plusStricte('demande-d-abord', 'lecture-seule')).toBe('lecture-seule')
})

test('git push avec options avant push : refusé (Veilleur) / signalé (Maintenance)', () => {
  for (const c of ['git -C /x push origin y', 'git -c user.name=a push', 'git --no-pager push'])
    expect(decider({ ...veilleur, outil: 'Bash', commande: c, autorisationPublication: false }).refuser).toBeDefined()
  const m = { liberte: 'autonome', cle: 'maintenance' } as const
  expect(decider({ ...m, outil: 'Bash', commande: 'git -C /x push --force', autorisationPublication: false }).avertir).toBeDefined()
  expect(decider({ ...veilleur, outil: 'Bash', commande: 'git commit -m "push notes"', autorisationPublication: false })).toEqual({})
})

test('sous-agent appelé : le refus nomme le cas (publication, dépense de crédits) et dit comment autoriser', () => {
  const base = { liberte: 'autonome', cle: 'createur', autorisationPublication: false, enSousAgent: true } as const
  const dep = decider({ ...base, outil: 'mcp__claude_ai_ElevenLabs__creative_generate_image' }).refuser
  expect(dep).toContain('Dépense de crédits (ElevenLabs/Arcads)')
  expect(dep).toContain('« ok publie »')
  const pub = decider({ ...base, outil: 'mcp__buffer__create_post' }).refuser
  expect(pub).toContain('Publication')
  expect(pub).toContain('« ok publie »')
  expect(decider({ ...base, outil: 'mcp__claude_ai_Arcads__arcads_generate_video_kling_30', autorisationPublication: true })).toEqual({})
})

test('sous-agent appelé : ElevenLabs, Arcads et Raylight demandent l’accord sauf en lecture ; Agent refusé', () => {
  const base = { liberte: 'autonome', cle: 'createur', autorisationPublication: false, enSousAgent: true } as const
  for (const outil of ['mcp__claude_ai_ElevenLabs__creative_generate_image', 'mcp__claude_ai_ElevenLabs__creative_create_flow', 'mcp__claude_ai_Arcads__arcads_clone_voice', 'mcp__claude_ai_Raylight__apply_edits', 'mcp__claude_ai_Raylight__export_video'])
    expect(decider({ ...base, outil }).refuser).toContain('Dépense de crédits')
  for (const outil of ['mcp__claude_ai_ElevenLabs__creative_get_flow_run_status', 'mcp__claude_ai_ElevenLabs__creative_list_voices', 'mcp__claude_ai_Arcads__arcads_view_frame', 'mcp__claude_ai_Arcads__arcads_probe_media', 'mcp__claude_ai_Arcads__arcads_show_video_templates', 'mcp__claude_ai_Raylight__search_docs', 'mcp__claude_ai_Raylight__read_docs'])
    expect(decider({ ...base, outil })).toEqual({})
  expect(decider({ ...base, outil: 'Agent' }).refuser).toContain('Un seul niveau')
  expect(decider({ ...base, outil: 'Agent', enSousAgent: false })).toEqual({})
})
