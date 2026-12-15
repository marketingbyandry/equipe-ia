import { expect, test } from 'claude-code/testing'
import { plusStricte, ajouterTrailer, decider, estAccordEnvoi, estAccordPublication, estDepense, estEnvoi, estPublication, REFUS_ACTION_SOUS_AGENT, REFUS_DEPENSE_SOUS_AGENT, REFUS_ENVOI_SOUS_AGENT, REFUS_PUBLICATION_SOUS_AGENT } from '../src/liberte'

const REFUS_CM = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou réponds en commençant par « ok publie »'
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

test('commande destructrice : avertissement sans refus, pour tous les employés', () => {
  const m = { liberte: 'autonome', cle: 'maintenance' } as const
  for (const commande of ['rm -rf build', 'git reset --hard HEAD~1', 'git push --force origin x', 'git push -f', 'launchctl unload x.plist', 'launchctl bootout gui/501/x', 'sudo rm x']) {
    const d = decider({ ...m, outil: 'Bash', commande, autorisationPublication: false })
    expect(d.avertir).toBeDefined()
    expect(d.refuser).toBeUndefined()
  }
  expect(decider({ ...m, outil: 'Bash', commande: 'ls', autorisationPublication: false })).toEqual({})
  expect(decider({ liberte: 'autonome', cle: 'builder', outil: 'Bash', commande: 'rm -rf build', autorisationPublication: false }).avertir).toBeDefined()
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
  expect(estAccordPublication('  Ok publie le post 2')).toBe(true)
})

test('estAccordPublication : « ok publie » doit être en tête du message', () => {
  expect(estAccordPublication('je te dis ok publie')).toBe(false)
  expect(estAccordPublication('non, ok publie')).toBe(false)
  expect(estAccordPublication('relis ce texte : « ok publie »')).toBe(false)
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
  // Un commit modifie le dépôt : refusé en lecture seule, même si le message parle de push.
  expect(decider({ ...veilleur, outil: 'Bash', commande: 'git commit -m "notes"', autorisationPublication: false }).refuser).toBeDefined()
})

const REFUS_DEPENSE_APPELE = 'Dépense de crédits à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

