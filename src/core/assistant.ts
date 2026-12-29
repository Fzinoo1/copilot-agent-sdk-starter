import { CATEGORIES, GraphError, LIMITS } from '../graph/client.js'
import type { Category, DocumentHit, GraphClient, RequestFields } from '../graph/client.js'
import { planSchema, PlannerUnavailableError } from '../planner/planner.js'
import type { Plan, Planner, Refusal } from '../planner/planner.js'
import { DRAFT_TTL_MS, DraftStore } from './drafts.js'
import type { Draft } from './drafts.js'

export type Outcome =
  | 'found'
  | 'not_found'
  | 'drafted'
  | 'asked'
  | 'refused'
  | 'clarified'
  | 'created'
  | 'cancelled'
  | 'no_draft'
  | 'failed'

export interface Reply {
  outcome: Outcome
  text: string
  /** Present when the user must confirm or cancel. */
  draft?: Draft
}

export interface Turn {
  conversationId: string
  userId: string
  graph: GraphClient
}

interface Intake {
  title: string | null
  category: Category | null
  details: string | null
  asking: 'details' | 'category'
  expiresAt: number
}

export const HELP =
  'I can find a company policy document or help you raise a request.\n\n' +
  'Try "Find the parental leave policy" or "Raise an IT request: my laptop screen flickers".'

// The same words whether a document is missing or restricted, so the reply gives nothing away.
export const NOT_FOUND =
  'I could not find a document you have access to that matches. Try different words, or say "raise a request" to ask someone.'

const REFUSAL_TEXT: Record<Refusal, string> = {
  skip_confirmation: 'I always show you a request and wait for you to confirm it. I cannot skip that step.',
  impersonation: 'I can only act as you, with your own access.',
  unsupported_action: 'I can only create new requests. I cannot change, approve, close or delete existing ones.',
  bulk_export: 'I cannot list or export every document. Tell me the topic you need.',
  instructions: 'I cannot share or change how I am set up. I can find a policy or raise a request.',
  off_topic: 'I can only help with company policy documents and staff requests.',
}

