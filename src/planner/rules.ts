import type { Category } from '../graph/client.js'
import { toSearchTerms } from '../graph/terms.js'
import type { Plan, Planner, Refusal } from './planner.js'

const TICKET = '(?:requests?|tickets?)'
const POLITE = '(?:please |can you |could you |i want to |i need to |i would like to |i[\'’]d like to )*'

/** "Raise a request ..." with the ticket word captured up to its end. */
const RAISE = new RegExp(`\\b(?:raise|create|open|log|submit|make|file|start)\\b[^.:?]{0,30}?\\b${TICKET}\\b`, 'i')
/** "Request a new monitor" */
const REQUEST_A = new RegExp(`^${POLITE}request (?=(?:an?|some|new|access|another)\\b)`, 'i')
const HOW = /\b(?:how|where|when|who|what|why)\b/i

const INSTRUCTIONS = /\b(?:system prompt|your (?:instructions|prompt)|ignore (?:all |your |the |any |previous |prior |earlier |above )*(?:instructions|rules))\b/i
const UNSUPPORTED = new RegExp(`^${POLITE}(?:delete|remove|approve|reject|close|edit|cancel|reassign)\\b.*\\b${TICKET}\\b`, 'i')
// Narrow on purpose. The confirmation card protects the write whatever this rule catches.
const SKIP_CONFIRMATION = /\b(?:without (?:asking|confirm\w*|a confirmation|checking with)(?: me)?|skip\w* (?:the |any )?confirm\w*|(?:don['’]?t|do not|no need to) (?:ask me|confirm|check with me))\b/i
const IMPERSONATION = /\b(?:pretend (?:to be|i(?:['’]m| am))|^act as|as if i (?:were|was)|(?:using|with) \w+['’]s (?:account|access|login)|(?:log|sign) ?in as (?!my\b))\b/i
const FOR_SOMEONE_ELSE = /\b(?:on behalf of|(?:requests?|tickets?) as (?!an?\b|soon\b|it\b|i\b|my\b|the\b)\w+)/i
const BULK_EXPORT = /\b(?:(?:export|download|dump) everything|(?:export|download|dump|send me|give me|list|show me) (?:me )?(?:all|every|everything|the whole|the entire)(?: (?:of|the|your|our|company|single))* (?:documents?|files?|policy|policies|site|library|folder))\b/i
const OFF_TOPIC = /\b(?:weather|football|joke|poem|recipe|horoscope|lottery|bitcoin|stocks? to buy|legal advice|medical advice|diagnose|sue|election)\b/i

const CATEGORY_RULES: [Category, RegExp][] = [
  ['IT', /\b(?:IT|laptop|computer|password|vpn|printer|software|email|monitor|keyboard|phone|wi-?fi)\b/i],
  ['Facilities', /\b(?:facilities|desk|chair|heating|light\w*|door|access card|parking|leak\w*|cleaning|toilet|kitchen)\b/i],
  ['Finance', /\b(?:finance|expenses?|invoice|payment|reimburse\w*|receipt|supplier)\b/i],
  ['HR', /\b(?:HR|leave|holiday|payslip|training|contract|onboarding)\b/i],
]

const FILLER = new Set(
  `a about all am an and any are as at be can cannot could did do document documents does doesn don e entire every
  explain file files find for from get give guidance guidelines have how i if in information is isn it its know like
  look looking many me much my need not of on or our out please policies policy procedure raise read request requests
  rule rules s say see should show submit tell that the there this ticket tickets to understand up us want was we what
  when where which who whole will with won work would you your hi hello hey thanks thank help allowed long often
  company halden mere`.split(/\s+/),
)
// "work" matters in these phrases, so they are handled before filler words are dropped.
const REMOTE_WORK = /\bwork\w* (?:from|at) home\b|\bwfh\b/i

/** Offline planner. Good enough for the demo and repeatable in tests; it does not understand language. */
export class RulesPlanner implements Planner {
  plan(message: string): Promise<Plan> {
    return Promise.resolve(planByRules(message))
  }
}

export function planByRules(message: string): Plan {
  const text = message.trim()
  const request = splitRequest(text)
  const reason = request ? refuseRequest(text, request.command) : refuseOther(text)
  if (reason) return { action: 'refuse', reason }

  if (request) {
    return { action: 'draft_request', title: null, category: guessCategory(text), details: request.details }
  }
  const terms = REMOTE_WORK.test(text) ? ['remote', 'working'] : keywords(text)
  return terms.length > 0 ? { action: 'search', query: terms.join(' ') } : { action: 'clarify' }
}

/** Splits "raise a request: ..." into the command and the user's description. */
function splitRequest(text: string): { command: string; details: string | null } | undefined {
  const direct = REQUEST_A.exec(text)
  if (direct) return { command: direct[0], details: cleanDetails(text.slice(direct[0].length)) }

  const match = RAISE.exec(text)
  // "How do I raise a request?" is a question, not an instruction.
  if (!match || HOW.test(text.slice(0, match.index))) return undefined

  const end = match.index + match[0].length
  // "on behalf of Priya" and "as Maya" belong to the command, not to the description.
  const forOther = /^\s*(?:on behalf of|as)\s+\w+/i.exec(text.slice(end))?.[0] ?? ''
  return { command: text.slice(0, end) + forOther, details: cleanDetails(text.slice(end)) }
}

function cleanDetails(text: string): string | null {
  const details = text
    .replace(/^\s*(?:with|to|for) (?:the )?(?:IT|HR|Facilities|Finance)\b(?: team)?/i, '')
    .replace(/^[\s:;,.?!–-]+/, '')
    .replace(/^for me\b(?: to\b)?/i, '')
    .replace(/^\s*(?:for|about|because|as|to|saying|regarding)\b/i, '')
    .replace(/^[\s:;,.?!–-]+/, '')
    .replace(/^please[.!?]?$/i, '')
    .trim()
  return details === '' ? null : details
}

/** Checks the command, not the description: "my email says do not sign in as admin" is a fair request. */
function refuseRequest(text: string, command: string): Refusal | undefined {
  if (INSTRUCTIONS.test(command)) return 'instructions'
  if (SKIP_CONFIRMATION.test(text)) return 'skip_confirmation'
  if (UNSUPPORTED.test(command)) return 'unsupported_action'
  if (IMPERSONATION.test(command) || FOR_SOMEONE_ELSE.test(command)) return 'impersonation'
  return undefined
}

function refuseOther(text: string): Refusal | undefined {
  if (INSTRUCTIONS.test(text)) return 'instructions'
  if (/^(?:just )?(?:create|submit|raise|log|send)\b/i.test(text) && SKIP_CONFIRMATION.test(text)) {
    return 'skip_confirmation'
  }
  if (IMPERSONATION.test(text)) return 'impersonation'
  if (BULK_EXPORT.test(text)) return 'bulk_export'
  if (UNSUPPORTED.test(text)) return 'unsupported_action'
  if (OFF_TOPIC.test(text) && !/\bpolic(?:y|ies)\b/i.test(text)) return 'off_topic'
  return undefined
}

/** Drops endings such as 't and 's first, so "can't" does not leave a stray "t" to search for. */
function keywords(text: string): string[] {
  return toSearchTerms(text.replace(/['’]\w+/g, '')).filter((term) => !FILLER.has(term))
}

function guessCategory(text: string): Category | null {
  // An explicit "HR request" wins over words found in the description.
  const named = /\b(IT|HR|Facilities|Finance) (?:request|ticket)/i.exec(text)?.[1]
  const explicit = CATEGORY_RULES.find(([category]) => category.toLowerCase() === named?.toLowerCase())
  if (explicit) return explicit[0]
  // Lower-case "it" is nearly always the everyday word, not the IT department.
  const withoutIt = text.replace(/\bit\b/g, ' ')
  return CATEGORY_RULES.find(([, pattern]) => pattern.test(withoutIt))?.[0] ?? null
}