test('sous-agent appelé : le refus nomme le cas (publication, dépense de crédits) et dit comment autoriser', () => {
  const base = { liberte: 'autonome', cle: 'createur', autorisationPublication: false, enSousAgent: true } as const
  expect(decider({ ...base, outil: 'mcp__claude_ai_ElevenLabs__creative_generate_image' })).toEqual({ refuser: REFUS_DEPENSE_APPELE })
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

// Vrais noms relevés le 15/12/2026 dans les listes d'outils des serveurs, sans en appeler un seul. Le connecteur claude.ai et le serveur local portent les mêmes noms (l'authentification de Raylight n'a été vue qu'en local).
const mots = (s: string) => s.trim().split(/\s+/)
const VRAIS_NOMS = [
  {
    serveurs: ['mcp__artlist__', 'mcp__claude_ai_artlist__'],
    libre: mots(`authenticate complete_authentication get_balance get_generation_cost get_generation_status get_model_config get_recent_uploads get_style_kit get_track list_generations list_models
      list_references list_style_kits list_voices search_music search_sfx`),
    depense: mots(`add_style_kit_item clone_voice confirm_upload create_style_kit delete_style_kit_item download_generation download_track
      generate_3d_model generate_batch generate_image generate_music generate_video generate_voiceover render_draft update_style_kit_item upload_audio upload_image upload_video upload_widget`),
    envoi: [],
  },
  {
    serveurs: ['mcp__raylight__', 'mcp__claude_ai_Raylight__'],
    libre: mots(`authenticate check_sync complete_authentication explain_pose get_api_monitoring get_brand get_data_sharing get_design_guide get_editor_capabilities get_editor_status get_export get_import_report
      get_import_status get_motion_reference get_op_reference get_production get_project_overview get_remake get_screen get_shot_details get_workspace_billing list_comments
      list_productions list_projects list_recipes list_remakes list_takes list_templates list_videos list_webhook_deliveries list_webhooks list_workspace_members measure_screen
      read_docs read_screen_nodes render_filmstrip render_stills render_waveform search_docs search_motion_references`),
    depense: mots(`add_comment apply_edits cancel_production cancel_remake code_to_layers comment_on_production create_production create_recipe
      create_webhook critique_film decline_production delete_webhook discard_import_session discard_takes export_video extract_brand file_shared_project greenlight_production import_aep
      invite_workspace_members keep_take plan_film publish_template redeliver_webhook remove_workspace_member request_workspace_credits resolve_comment revoke_workspace_invite
      roll_webhook_secret run_recipe run_script save_as_video score_import_fidelity set_editor_mode set_editor_view set_workspace set_workspace_credit_policy set_workspace_member_role
      start_from_template test_webhook transfer_workspace_ownership update_brand update_share_page update_template update_webhook upload_aep upload_media`),
    envoi: ['reply_to_comment', 'resend_workspace_invite', 'send_feedback'],
  },
  {
    // Les noms qui trompaient la règle de lecture, et des voisins restés libres. `show_your_app` : coût non prouvé, aucune description connue.
    serveurs: ['mcp__claude_ai_Arcads__'],
    libre: mots('arcads_get_credits arcads_show_creators arcads_show_video_templates'),
    depense: mots('arcads_get_creator_stats arcads_get_social_post_comments arcads_search_creators arcads_search_social_posts arcads_show_social_posts arcads_show_your_app'),
    envoi: [],
  },
  {
    serveurs: ['mcp__claude_ai_ElevenLabs__'],
    libre: mots('agents_get agents_get_merge_proposal agents_list agents_list_merge_proposals'),
    depense: ['agents_review_merge_proposal'],
    envoi: [],
  },
]

test('vrais noms des serveurs payants : dans un appelé, la lecture et la connexion sont libres, le reste attend l’accord ; hors appelé, rien n’est contrôlé', () => {
  const base = { liberte: 'autonome', cle: 'createur', autorisationPublication: false } as const
  const attendu: Record<string, unknown> = {}
  const obtenu: Record<string, unknown> = {}
  const horsAppele: string[] = []
  for (const { serveurs, libre, depense, envoi } of VRAIS_NOMS)
    for (const serveur of serveurs)
      for (const [noms, decision] of [[libre, {}], [depense, { refuser: REFUS_DEPENSE_APPELE }], [envoi, { refuser: REFUS_ENVOI_APPELE }]] as const)
        for (const nom of noms) {
          const outil = serveur + nom
          attendu[outil] = decision
          obtenu[outil] = decider({ ...base, outil, enSousAgent: true })
          if (decider({ ...base, outil }).refuser !== undefined) horsAppele.push(outil)
        }
  expect(obtenu).toEqual(attendu)
  expect(horsAppele).toEqual([])
})

// Lecture seule : liste blanche. Chaque contournement connu de l'ancienne liste noire est refusé.
const lect = (outil: string, extra: Record<string, unknown> = {}) => decider({ ...veilleur, outil, autorisationPublication: false, ...extra })
const bash = (commande: string) => lect('Bash', { commande })

test('lecture seule : outils d’écriture ou inconnus refusés, outils de lecture permis', () => {
  for (const outil of ['Write', 'Edit', 'NotebookEdit', 'mcp__notion__notion-update-page', 'mcp__claude_ai_Google_Drive__create_file', 'mcp__plugin_small-business_shopify__update_product', 'mcp__claude_ai_Gmail__send_message', 'mcp__x__get_and_delete_all', 'mcp__shopify__graphql_query', 'mcp__db__sql_query_write', 'Quoi'])
    expect(lect(outil).refuser).toContain('Lecture seule')
  for (const outil of ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'ToolSearch', 'Skill', 'mcp__equipe-ia__demander_a', 'mcp__claude_ai_Gmail__search_threads', 'mcp__claude_ai_Google_Drive__read_file_content', 'mcp__claude_ai_Google_Drive__list_recent_files', 'mcp__notion__notion-fetch', 'mcp__claude_ai_Posthog__query_run', 'mcp__buffer__get_post', 'mcp__buffer__list_posts', 'mcp__notion__notion-search', 'mcp__x__list-items'])
    expect(lect(outil)).toEqual({})
})

test('lecture seule : le nom du serveur ne blanchit pas ses outils', () => {
  expect(lect('mcp__search_fetch__delete_everything').refuser).toBeDefined()
})

// Décision d'Antoine du 09/12 : fluidité par défaut, un employé peut toujours lancer des agents (le « un seul niveau » des sous-agents reste).
test('lecture seule : Agent permis, quel que soit le type', () => {
  expect(lect('Agent', { sousType: 'Explore' })).toEqual({})
  expect(lect('Agent', { sousType: 'dev-builder' })).toEqual({})
  expect(lect('Agent')).toEqual({})
  expect(lect('Agent', { enSousAgent: true }).refuser).toContain('Un seul niveau')
})

test('lecture seule : Bash, commandes de lecture évidentes seulement', () => {
  for (const c of ['ls -la', 'cat README.md', 'grep -rn foo src', 'git status', 'git log --oneline -5', 'git diff HEAD~1', 'git -C /tmp/x log', 'git --no-pager show HEAD', 'ls | head -3', 'git status && git log -1', 'find . -name "*.ts"'])
    expect(bash(c)).toEqual({})
})

test('lecture seule : Bash, contournements refusés', () => {
  for (const c of [
    'rm -rf x', 'curl -X POST https://x.test', 'git push origin x', 'git --git-dir=x push', 'git -c alias.s=!rm status', 'git branch -D x', 'git remote add a b', 'git diff --output=/tmp/x',
    'git grep -O sh foo', 'echo x > f', 'cat a >> b', 'ls; rm x', 'ls && rm x', 'ls | sh', 'ls & rm x', 'ls $(rm x)', 'ls `rm x`', 'ls\nrm x', 'sed -i s/a/b/ f', 'find . -delete', 'find . -exec rm {} ;',
    'env rm x', 'sh -c "rm x"', '/bin/rm x', '"rm" x', 'FOO=1 rm x', 'xargs rm', 'tee f', 'python3 -c "1"',
  ])
    expect(bash(c).refuser).toContain('Lecture seule')
})

test('lecture seule : ni accord de publication ni tour en sous-agent ne la lèvent', () => {
  expect(lect('Write', { autorisationPublication: true, enSousAgent: true }).refuser).toContain('Lecture seule')
})

const sc = { liberte: 'demande-d-abord', cle: 'service-client' } as const
const REFUS_ENVOI = 'Envoi à valider : clique « Autoriser un envoi » dans /equipe ou réponds en commençant par « ok envoie »'

test('envoi : mail, e-mailing HubSpot, sondage et campagne refusés sans accord ; brouillon et lecture permis', () => {
  for (const outil of ['mcp__claude_ai_Gmail__send_message', 'mcp__claude_ai_Gmail__reply', 'mcp__claude_ai_Gmail__forward', 'mcp__claude_ai_HubSpot__manage_marketing_email', 'mcp__plugin_marketing_klaviyo__send_campaign', 'mcp__plugin_product-management_intercom__send_survey'])
    expect(decider({ ...sc, outil, autorisationPublication: false })).toEqual({ refuser: REFUS_ENVOI })
  for (const outil of ['mcp__claude_ai_Gmail__create_draft', 'mcp__claude_ai_Gmail__search_threads', 'mcp__plugin_marketing_klaviyo__get_campaign', 'mcp__plugin_marketing_klaviyo__list_campaigns'])
    expect(decider({ ...sc, outil, autorisationPublication: false })).toEqual({})
  expect(estEnvoi('mcp__buffer__create_post')).toBe(false)
})

test('envoi : accordé avec l accord ; l Enquêteur est soumis comme le Service client ; autonome libre', () => {
  expect(decider({ ...sc, outil: 'mcp__claude_ai_Gmail__reply', autorisationPublication: true })).toEqual({})
  expect(decider({ liberte: 'demande-d-abord', cle: 'enqueteur', outil: 'mcp__x__send_survey', autorisationPublication: false }).refuser).toBe(REFUS_ENVOI)
  expect(decider({ liberte: 'autonome', cle: 'chef', outil: 'mcp__claude_ai_Gmail__reply', autorisationPublication: false })).toEqual({})
})

test('envoi dans un sous-agent : le refus dit d écrire « ok envoie » dans le chat', () => {
  expect(decider({ ...sc, outil: 'mcp__claude_ai_Gmail__reply', autorisationPublication: false, enSousAgent: true }).refuser).toContain('« ok envoie »')
})

const REFUS_ENVOI_APPELE = 'Envoi à valider : écris « ok envoie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

test('appelé autonome : un envoi attend « ok envoie », même s il dépense (Raylight send_feedback) ; titulaire hors appel et appelé demande-d-abord inchangés', () => {
  const marketeur = { liberte: 'autonome', cle: 'marketeur', autorisationPublication: false, enSousAgent: true } as const
  const mail = 'mcp__claude_ai_HubSpot__manage_marketing_email'
  expect(decider({ ...marketeur, outil: mail })).toEqual({ refuser: REFUS_ENVOI_APPELE })
  expect(decider({ ...marketeur, outil: mail, autorisationPublication: true })).toEqual({})
  expect(decider({ ...marketeur, cle: 'createur', outil: 'mcp__claude_ai_Raylight__send_feedback' })).toEqual({ refuser: REFUS_ENVOI_APPELE })
  expect(decider({ ...marketeur, cle: 'createur', outil: 'mcp__claude_ai_Raylight__send_feedback', autorisationPublication: true })).toEqual({})
  expect(decider({ ...marketeur, outil: mail, enSousAgent: false })).toEqual({})
  expect(decider({ ...sc, outil: mail, autorisationPublication: false, enSousAgent: true })).toEqual({ refuser: REFUS_ENVOI_APPELE })
})

test('estAccordEnvoi : « ok envoie » en tête seulement, « ok publie » n en est pas un', () => {
  expect(estAccordEnvoi('ok envoie')).toBe(true)
  expect(estAccordEnvoi('Ok, envoie !')).toBe(true)
  expect(estAccordEnvoi('non, ok envoie')).toBe(false)
  expect(estAccordEnvoi('ok publie')).toBe(false)
  expect(estAccordPublication('ok envoie')).toBe(false)
})

test('lecture seule : le refus ne nomme aucun employé (vaut aussi pour l Analyste)', () => {
  const d = decider({ liberte: 'lecture-seule', cle: 'analyste', outil: 'Write', autorisationPublication: false })
  expect(d.refuser).toContain('Lecture seule')
  expect(d.refuser).not.toContain('Veilleur')
})

test('envoi : reply et respond (Intercom, Zoho), schedule_campaign ; manage_campaign_objects reste une écriture CRM', () => {
  for (const o of ['mcp__plugin_product-management_intercom__reply_to_conversation', 'mcp__plugin_small-business_zoho-desk__respond_ticket', 'mcp__plugin_marketing_klaviyo__schedule_campaign', 'mcp__plugin_marketing_klaviyo__send_campaign']) expect(estEnvoi(o)).toBe(true)
  for (const o of ['mcp__claude_ai_HubSpot__manage_campaign_objects', 'mcp__plugin_marketing_klaviyo__get_campaign', 'mcp__plugin_marketing_klaviyo__create_campaign']) expect(estEnvoi(o)).toBe(false)
})

test('accord nié : « ok publie pas » et « ok envoie pas » ne valent pas accord', () => {
  for (const m of ['ok publie pas', 'Ok, publie pas !', 'ok publie plus', 'ok publie jamais']) expect(estAccordPublication(m)).toBe(false)
  for (const m of ['ok envoie pas', 'ok envoie jamais']) expect(estAccordEnvoi(m)).toBe(false)
  expect(estAccordPublication('ok publie le post')).toBe(true)
  expect(estAccordEnvoi('ok envoie la réponse')).toBe(true)
})

// Liste blanche hors boîte (relecture du 13/12), avec de vrais noms d'outils.
test('hors boîte : publier, envoyer (même programmé), dépenser, acheter, déployer, partager ou exec attend l accord, un seul appel', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  const accord: [outil: string, refus: string, args?: Record<string, unknown>][] = [
    ['mcp__buffer__create_post', REFUS_PUBLICATION_SOUS_AGENT],
    // `publish` dans le nom publie : thème et produit Shopify (boîte du Builder), artefact déjà partagé (dans aucune boîte).
    ['mcp__plugin_small-business_shopify__theme_publish', REFUS_PUBLICATION_SOUS_AGENT],
    ['mcp__plugin_small-business_shopify__publish-digital-product', REFUS_PUBLICATION_SOUS_AGENT],
    ['mcp__claude-artifacts__publish_version', REFUS_PUBLICATION_SOUS_AGENT, { shared_live: 'org' }],
    ['mcp__claude_ai_Gmail__send_message', REFUS_ENVOI_SOUS_AGENT],
    ['mcp__plugin_small-business_slack__slack_schedule_message', REFUS_ENVOI_SOUS_AGENT],
    // Envoi et dépense : seul « ok envoie » l'ouvre (majAccords trie par estEnvoi), le refus le dit.
    ['mcp__claude_ai_Raylight__send_feedback', REFUS_ENVOI_SOUS_AGENT],
    ['mcp__claude_ai_ElevenLabs__creative_generate_image', REFUS_DEPENSE_SOUS_AGENT],
    ['mcp__plugin_vercel_vercel__buy_domain', REFUS_ACTION_SOUS_AGENT],
    ['mcp__plugin_vercel_vercel__deploy_to_vercel', REFUS_ACTION_SOUS_AGENT],
    ['mcp__plugin_vercel_vercel__request_promote', REFUS_ACTION_SOUS_AGENT],
    // Faire pointer un domaine vers un déploiement, comme request_promote.
    ['mcp__plugin_vercel_vercel__assign_alias', REFUS_ACTION_SOUS_AGENT],
    ['mcp__claude_ai_Google_Drive__share_file', REFUS_ACTION_SOUS_AGENT],
    // Commande fourre-tout de PostHog (décision d'Antoine) : elle peut envoyer, publier ou dépenser.
    ['mcp__claude_ai_Posthog__exec', REFUS_ACTION_SOUS_AGENT],
  ]
  for (const [outil, refus, args] of accord) {
    expect(decider({ ...builder, outil, args })).toEqual({ refuser: refus })
    // Avec l'accord, l'appel passe sans avertissement de plus.
    expect(decider({ ...builder, outil, args, autorisationPublication: true })).toEqual({})
  }
  expect(REFUS_ACTION_SOUS_AGENT).toContain('« ok publie »')
})