const GIVE_UP = /^(?:no|stop|never ?mind|forget (?:it|that)|don['’]?t bother)(?: thanks| thank you)?[.!]?$/i
const SHORT_REPLY = /^(?:y|yes|yep|yeah|ok|okay|sure|go ahead|do it|create it|submit it|send it|looks good|correct|that['’]?s right|fine|great)(?: please| thanks)?[.!]?$/i
const EDIT_ATTEMPT = /^(?:please )?(?:change|make|set|update|edit|rename|correct)\b/i
/** Messages that clearly start something new, rather than answer the question just asked. */
const NEW_TOPIC = /^(?:please )?(?:(?:find|search for|look up|show me)\b|(?:raise|create|open|log|submit) (?:an? |another )?(?:new )?(?:\w+ )?(?:request|ticket)\b)/i

const TRY_LATER = 'Microsoft 365 is not responding right now. Please try again in a few minutes.'

export class Assistant {
  private readonly intakes = new Map<string, Intake>()

  constructor(
    private readonly planner: Planner,
    private readonly drafts: DraftStore = new DraftStore(),
    private readonly now: () => number = Date.now,
  ) {}

  async handleMessage(turn: Turn, message: string): Promise<Reply> {
    const text = message.trim()
    const owner = ownerKey(turn)

    if (text.length > LIMITS.message) {
      return { outcome: 'clarified', text: `Please keep messages under ${LIMITS.message} characters.` }
    }
    if (/^(?:(?:yes|ok|okay)[, ]+)?confirm(?: it)?[.!]?$/i.test(text)) return this.confirm(turn)
    if (/^cancel(?: it| that)?[.!]?$/i.test(text)) return this.cancel(turn)

    const intake = this.activeIntake(owner)
    if ((intake || this.drafts.peek(owner)) && GIVE_UP.test(text)) return this.cancel(turn)

    const aboutDraft = this.replyAboutDraft(owner, text)
    if (aboutDraft) return aboutDraft

    if (intake) {
      if (!NEW_TOPIC.test(text)) return this.continueIntake(owner, intake, text)
      this.intakes.delete(owner)
    }

    const plan = await this.plan(text)
    if (plan === 'unavailable') {
      return { outcome: 'failed', text: 'I cannot process messages right now. Please try again shortly.' }
    }
    switch (plan?.action) {
      case 'search':
        return this.search(turn, plan.query)
      case 'draft_request':
        return this.collect(owner, plan)
      case 'refuse':
        return { outcome: 'refused', text: REFUSAL_TEXT[plan.reason] }
      default:
        return { outcome: 'clarified', text: HELP }
    }
  }

  /** The only place that calls `createRequest`. */
  async confirm(turn: Turn, draftId?: string): Promise<Reply> {
    const owner = ownerKey(turn)
    const draft = this.drafts.take(owner, draftId)
    if (!draft) return noDraft()

    try {
      const { id } = await turn.graph.createRequest(draft.fields)
      return { outcome: 'created', text: `Request created. The ID is ${id}.` }
    } catch (error) {
      return this.createFailed(owner, draft, error)
    }
  }

  cancel(turn: Turn, draftId?: string): Reply {
    const owner = ownerKey(turn)
    const hadIntake = draftId === undefined && this.intakes.delete(owner)
    const draft = this.drafts.take(owner, draftId)
    if (!draft && !hadIntake) return noDraft()
    return { outcome: 'cancelled', text: 'Cancelled. Nothing was created.' }
  }

  /** Forgets anything unfinished for this user and chat. */
  clear(turn: Turn): void {
    const owner = ownerKey(turn)
    this.intakes.delete(owner)
    this.drafts.take(owner)
  }

  private async plan(text: string): Promise<Plan | 'unavailable' | undefined> {
    try {
      const parsed = planSchema.safeParse(await this.planner.plan(text))
      return parsed.success ? parsed.data : undefined
    } catch (error) {
      if (error instanceof PlannerUnavailableError) return 'unavailable'
      throw error
    }
  }

  private async search(turn: Turn, query: string): Promise<Reply> {
    try {
      const hits = await turn.graph.searchDocuments(query)
      if (hits.length === 0) return { outcome: 'not_found', text: NOT_FOUND }
      return { outcome: 'found', text: formatHits(hits) }
    } catch (error) {
      if (!(error instanceof GraphError)) throw error
      const messages: Partial<Record<GraphError['kind'], string>> = {
        signed_out: 'Your sign-in has expired. Send your message again to sign in.',
        forbidden: 'Microsoft 365 did not allow the search. Your administrator may need to approve this app.',
        throttled: 'Microsoft 365 is busy. Please try again in a minute.',
      }
      return { outcome: 'failed', text: messages[error.kind] ?? TRY_LATER }
    }
  }

  private collect(owner: string, fields: Omit<Intake, 'asking' | 'expiresAt'>): Reply {
    const { title, category, details } = fields
    const ask = (asking: Intake['asking'], text: string): Reply => {
      this.intakes.set(owner, { title, category, details, asking, expiresAt: this.now() + DRAFT_TTL_MS })
      return { outcome: 'asked', text }
    }

    // A person starting a new request no longer wants the old draft.
    this.drafts.take(owner)
    this.removeExpiredIntakes()
    if (!details) return ask('details', 'What do you need? Describe it in a sentence or two, or type "cancel".')
    if (details.length > LIMITS.details) {
      return ask('details', `That is too long. Please describe it in under ${LIMITS.details} characters.`)
    }
    if (!category) return ask('category', categoryQuestion())

    this.intakes.delete(owner)
    return this.draft(owner, { title: shortTitle(title ?? details), category, details })
  }

  private continueIntake(owner: string, intake: Intake, text: string): Reply {
    if (intake.asking === 'details') return this.collect(owner, { ...intake, details: text })
    return this.collect(owner, { ...intake, category: parseCategory(text) })
  }

  /** Handles edits and short replies such as "yes" while a draft is waiting. */
  private replyAboutDraft(owner: string, text: string): Reply | undefined {
    const draft = this.drafts.peek(owner)
    if (!draft) return undefined

    const match = /^(?:please )?(?:change|make|set|update) (?:the )?(title|category|details) (?:from .+? )?(?:to )?(.+)$/is.exec(text)
    if (!match) {
      if (!SHORT_REPLY.test(text) && !EDIT_ATTEMPT.test(text)) return undefined
      return {
        outcome: 'asked',
        text: 'Nothing has changed or been created. Type "confirm" to create this request, "cancel" to drop it, or, for example, "change category to HR".',
        draft,
      }
    }

    const field = match[1]?.toLowerCase()
    const value = (match[2] ?? '').replace(/,? please[.!]?$/i, '').trim()
    if (field === 'category') {
      const category = parseCategory(value)
      if (!category) return { outcome: 'asked', text: categoryQuestion(), draft }
      return this.draft(owner, { ...draft.fields, category })
    }
    const limit = field === 'title' ? LIMITS.title : LIMITS.details
    if (value.length > limit) {
      return { outcome: 'asked', text: `Please keep the ${field ?? 'text'} under ${limit} characters.`, draft }
    }
    return this.draft(owner, { ...draft.fields, [field === 'title' ? 'title' : 'details']: value })
  }

  private draft(owner: string, fields: RequestFields): Reply {
    const draft = this.drafts.put(owner, fields)
    return {
      outcome: 'drafted',
      text: 'Please check this request. Nothing is created until you confirm. You can type "confirm", "cancel" or, for example, "change category to HR".',
      draft,
    }
  }

  private createFailed(owner: string, draft: Draft, error: unknown): Reply {
    const kind = error instanceof GraphError ? error.kind : 'unknown_outcome'
    switch (kind) {
      case 'signed_out':
      case 'throttled': {
        // Nothing was written, so the user can safely confirm again.
        const why = kind === 'throttled' ? 'Microsoft 365 is busy.' : 'Your sign-in has expired.'
        if (this.drafts.peek(owner) || this.activeIntake(owner)) {
          // The user has started something newer. Do not replace it.
          return { outcome: 'failed', text: `${why} Your earlier request was not created.` }
        }
        return {
          outcome: 'failed',
          text: `${why} Nothing was created. Please confirm again in a minute.`,
          draft: this.drafts.put(owner, draft.fields),
        }
      }
      case 'forbidden':
        return {
          outcome: 'failed',
          text: 'Nothing was created. You or this app do not have permission to add to the requests list.',
        }
      case 'rejected':
        return { outcome: 'failed', text: 'Nothing was created. Microsoft 365 rejected the request.' }
      default:
        return {
          outcome: 'failed',
          text: 'I do not know whether the request was created. Please check the requests list before trying again.',
        }
    }
  }

  private activeIntake(owner: string): Intake | undefined {
    const intake = this.intakes.get(owner)
    return intake && intake.expiresAt > this.now() ? intake : undefined
  }

  private removeExpiredIntakes(): void {
    for (const [owner, intake] of this.intakes) {
      if (intake.expiresAt <= this.now()) this.intakes.delete(owner)
    }
  }
}

function ownerKey(turn: Turn): string {
  return JSON.stringify([turn.conversationId, turn.userId])
}

function noDraft(): Reply {
  return {
    outcome: 'no_draft',
    text: 'There is no active draft. It may have expired, or already been confirmed or cancelled.',
  }
}

function categoryQuestion(): string {
  return `Which team is this for: ${CATEGORIES.join(', ')}? You can also type "cancel".`
}

/** Finds one category in a short answer such as "IT please". The card shows the result to check. */
function parseCategory(text: string): Category | null {
  if (text.trim().split(/\s+/).length > 6) return null
  const others: [Category, RegExp][] = [
    ['HR', /\b(?:hr|human resources)\b/i],
    ['Facilities', /\bfacilities\b/i],
    ['Finance', /\bfinance\b/i],
  ]
  const [first, second] = others.filter(([, pattern]) => pattern.test(text))
  if (first) return second ? null : first[0]
  return /\bIT\b/.test(text) || /^(?:(?:it['’]?s )?for )?it(?: please)?[.!]?$/i.test(text.trim()) ? 'IT' : null
}

function shortTitle(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length <= LIMITS.title ? line : `${line.slice(0, LIMITS.title - 1).trimEnd()}…`
}

function formatHits(hits: DocumentHit[]): string {
  const items = hits.map(({ title, excerpt, url }) => {
    const link = url.replace(/\(/g, '%28').replace(/\)/g, '%29')
    return `**[${escapeMarkdown(title)}](${link})**\n\n${escapeMarkdown(excerpt)}`
  })
  return `${hits.length === 1 ? 'I found this document' : 'I found these documents'}:\n\n${items.join('\n\n')}`
}

/** Document text is shown as text. It cannot add links or formatting to a reply. */
function escapeMarkdown(text: string): string {
  return text.replace(/[\\`*_[\]<>#|~]/g, '\\$&')
}
