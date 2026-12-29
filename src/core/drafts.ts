import { randomUUID } from 'node:crypto'
import type { RequestFields } from '../graph/client.js'

export const DRAFT_TTL_MS = 10 * 60 * 1000

export interface Draft {
  id: string
  fields: Readonly<RequestFields>
  expiresAt: number
}

/** One active draft per user and conversation, held in memory. */
export class DraftStore {
  private readonly drafts = new Map<string, Draft>()

  constructor(private readonly now: () => number = Date.now) {}

  put(owner: string, fields: RequestFields): Draft {
    this.removeExpired()
    const draft = { id: randomUUID(), fields: { ...fields }, expiresAt: this.now() + DRAFT_TTL_MS }
    this.drafts.set(owner, draft)
    return draft
  }

  peek(owner: string): Draft | undefined {
    const draft = this.drafts.get(owner)
    return draft && draft.expiresAt > this.now() ? draft : undefined
  }

  /**
   * Removes and returns the draft in one synchronous step, so two clicks cannot both get it.
   * `id` comes from a card button; a button on an older card no longer matches.
   */
  take(owner: string, id?: string): Draft | undefined {
    const draft = this.peek(owner)
    if (!draft || (id !== undefined && id !== draft.id)) return undefined
    this.drafts.delete(owner)
    return draft
  }

  private removeExpired(): void {
    for (const [owner, draft] of this.drafts) {
      if (draft.expiresAt <= this.now()) this.drafts.delete(owner)
    }
  }
}