test('hors boîte : tout ce qui n est ni lecture ni connexion avertit, sans bloquer ; une destruction le dit', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  for (const outil of ['mcp__buffer__delete_post', 'mcp__claude_ai_Gmail__trash_message']) expect(decider({ ...builder, outil }).avertir).toContain('Destruction')
  // Hors des anciens motifs (ni publication, ni envoi, ni écriture) : l'ancienne liste noire les laissait passer sans rien.
  for (const outil of ['mcp__buffer__upload_asset', 'mcp__computer-use__left_click', 'mcp__claude_ai_HubSpot__manage_crm_objects', 'mcp__notion__notion-update-page']) {
    const d = decider({ ...builder, outil })
    expect(d.refuser).toBeUndefined()
    expect(d.avertir).toContain(`l'outil d'un autre employé (${outil})`)
  }
})

test('hors boîte : lire ou se connecter est libre, testé avant tout le reste (lectures TikTok Ads, Raylight measure_screen)', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  const libres = [
    'mcp__plugin_vercel_vercel__get_project',
    'mcp__plugin_vercel_vercel__list_deployments',
    'mcp__claude_ai_Google_Drive__search_files',
    'mcp__claude_ai_Google_Drive__read_file_content',
    'mcp__claude_ai_Google_Drive__list_shared_drives',
    'mcp__claude_ai_HubSpot__search_crm_objects',
    'mcp__buffer__list_posts',
    'mcp__plugin_vercel_vercel__authenticate',
    'mcp__plugin_small-business_tiktok__authenticate',
    'mcp__plugin_small-business_tiktok__complete_authentication',
    // Noms réels du connecteur TikTok for Business : la lecture finit par `_get`.
    'mcp__plugin_small-business_tiktok__advertiser_info_get',
    'mcp__plugin_small-business_tiktok__report_integrated_get',
    'mcp__plugin_small-business_tiktok__pixel_list_get',
    'mcp__plugin_small-business_tiktok__file_image_ad_search',
    'mcp__claude_ai_Raylight__measure_screen',
    'mcp__claude_ai_Raylight__get_screen',
  ]
  for (const outil of libres) expect(decider({ ...builder, outil })).toEqual({})
  // Une écriture TikTok reste une publication.
  expect(decider({ ...builder, outil: 'mcp__plugin_small-business_tiktok__smart_plus_ad_create' })).toEqual({ refuser: REFUS_PUBLICATION_SOUS_AGENT })
})

