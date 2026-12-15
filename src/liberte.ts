import { normaliser } from './equipe'
import type { Liberte } from './fiche'

const RANG: Record<Liberte, number> = { autonome: 0, 'demande-d-abord': 1, 'lecture-seule': 2 }
export const plusStricte = (a: Liberte, b: Liberte): Liberte => (RANG[b] > RANG[a] ? b : a)

export type Decision = { refuser?: string; avertir?: string }

export const REFUS_PUBLICATION = 'Publication à valider : clique « Autoriser une publication » dans /equipe ou réponds en commençant par « ok publie »'

// Dans le sous-agent d'un employé appelé : le message nomme le cas exact et dit comment autoriser (le bouton du panneau n'y est pas toujours visible, « ok publie » marche toujours).
export const REFUS_PUBLICATION_SOUS_AGENT = 'Publication à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'
export const REFUS_DEPENSE_SOUS_AGENT = 'Dépense de crédits à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

const PUBLICATION = [
  'mcp__buffer__create_post',
  'mcp__buffer__edit_post',
  'mcp__claude_ai_HubSpot__manage_social_posts',
  'mcp__claude_ai_Arcads__arcads_prepare_tiktok_post',
  // Un même outil HubSpot lit, rédige et publie ; la doc publique ne nomme pas l'argument qui les sépare : accord à chaque appel, brouillon compris.
  'mcp__claude_ai_HubSpot__manage_blog_post',
  'mcp__claude_ai_HubSpot__manage_landing_page',
  'mcp__claude_ai_HubSpot__manage_website_page',
  // Klaviyo : formulaire mis en ligne, avis client passé à « published ».
  'mcp__plugin_marketing_klaviyo__publish_form',
  'mcp__plugin_marketing_klaviyo__update_review',
  // Shopify : le thème devient celui de la boutique, le brouillon passe en vente.
  'mcp__plugin_small-business_shopify__theme_publish',
  'mcp__plugin_small-business_shopify__publish-digital-product',
]
const PUBLICATION_PREFIXES = ['mcp__plugin_small-business_tiktok__', 'mcp__claude_ai_Arcads__arcads_publish_']

// Lecture seule : liste blanche (tout ce qui n'y est pas est refusé).
const OUTILS_LECTURE = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'ToolSearch', 'Skill', 'mcp__equipe-ia__demander_a']
// Testé sur le nom de l'outil seul (après le dernier `__`) : le nom du serveur ne blanchit rien.
// `_get` en fin de nom : lectures du connecteur TikTok for Business (advertiser_info_get, report_integrated_get) ; `measure_` : Raylight measure_screen.
const MCP_LECTURE = /(^|[_-])(get|list|read|view|measure)[_-]|[_-]get$|search|fetch|query/
// graphql et sql peuvent porter une mutation ou une écriture : jamais en lecture seule. access_to et bypass ouvrent un accès : Vercel get_access_to_vercel_url crée un lien de partage.
export const MCP_ECRITURE = /graphql|sql|create|update|delete|send|publish|edit|manage|write|remove|move|generate|submit|exec|access_to|bypass/
const BASH_LECTURE = ['ls', 'cat', 'head', 'tail', 'grep', 'wc', 'pwd', 'echo', 'which', 'stat', 'du', 'df', 'diff', 'find', 'basename', 'dirname', 'realpath']
const GIT_LECTURE = ['log', 'status', 'diff', 'show', 'rev-parse', 'ls-files', 'blame', 'describe', 'shortlog', 'grep', 'ls-tree', 'cat-file', 'rev-list']

function segmentLecture(mots: string[]): boolean {
  const [cmd, ...args] = mots
  if (cmd === 'find') return !args.some((a) => /^-(exec|ok|delete|fprint|fls)/.test(a))
  if (cmd !== 'git') return cmd !== undefined && BASH_LECTURE.includes(cmd)
  let i = 0
  while (args[i] === '--no-pager' || args[i] === '-C') i += args[i] === '-C' ? 2 : 1
  // --output écrit un fichier ; -O (git grep) et --ext-diff/--textconv lancent un programme.
  return GIT_LECTURE.includes(args[i] ?? '') && !args.some((a) => /^(--output|-O|--open-files-in-pager|--ext-diff|--textconv)/.test(a))
}

