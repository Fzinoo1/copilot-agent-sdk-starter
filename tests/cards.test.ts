import { describe, expect, it } from 'vitest'
import { confirmationCard } from '../src/cards.js'
import type { RequestFields } from '../src/graph/client.js'

/** The text a user reads on the card, in order. */
function shown(fields: RequestFields): string[] {
  const { body } = confirmationCard({ id: 'd1', fields, expiresAt: 0 }) as unknown as {
    body: { text?: string; inlines?: { type: string; text: string }[] }[]
  }
  return body.flatMap((item) => item.inlines?.map((run) => run.text) ?? [item.text ?? ''])
}

describe('confirmation card', () => {
  it('shows every field exactly as it will be saved', () => {
    const fields: RequestFields = { title: 'New **chair**', category: 'Facilities', details: '[link](https://x.example)\nline two' }
    expect(shown(fields)).toEqual([
      'Confirm your request', 'Title', fields.title, 'Category', fields.category, 'Details', fields.details,
    ])
  })

  it('stops card date formatting from changing what is shown', () => {
    const details = '{{DATE(2027-01-01T00:00:00Z, SHORT)}}'
    const text = shown({ title: 't', category: 'IT', details }).at(-1) ?? ''
    expect(text).not.toContain('{{')
    expect(text.replaceAll('\u200B', '')).toBe(details)
  })
})