// 2e relecture, trou a : `get_` en tête, mais l'outil ouvre un accès (doc Vercel : « Create a temporary shareable link »).
test('hors boîte : ouvrir un accès protégé (access_to, bypass) est un partage, pas une lecture ; lister les Drive partagés reste libre', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  for (const nom of ['get_access_to_vercel_url', 'get_bypass_ip', 'patch_url_protection_bypass', 'update_project_protection_bypass']) {
    const outil = `mcp__plugin_vercel_vercel__${nom}`
    expect(decider({ ...builder, outil })).toEqual({ refuser: REFUS_ACTION_SOUS_AGENT })
    expect(decider({ ...veilleur, outil, autorisationPublication: false }).refuser).toContain('Lecture seule')
  }
  // La lecture se teste avant l'accord, sinon `share` attraperait cette liste.
  expect(decider({ ...builder, outil: 'mcp__claude_ai_Google_Drive__list_shared_drives' })).toEqual({})
})

// 2e relecture, trou b : ces outils peuvent tout écrire, ou mettent en production sans que leur nom le dise.
test('hors boîte : une commande fourre-tout ou une mise en production attend l accord ; leurs lectures restent libres', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  const accord = [
    'mcp__plugin_small-business_shopify__graphql_mutation',
    'mcp__plugin_small-business_stripe__stripe_api_write',
    'mcp__buffer__execute_mutation',
    // Doc Vercel : « Promote a staging version to production » (redirections), puis la même promotion pour les règles de routage.
    'mcp__plugin_vercel_vercel__update_bulk_redirect_version',
    'mcp__plugin_vercel_vercel__update_route_versions',
    // Faire pointer un domaine vers la production, comme assign_alias.
    'mcp__plugin_vercel_vercel__add_project_domain',
    'mcp__plugin_vercel_vercel__verify_project_domain',
  ]
  for (const outil of accord) expect(decider({ ...builder, outil })).toEqual({ refuser: REFUS_ACTION_SOUS_AGENT })
  for (const nom of ['list_bulk_redirect_versions', 'list_project_route_versions', 'get_project_domain']) expect(decider({ ...builder, outil: `mcp__plugin_vercel_vercel__${nom}` })).toEqual({})
  // Préparer des règles sans les promouvoir, ou restaurer une page Notion : l'avertissement suffit.
  for (const outil of ['mcp__plugin_vercel_vercel__stage_routes', 'mcp__notion__notion-restore-version']) expect(decider({ ...builder, outil }).avertir).toContain(outil)
})