// Plusieurs commandes liées par && || ; | : chacune doit être une lecture. Ni redirection, ni substitution, ni arrière-plan, ni retour à la ligne.
function bashLecture(commande: string): boolean {
  if (/[<>`$\n\r]/.test(commande) || /&/.test(commande.replace(/&&/g, ''))) return false
  return commande.split(/&&|\|\||;|\|/).every((seg) => segmentLecture(seg.trim().split(/\s+/)))
}

// Lecture MCP : même règle pour la lecture seule et pour la garde hors boîte.
function lectureMcp(outil: string): boolean {
  const nom = outil.split('__').pop() ?? ''
  return outil.startsWith('mcp__') && MCP_LECTURE.test(nom) && !MCP_ECRITURE.test(nom)
}

function lectureAutorisee(o: { outil: string; commande?: string; sousType?: string }): boolean {
  if (OUTILS_LECTURE.includes(o.outil)) return true
  if (o.outil === 'Agent') return true
  if (o.outil === 'Bash') return bashLecture(o.commande ?? '')
  return lectureMcp(o.outil)
}

// `git` suivi d'options éventuelles (`-C dir`, `-c k=v`, `--no-pager`) puis de la sous-commande.
const GIT = String.raw`\bgit(?:\s+(?:-[Cc]\s+\S+|--?[\w-]+(?:=\S+)?))*\s+`
const DESTRUCTIF = new RegExp(String.raw`\brm\s+-rf\b|` + GIT + String.raw`reset\s+--hard\b|` + GIT + String.raw`push\s+(?:.*\s)?(?:--force\b|-f\b)|\blaunchctl\s+(?:unload|bootout)\b|\bsudo\s`)

const parNom = (outil: string, noms: string[], prefixes: string[]) => noms.includes(outil) || prefixes.some((p) => outil.startsWith(p))
// S'authentifier à un serveur (authenticate, complete_authentication) n'est ni publier ni dépenser.
const estAuth = (outil: string): boolean => /__(authenticate|complete_authentication)$/.test(outil)

// Arguments de l'appel, tels que l'événement tool.call les porte.
type Args = Record<string, unknown>
// Publier une page d'artefact encore privée est libre (réglage du 15/12) ; déjà partagée, c'est une publication.
// Le serveur exige `shared_live` pour republier une page partagée et refuse une valeur fausse : absent ou « owner », la page est privée.
const PAGE_ARTEFACT = /^mcp__claude-artifacts__(publish_version|publish_files|edit_version)$/
const pagePrivee = (outil: string, args: Args = {}): boolean => PAGE_ARTEFACT.test(outil) && (args.shared_live === undefined || args.shared_live === 'owner')

export const estPublication = (outil: string, args?: Args): boolean => !estAuth(outil) && (parNom(outil, PUBLICATION, PUBLICATION_PREFIXES) || (PAGE_ARTEFACT.test(outil) && !pagePrivee(outil, args)))

// Serveurs payants : dans un sous-agent appelé, tout outil qui n'est pas en lecture (nom contenant get_, list_, search, view_, probe, show_ ou read_) demande l'accord d'Antoine comme une publication.
// Artlist et Raylight existent deux fois : connecteur claude.ai et serveur local. La casse compte.
const DEPENSE_SERVEURS = ['mcp__claude_ai_ElevenLabs__', 'mcp__claude_ai_Arcads__', 'mcp__claude_ai_Raylight__', 'mcp__raylight__', 'mcp__claude_ai_artlist__', 'mcp__artlist__']
const LECTURE = /get_|list_|search|view_|probe|show_|read_/
// Vrais noms qui trompent LECTURE, d'après leurs descriptions (relevé du 15/12). Lectures sans le mot : contrôles gratuits de Raylight, jamais `render_` en bloc (`render_draft` d'Artlist facture).
const LECTURE_PAR_NOM = ['render_stills', 'render_filmstrip', 'render_waveform', 'check_sync', 'explain_pose', 'measure_screen', 'agents_get', 'agents_list']
// Dépenses malgré le mot : consultations facturées d'Arcads, puis `show_your_app` (coût non prouvé, retenu par prudence) et une écriture d'ElevenLabs (`review_`).
const DEPENSE_PAR_NOM = ['arcads_search_creators', 'arcads_search_social_posts', 'arcads_show_social_posts', 'arcads_get_creator_stats', 'arcads_get_social_post_comments', 'arcads_show_your_app', 'agents_review_merge_proposal']
export const estDepense = (outil: string): boolean => {
  const serveur = DEPENSE_SERVEURS.find((p) => outil.startsWith(p))
  if (serveur === undefined || estAuth(outil)) return false
  const nom = outil.slice(serveur.length)
  return DEPENSE_PAR_NOM.includes(nom) || !(LECTURE.test(nom) || LECTURE_PAR_NOM.includes(nom))
}

export const REFUS_ENVOI = 'Envoi à valider : clique « Autoriser un envoi » dans /equipe ou réponds en commençant par « ok envoie »'
export const REFUS_ENVOI_SOUS_AGENT = 'Envoi à valider : écris « ok envoie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

// Envoi : mail (le brouillon `create_draft` reste permis), e-mailing HubSpot, puis tout outil MCP qui envoie ou programme un envoi (send, survey, reply, respond, schedule : Slack slack_schedule_message, schedule_campaign ; complete_file_upload : Slack peut poster le fichier déposé dans un canal ; hors lecture) : `manage_campaign_objects` reste une écriture de CRM, pas un envoi.
const ENVOI = [
  'mcp__claude_ai_Gmail__send_message',
  'mcp__claude_ai_Gmail__reply',
  'mcp__claude_ai_Gmail__forward',
  'mcp__claude_ai_HubSpot__manage_marketing_email',
  // Klaviyo : un flow passé à « live » envoie ses messages tout seul.
  'mcp__plugin_marketing_klaviyo__update_flow',
]
export const estEnvoi = (outil: string): boolean => {
  if (ENVOI.some((x) => x.toLowerCase() === outil.toLowerCase())) return true
  const nom = (outil.split('__').pop() ?? '').toLowerCase()
  return outil.startsWith('mcp__') && /send|survey|reply|respond|schedule|complete_file_upload/.test(nom) && !/(^|[_-])(get|list|read|view)[_-]|search/.test(nom)
}

export const REFUS_AGENT_SOUS_AGENT = 'Un seul niveau : un employé appelé ne lance pas de sous-agent (outil Agent refusé).'

export const REFUS_ACTION_SOUS_AGENT = 'Achat, déploiement, partage ou commande fourre-tout à valider : écris « ok publie » dans le chat pour autoriser cet appel (un seul appel autorisé)'

// Nom d'un outil MCP après son serveur, en minuscules (même découpe que les emprunts).
const nomMcp = (outil: string): string => outil.split('__').slice(2).join('__').toLowerCase()
const DESTRUCTION_MCP = /delete|remove|trash|destroy|purge/
// Acheter, puis mettre en production : déployer, promouvoir des règles Vercel (update_bulk_redirect_version, update_route_versions), faire pointer un domaine (assign_alias, add_project_domain).
const ACHAT_PRODUCTION = /buy|purchase|checkout|transfer|deploy|promote|rollback|rolling_release|redirect_version|route_versions|alias|project_domain/
// Partager, dont ouvrir un accès protégé (access_to, bypass). Enfin les commandes fourre-tout, qui peuvent tout écrire : PostHog `exec` (décision d'Antoine), Shopify graphql_mutation, Buffer execute_mutation, Stripe stripe_api_write.
const PARTAGE_FOURRE_TOUT = /share|access_to|bypass|mutation|api_write|^exec$/

// Garde hors boîte, liste blanche : lire (même règle que la lecture seule) ou se connecter est libre, testé avant tout le reste ; tout autre outil MCP agit.
// Une consultation facturée agit aussi : Arcads arcads_search_creators a un nom de lecture mais coûte des crédits.
export const agitMcp = (outil: string): boolean => outil.startsWith('mcp__') && !estAuth(outil) && (estDepense(outil) || !lectureMcp(outil))

// Lire ou naviguer sans rien changer : pas d'avertissement hors boîte (réglage du 15/12, plus de la moitié des appels réels en déclenchaient un).
// À part de lectureMcp, qui ouvre aussi la lecture seule et les emprunts : ici on ne fait que taire un avertissement, aucun refus n'est levé.
// Le nom commence par le verbe, après le préfixe éventuel du serveur (firecrawl_scrape, arcads_get_credits) ; sinon, c'est un nom exact.
const PREFIXE = '^((agents|app|app_ax|arcads|browser|camofox|creative|db|desktop|firecrawl|notion|store|stripe_api|theme|tool)[_-])?'
const VERBE_LECTURE = new RegExp(PREFIXE + String.raw`(get|list|read|view|show|find|search|fetch|query|describe|discover|inspect|check(?=[_-])|explain|compare|count|aggregate|detect|trace|download|extract|scrape|crawl|map|parse|probe|run_(\w+_)?report)([_-]|$)`)
const NOM_LECTURE = new RegExp(PREFIXE + '((take_)?(screenshot|snapshot)|batch_url_inspection|credit_usage|details|export|guidance|guide|index_status|info|list|profiles|render_(asset|hubspot_home)|status|studio_(open|sessions)|usage|whoami)$')
// Ces gestes ne sont de la navigation que sur un serveur qui pilote un navigateur ou l'écran : ailleurs, `forward` ou `new_page` agirait.
const PILOTE = /^mcp__(agent-desktop|camofox|claude-in-chrome|computer-use|playwright|plugin_ecc_chrome-devtools|scrapling)__/
const NAVIGATION = new RegExp(PREFIXE + '(navigate(_back|_page)?|open|back|forward|refresh|scroll(_to)?|mouse_wheel|zoom|wait(_for)?|(new|close)_page|close|(create|close)_tab|tabs(_(context|create|close)_mcp)?|(open_request|close)_session|(session_)?make_request|network_requests?|console_messages|observe|links|images|table_rows|actionables|ax)$')
function consulte(outil: string, args: Args = {}): boolean {
  // Un même outil lit ou agit selon son argument : le geste du `computer` de Chrome, la méthode HTTP de make_request.
  const nom = nomMcp(outil) === 'computer' ? String(args.action) : nomMcp(outil)
  if (nom.endsWith('make_request') && (args.method ?? 'GET') !== 'GET') return false
  // Un nom double agit : get_or_create_drive.
  return LECTURE_PAR_NOM.includes(nom) || NOM_LECTURE.test(nom) || (PILOTE.test(outil) && NAVIGATION.test(nom)) || (VERBE_LECTURE.test(nom) && !/[_-](or|and)[_-]/.test(nom))
}

// Outil qui agit hors boîte et attend l'accord : le refus à montrer, ou null (au plus un avertissement).
// L'envoi d'abord : seul « ok envoie » l'ouvre (majAccords trie par estEnvoi) ; le reste s'ouvre par « ok publie ».
export function refusHorsBoite(outil: string, args?: Args): string | null {
  if (estEnvoi(outil)) return REFUS_ENVOI_SOUS_AGENT
  if (pagePrivee(outil, args)) return null
  // Hors boîte, tout nom qui contient `publish` publie.
  if (estPublication(outil, args) || nomMcp(outil).includes('publish')) return REFUS_PUBLICATION_SOUS_AGENT
  if (estDepense(outil)) return REFUS_DEPENSE_SOUS_AGENT
  return ACHAT_PRODUCTION.test(nomMcp(outil)) || PARTAGE_FOURRE_TOUT.test(nomMcp(outil)) ? REFUS_ACTION_SOUS_AGENT : null
}

// Employé appelé par demander_a, même autonome et avec un outil de sa boîte : le refus à montrer, ou null. Partager ou lancer une commande fourre-tout de sa boîte n'y est pas.
export function refusAppele(outil: string, args?: Args): string | null {
  if (estPublication(outil, args)) return REFUS_PUBLICATION_SOUS_AGENT
  // Avant la dépense : un outil qui envoie et dépense (Raylight send_feedback) ne s'ouvre que par « ok envoie » (majAccords trie par estEnvoi).
  if (estEnvoi(outil)) return REFUS_ENVOI_SOUS_AGENT
  if (estDepense(outil)) return REFUS_DEPENSE_SOUS_AGENT
  return agitMcp(outil) && ACHAT_PRODUCTION.test(nomMcp(outil)) ? REFUS_ACTION_SOUS_AGENT : null
}

// `horsBoite` : l'outil n'est pas dans la boîte de référence (titulaire, ou Chef sans titulaire : socle, fiche, emprunts) ; calculé sans le mode de filtrage.
export function decider(o: { liberte: Liberte | null; cle: string | null; outil: string; args?: Args; commande?: string; sousType?: string; autorisationPublication: boolean; enSousAgent?: boolean; horsBoite?: boolean }): Decision {
  if (o.enSousAgent && o.outil === 'Agent') return { refuser: REFUS_AGENT_SOUS_AGENT }
  if (o.liberte === 'lecture-seule' && !lectureAutorisee(o))
    return { refuser: o.outil === 'Bash' ? "Lecture seule : cette commande Bash n'est pas une lecture évidente (ls, cat, grep, git log/status/diff…), elle est refusée." : `Lecture seule : ${o.outil} est refusé (seuls les outils de lecture sont permis).` }
  if (o.enSousAgent && !o.autorisationPublication) {
    const refus = refusAppele(o.outil, o.args)
    if (refus !== null) return { refuser: refus }
  }
  if (o.liberte === 'demande-d-abord' && estPublication(o.outil, o.args) && !o.autorisationPublication) return { refuser: REFUS_PUBLICATION }
  if (o.liberte === 'demande-d-abord' && estEnvoi(o.outil) && !o.autorisationPublication) return { refuser: o.enSousAgent ? REFUS_ENVOI_SOUS_AGENT : REFUS_ENVOI }
  // Outil MCP d'un autre employé, quel que soit le filtrage (en strict il était caché, en priorité il est offert), en liste blanche :
  // lire ou se connecter est libre ; publier, envoyer (même programmé), dépenser, acheter, déployer, partager ou lancer une commande fourre-tout attend l'accord ; le reste avertit sans bloquer.
  if (o.horsBoite && agitMcp(o.outil)) {
    const refus = refusHorsBoite(o.outil, o.args)
    if (refus !== null) return o.autorisationPublication ? {} : { refuser: refus }
    if (pagePrivee(o.outil, o.args) || consulte(o.outil, o.args)) return {}
    return { avertir: DESTRUCTION_MCP.test(nomMcp(o.outil)) ? `Destruction avec l'outil d'un autre employé (${o.outil}) : vérifie avant de continuer.` : `Action avec l'outil d'un autre employé (${o.outil}) : ni lecture ni connexion, vérifie avant de continuer.` }
  }
  // Troisième garde-fou, pour tous les employés (décision d'Antoine du 09/12) : publier, envoyer/dépenser, détruire.
  if (o.outil === 'Bash' && DESTRUCTIF.test(o.commande ?? '')) return { avertir: 'Commande destructrice : vérifie avant de continuer.' }
  return {}
}

// Seulement les commits simples : un message entre guillemets peut contenir n'importe quoi, on n'y touche pas.
export function ajouterTrailer(commande: string, nom: string): string | null {
  if (/&&|\|\||;|\||\$\(|`|<<|\n/.test(commande)) return null
  if (!/^\s*git\s+commit\b/.test(commande)) return null
  if (!/(^|\s)(-[a-zA-Z]*[mF]|--message|--file)(\s|=|$)/.test(commande)) return null
  if (/\s--(\s|$)/.test(commande) || /--trailer\s+["']?Employé:/.test(commande)) return null
  return `${commande.trimEnd()} --trailer "Employé: ${nom}"`
}

// « ok publie » en tête seulement : citée ou au milieu d'une phrase, l'expression n'accorde rien.
export const estAccordPublication = (message: string): boolean => /^\s*ok\s+publie\b(?!\s+(pas|plus|jamais)\b)/.test(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, ' '))

// « ok envoie » en tête seulement, comme « ok publie » ; l'un n'accorde pas l'autre.
export const estAccordEnvoi = (message: string): boolean => /^\s*ok\s+envoie\b(?!\s+(pas|plus|jamais)\b)/.test(normaliser(message).replace(/[^\p{L}\p{N}\s]/gu, ' '))
