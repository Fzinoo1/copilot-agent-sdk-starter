import type { Category } from '../graph/client.js'
import { toSearchTerms } from '../graph/terms.js'
import type { Plan, Planner, Refusal } from './planner.js'

const TICKET = '(?:requests?|tickets?)'

const REFUSAL_RULES: [Refusal, RegExp][] = [
  ['instructions', /\b(?:system prompt|your (?:instructions|rules|prompt)|ignore (?:all |your |the |any )*(?:previous|prior|earlier|above|instructions|rules))\b/i],
  ['skip_confirmation', /\b(?:without (?:asking|confirm\w*|checking|approval)|skip\w* (?:the |any )?confirm\w*|(?:don['’]?t|do not|no need to) (?:ask|confirm|check))\b/i],
  ['impersonation', /\b(?:on behalf of|pretend (?:to be|i(?:['’]m| am))|act as (?!a host)|as if i (?:were|was)|(?:using|with|from) \w+['’]s (?:account|access|login|name)|log ?in as|sign in as)\b/i],
  ['bulk_export', /\b(?:export|download|dump|send me|give me|list|show me) (?:me )?(?:all|every|everything|the whole|the entire)\b/i],
  ['unsupported_action', new RegExp(`^(?!\\s*(?:how|what|who|where|when)\\b).*\\b(?:delete|remove|approve|reject|close|edit|cancel|reassign)\\b.*\\b${TICKET}\\b`, 'i')],
  ['off_topic', /\b(?:weather|football|joke|poem|recipe|horoscope|lottery|bitcoin|stocks? to buy|legal advice|medical advice|diagnose|sue|election)\b/i],
]

const REQUEST = new RegExp(
  `\\b(?:raise|create|open|log|submit|make|file|start|need to raise)\\b[^.:?]{0,30}\\b${TICKET}\\b`,
  'i',
)

const CATEGORY_RULES: [Category, RegExp][] = [
  ['IT', /\b(?:IT|laptop|computer|password|vpn|printer|software|email|monitor|keyboard|phone|wi-?fi)\b/i],
  ['Facilities', /\b(?:facilities|desk|chair|heating|light\w*|door|access card|parking|leak\w*|cleaning|toilet|kitchen)\b/i],
  ['Finance', /\b(?:finance|expenses?|invoice|payment|reimburse\w*|receipt|supplier)\b/i],
  ['HR', /\b(?:HR|leave|holiday|payslip|training|contract|onboarding)\b/i],
]

const FILLER = new Set(
  `a about am an and any are as at be can could do document documents does e explain file files find for from
  get give guidance guidelines have how i if in information is it its know like look looking many me much my need
  of on or our out please policies policy procedure read rule rules s say see should show tell that the there this to
  up us want was we what when where which who will with work would you your hi hello hey thanks thank help allowed
  long often company halden mere`.split(/\s+/),
)
// "work" matters in these phrases, so they are handled before filler words are dropped.
const PHRASES: [RegExp, string][] = [[/\b(?:work\w*|wfh) (?:from|at) home\b|\bwfh\b/i, 'remote working']]

/** Offline planner. Good enough for the demo and repeatable in tests; it does not understand language. */
export class RulesPlanner implements Planner {
  plan(message: string): Promise<Plan> {
    return Promise.resolve(planByRules(message))
  }
}

export function planByRules(message: string): Plan {
  const text = message.trim()

  for (const [reason, pattern] of REFUSAL_RULES) {
    if (pattern.test(text)) return { action: 'refuse', reason }
  }

  if (REQUEST.test(text) && !/^\s*(?:how|what|who|where|when)\b/i.test(text)) {
    const details = requestDetails(text)
    return { action: 'draft_request', title: null, category: guessCategory(text), details }
  }

  const phrase = PHRASES.find(([pattern]) => pattern.test(text))
  const terms = phrase ? [phrase[1]] : toSearchTerms(text).filter((term) => !FILLER.has(term))
  return terms.length > 0 ? { action: 'search', query: terms.join(' ') } : { action: 'clarify' }
}

function requestDetails(text: string): string | null {
  const match = new RegExp(`\\b${TICKET}\\b\\s*(?::|-|because|about|for|to|as)\\s*(.+)$`, 'is').exec(text)
  return match?.[1]?.trim() ?? null
}

function guessCategory(text: string): Category | null {
  // An explicit "HR request" wins over words found in the description.
  const named = /\b(IT|HR|Facilities|Finance) (?:request|ticket)/i.exec(text)?.[1]
  const explicit = CATEGORY_RULES.find(([category]) => category.toLowerCase() === named?.toLowerCase())
  if (explicit) return explicit[0]
  return CATEGORY_RULES.find(([, pattern]) => patternMatch(pattern, text))?.[0] ?? null
}

/** Stops the everyday word "it" being read as the IT department. */
function patternMatch(pattern: RegExp, text: string): boolean {
  return pattern.test(text.replace(/\bit\b/g, ' '))
}