// 2e relecture, trou c : réglé par la règle de la 0.6.3, qui connaît aussi les serveurs locaux.
test('hors boîte : dépenser par le serveur Raylight local attend l accord, comme par le connecteur claude.ai', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  for (const outil of ['mcp__raylight__export_video', 'mcp__claude_ai_Raylight__export_video']) expect(decider({ ...builder, outil })).toEqual({ refuser: REFUS_DEPENSE_SOUS_AGENT })
})

test('hors boîte : une consultation facturée (Arcads arcads_search_creators) attend l accord malgré son nom de lecture ; une consultation gratuite reste libre', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  for (const nom of ['arcads_search_creators', 'arcads_search_social_posts', 'arcads_get_creator_stats', 'arcads_get_social_post_comments']) expect(decider({ ...builder, outil: `mcp__claude_ai_Arcads__${nom}` })).toEqual({ refuser: REFUS_DEPENSE_SOUS_AGENT })
  expect(decider({ ...builder, outil: 'mcp__claude_ai_Raylight__get_export' })).toEqual({})
})

test('aucune garde plus lâche qu en 0.6.4, connexion mise à part : l appelé et le CM gardent leurs refus sur les lectures TikTok libérées hors boîte ; la lecture seule refuse toujours les écritures', () => {
  const createur = { liberte: 'autonome', cle: 'createur', autorisationPublication: false, enSousAgent: true } as const
  // Contrôle gratuit : libre dans l'appelé depuis la 0.6.3 (PR #22), pas du fait de cette PR.
  expect(decider({ ...createur, outil: 'mcp__claude_ai_Raylight__measure_screen' })).toEqual({})
  expect(decider({ ...createur, outil: 'mcp__plugin_small-business_tiktok__advertiser_info_get' })).toEqual({ refuser: REFUS_PUBLICATION_SOUS_AGENT })
  expect(decider({ ...cm, outil: 'mcp__plugin_small-business_tiktok__advertiser_info_get', autorisationPublication: false })).toEqual({ refuser: REFUS_CM })
  for (const outil of ['mcp__plugin_small-business_tiktok__smart_plus_ad_create', 'mcp__x__set_budget', 'mcp__x__update_get']) expect(decider({ ...veilleur, outil, autorisationPublication: false }).refuser).toContain('Lecture seule')
})

// Conséquence voulue des points 1 et 5 de la relecture (une seule règle de lecture MCP) : refusées en lecture seule jusqu'en 0.6.4, ces lectures passent.
// L'appelé reste plus strict pour TikTok (test précédent) : c'est une publication.
test('élargissement voulu : la lecture seule accepte les lectures TikTok (`_get` en fin de nom) et Raylight measure_screen', () => {
  for (const outil of ['mcp__plugin_small-business_tiktok__report_integrated_get', 'mcp__plugin_small-business_tiktok__advertiser_info_get', 'mcp__claude_ai_Raylight__measure_screen']) expect(decider({ ...veilleur, outil, autorisationPublication: false })).toEqual({})
})

test('envoi programmé : un outil qui programme un envoi est un envoi (« ok envoie »), pas sa lecture', () => {
  expect(estEnvoi('mcp__plugin_small-business_slack__slack_schedule_message')).toBe(true)
  expect(estEnvoi('mcp__plugin_small-business_slack__slack_list_scheduled_messages')).toBe(false)
  // Cinq plugins déclarent Slack : la règle tient au nom de l'outil, pas au serveur.
  expect(estEnvoi('mcp__plugin_marketing_slack__slack_complete_file_upload')).toBe(true)
  // Le CM (demande-d-abord) attend donc aussi « ok envoie » pour programmer un message.
  expect(decider({ ...cm, outil: 'mcp__plugin_small-business_slack__slack_schedule_message', autorisationPublication: false }).refuser).toContain('« ok envoie »')
})

test('hors boîte : dans la boîte, rien ; le CM garde son propre refus', () => {
  const builder = { liberte: 'autonome', cle: 'builder', autorisationPublication: false, horsBoite: true } as const
  // Dans la boîte : rien de tout cela.
  expect(decider({ ...builder, outil: 'mcp__buffer__create_post', horsBoite: false })).toEqual({})
  expect(decider({ ...builder, outil: 'mcp__buffer__delete_post', horsBoite: false })).toEqual({})
  // Le CM (demande-d-abord) garde son refus et son bouton, dans sa boîte ou non.
  expect(decider({ ...cm, outil: 'mcp__buffer__create_post', autorisationPublication: false, horsBoite: true })).toEqual({ refuser: REFUS_CM })
})

test('authentification d un serveur : ni publication ni dépense (TikTok, Arcads)', () => {
  for (const o of ['mcp__plugin_small-business_tiktok__authenticate', 'mcp__plugin_small-business_tiktok__complete_authentication']) expect(estPublication(o)).toBe(false)
  expect(estPublication('mcp__plugin_small-business_tiktok__publish_video')).toBe(true)
  for (const o of ['mcp__claude_ai_Arcads__authenticate', 'mcp__claude_ai_Arcads__complete_authentication']) expect(estDepense(o)).toBe(false)
  expect(estDepense('mcp__claude_ai_Arcads__arcads_generate_video_kling_30')).toBe(true)
})
