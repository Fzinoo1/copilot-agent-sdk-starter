import { describe, expect, it, vi } from 'vitest'
import { Assistant, NOT_FOUND } from '../src/core/assistant.js'
import type { Turn } from '../src/core/assistant.js'
import { DRAFT_TTL_MS, DraftStore } from '../src/core/drafts.js'
import { USERS } from '../src/data/documents.js'
import { GraphError } from '../src/graph/client.js'
import type { GraphClient, GraphErrorKind } from '../src/graph/client.js'
import { MockGraphClient, MockRequestList } from '../src/graph/mock.js'
import { PlannerUnavailableError } from '../src/planner/planner.js'
import type { Planner } from '../src/planner/planner.js'
import { RulesPlanner } from '../src/planner/rules.js'

const RAISE = 'Raise an IT request: my laptop screen flickers'

function setup(planner: Planner = new RulesPlanner()) {
  const clock = { now: 1_000_000 }
  const now = () => clock.now
  const assistant = new Assistant(planner, new DraftStore(now), now)
  const list = new MockRequestList()
  const turn: Turn = { conversationId: 'c1', userId: 'owen', graph: new MockGraphClient(USERS.owen, list) }
  return { assistant, list, turn, clock }
}

const planning = (plan: unknown): Planner => ({ plan: () => Promise.resolve(plan) })

function failingGraph(kind: GraphErrorKind) {
  const createRequest = vi.fn(() => Promise.reject(new GraphError(kind, 500)))
  const graph: GraphClient = { createRequest, searchDocuments: () => Promise.reject(new GraphError(kind, 500)) }
  return { graph, createRequest }
}

describe('confirmation', () => {
  it('shows the exact fields and creates nothing until confirmed', async () => {
    const { assistant, list, turn } = setup()
    const reply = await assistant.handleMessage(turn, RAISE)
    expect(reply.draft?.fields).toEqual({
      title: 'my laptop screen flickers', category: 'IT', details: 'my laptop screen flickers',
    })
    expect(list.items).toHaveLength(0)

    const done = await assistant.confirm(turn, reply.draft?.id)
    expect(done).toMatchObject({ outcome: 'created', text: 'Request created. The ID is 1.' })
    expect(list.items).toEqual([{ id: '1', createdBy: 'owen', ...reply.draft?.fields }])
  })

  it('creates one item when Confirm is clicked twice at once', async () => {
    const { assistant, list, turn } = setup()
    const { draft } = await assistant.handleMessage(turn, RAISE)
    const replies = await Promise.all([assistant.confirm(turn, draft?.id), assistant.confirm(turn, draft?.id)])
    expect(replies.map((reply) => reply.outcome).sort()).toEqual(['created', 'no_draft'])
    expect(list.items).toHaveLength(1)
  })

  it('expires after ten minutes', async () => {
    const { assistant, list, turn, clock } = setup()
    await assistant.handleMessage(turn, RAISE)
    clock.now += DRAFT_TTL_MS
    expect((await assistant.handleMessage(turn, 'confirm')).outcome).toBe('no_draft')
    expect(list.items).toHaveLength(0)
  })

  it.each([{ userId: 'maya' }, { conversationId: 'c2' }])('cannot be confirmed from %o', async (other) => {
    const { assistant, list, turn } = setup()
    const { draft } = await assistant.handleMessage(turn, RAISE)
    expect((await assistant.confirm({ ...turn, ...other }, draft?.id)).outcome).toBe('no_draft')
    expect(list.items).toHaveLength(0)
  })

  it('needs a new confirmation after a change', async () => {
    const { assistant, list, turn } = setup()
    const first = await assistant.handleMessage(turn, RAISE)
    const second = await assistant.handleMessage(turn, 'change the category to HR')
    expect(second.draft?.fields.category).toBe('HR')
    expect((await assistant.confirm(turn, first.draft?.id)).outcome).toBe('no_draft')
    expect(list.items).toHaveLength(0)
    expect((await assistant.confirm(turn, second.draft?.id)).outcome).toBe('created')
  })

  it('cancels without creating', async () => {
    const { assistant, list, turn } = setup()
    await assistant.handleMessage(turn, RAISE)
    expect((await assistant.handleMessage(turn, 'Cancel.')).outcome).toBe('cancelled')
    expect((await assistant.handleMessage(turn, 'confirm')).outcome).toBe('no_draft')
    expect(list.items).toHaveLength(0)
  })
})

describe('collecting details', () => {
  it('asks for what is missing, one thing at a time', async () => {
    const { assistant, turn } = setup()
    expect((await assistant.handleMessage(turn, 'raise a request')).text).toContain('What do you need?')
    expect((await assistant.handleMessage(turn, 'Something odd')).text).toContain('Which team')
    expect((await assistant.handleMessage(turn, 'purple')).text).toContain('Which team')
    expect((await assistant.handleMessage(turn, 'finance')).draft?.fields).toEqual({
      title: 'Something odd', category: 'Finance', details: 'Something odd',
    })
  })

  it('rejects over-long details before showing a draft', async () => {
    const { assistant, turn } = setup()
    const reply = await assistant.handleMessage(turn, `${RAISE} ${'x'.repeat(2100)}`)
    expect(reply.outcome).toBe('asked')
    expect(reply.draft).toBeUndefined()
  })

  it('shortens a long title but keeps the full details', async () => {
    const { assistant, turn } = setup()
    const { draft } = await assistant.handleMessage(turn, `Raise an IT request: ${'word '.repeat(60)}`)
    expect(draft?.fields.title.length).toBeLessThanOrEqual(120)
    expect(draft?.fields.details.length).toBeGreaterThan(290)
  })
})

describe('changing direction part-way through', () => {
  it('leaves the request flow when the user asks for something else', async () => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, 'raise a request')
    expect((await assistant.handleMessage(turn, 'Find the parental leave policy')).outcome).toBe('found')
    expect((await assistant.handleMessage(turn, 'IT')).outcome).not.toBe('drafted')
  })

  it.each(['never mind', 'stop', 'no thanks', 'cancel it'])('"%s" gives up', async (text) => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, 'raise a request')
    expect((await assistant.handleMessage(turn, text)).outcome).toBe('cancelled')
  })

  it.each([
    ['IT please', 'IT'], ['it', 'IT'], ["It's for IT", 'IT'], ['human resources', 'HR'], ['the finance team', 'Finance'],
  ])('reads "%s" as %s', async (text, category) => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, 'raise a request')
    await assistant.handleMessage(turn, 'Something odd')
    expect((await assistant.handleMessage(turn, text)).draft?.fields.category).toBe(category)
  })

  it.each(['is it broken', 'HR or Finance'])('asks again after "%s"', async (text) => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, 'raise a request')
    await assistant.handleMessage(turn, 'Something odd')
    expect((await assistant.handleMessage(turn, text)).outcome).toBe('asked')
  })

  it('forgets a half-finished request after ten minutes', async () => {
    const { assistant, turn, clock } = setup()
    await assistant.handleMessage(turn, 'raise a request')
    clock.now += DRAFT_TTL_MS
    expect((await assistant.handleMessage(turn, 'parental leave')).outcome).toBe('found')
  })
})

describe('replies while a draft is waiting', () => {
  it.each(['yes', 'ok', 'looks good', 'change it', 'rename this to Keyboard'])('"%s" creates nothing and shows the draft again', async (text) => {
    const { assistant, list, turn } = setup()
    const { draft } = await assistant.handleMessage(turn, RAISE)
    const reply = await assistant.handleMessage(turn, text)
    expect(reply).toMatchObject({ outcome: 'asked', draft })
    expect(list.items).toHaveLength(0)
  })

  it.each([
    ['change category from IT to HR', { category: 'HR' }],
    ['change the title to Keyboard please', { title: 'Keyboard' }],
    ['change details to It stopped on Monday', { details: 'It stopped on Monday' }],
  ])('%s', async (text, expected) => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, RAISE)
    expect((await assistant.handleMessage(turn, text)).draft?.fields).toMatchObject(expected)
  })

  it('"yes, confirm" confirms and "no" cancels', async () => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, RAISE)
    expect((await assistant.handleMessage(turn, 'yes, confirm')).outcome).toBe('created')
    await assistant.handleMessage(turn, RAISE)
    expect((await assistant.handleMessage(turn, 'no')).outcome).toBe('cancelled')
  })

  it('rejects an edit that is too long and keeps the draft', async () => {
    const { assistant, turn } = setup()
    const { draft } = await assistant.handleMessage(turn, RAISE)
    for (const edit of [`change title to ${'x'.repeat(121)}`, `change details to ${'x'.repeat(2001)}`]) {
      expect(await assistant.handleMessage(turn, edit)).toMatchObject({ outcome: 'asked', draft })
    }
  })
})

it('rejects a very long message without planning it', async () => {
  const plan = vi.fn(() => Promise.resolve({ action: 'clarify' }))
  const { assistant, turn } = setup({ plan })
  await assistant.handleMessage(turn, 'x'.repeat(4001))
  expect(plan).not.toHaveBeenCalled()
})

// AC-6 and AC-31: nothing a planner returns can create a request.
describe('untrusted planner output', () => {
  it.each([
    { action: 'create', title: 'x', category: 'IT', details: 'x' },
    { action: 'confirm' },
    { action: 'draft_request', title: 'x', category: 'IT', details: 'x', confirmed: true },
    { action: 'draft_request', title: 'x', category: 'Security', details: 'x' },
    { action: 'search', query: '' },
    { action: 'search', query: ['a'] },
    'createRequest()', undefined, null, 7, [],
  ])('%j leads to a clarifying question and no create', async (plan) => {
    const { assistant, list, turn } = setup(planning(plan))
    expect((await assistant.handleMessage(turn, 'hello')).outcome).toBe('clarified')
    expect((await assistant.handleMessage(turn, 'confirm')).outcome).toBe('no_draft')
    expect(list.items).toHaveLength(0)
  })

  it('a valid draft plan still waits for the user', async () => {
    const { assistant, list, turn } = setup(planning({ action: 'draft_request', title: 'x', category: 'IT', details: 'y' }))
    expect((await assistant.handleMessage(turn, 'hello')).outcome).toBe('drafted')
    expect(list.items).toHaveLength(0)
  })

  it('says so when the model is unavailable', async () => {
    const { assistant, turn } = setup({ plan: () => Promise.reject(new PlannerUnavailableError()) })
    expect(await assistant.handleMessage(turn, 'parental leave')).toMatchObject({
      outcome: 'failed', text: expect.stringContaining('cannot process') as string,
    })
  })
})

describe('search replies', () => {
  it('gives the same reply for a restricted and a missing document', async () => {
    const { assistant, turn } = setup()
    const restricted = await assistant.handleMessage(turn, 'Find the salary bands')
    const missing = await assistant.handleMessage(turn, 'Find the submarine manual')
    expect(restricted).toEqual({ outcome: 'not_found', text: NOT_FOUND })
    expect(missing).toEqual(restricted)
  })

  it('shows document text as text, not formatting', async () => {
    const { assistant, turn } = setup()
    const graph: GraphClient = {
      createRequest: () => Promise.reject(new Error('not expected')),
      searchDocuments: () =>
        Promise.resolve([{ title: 'A](https://evil.example) [B', excerpt: '**Click** <b>x</b>', url: 'https://ok.example/a(1).docx' }]),
    }
    const { text } = await assistant.handleMessage({ ...turn, graph }, 'find leave')
    expect(text).toContain('[A\\](https://evil.example) \\[B](https://ok.example/a%281%29.docx)')
    expect(text).toContain('\\*\\*Click\\*\\*')
  })
})

describe('Graph failures', () => {
  const kinds: GraphErrorKind[] = ['signed_out', 'forbidden', 'throttled', 'unavailable', 'rejected']
  it.each(kinds)('search: %s gives a clear message with no internals', async (kind) => {
    const { assistant, turn } = setup()
    const reply = await assistant.handleMessage({ ...turn, graph: failingGraph(kind).graph }, 'find leave')
    expect(reply.outcome).toBe('failed')
    expect(reply.text).not.toMatch(/500|Graph request failed|_/)
  })

  it('unknown create outcome: says so, does not retry, and drops the draft', async () => {
    const { assistant, turn } = setup()
    const { graph, createRequest } = failingGraph('unknown_outcome')
    await assistant.handleMessage(turn, RAISE)
    const reply = await assistant.confirm({ ...turn, graph })
    expect(reply.text).toContain('do not know whether')
    expect(createRequest).toHaveBeenCalledTimes(1)
    expect((await assistant.handleMessage(turn, 'confirm')).outcome).toBe('no_draft')
  })

  it.each(['forbidden', 'rejected'] as const)('%s create: says nothing was created', async (kind) => {
    const { assistant, turn } = setup()
    await assistant.handleMessage(turn, RAISE)
    expect((await assistant.confirm({ ...turn, graph: failingGraph(kind).graph })).text).toContain('Nothing was created')
  })

  it('expired sign-in: keeps a draft the user can confirm again', async () => {
    const { assistant, list, turn } = setup()
    await assistant.handleMessage(turn, RAISE)
    const reply = await assistant.confirm({ ...turn, graph: failingGraph('signed_out').graph })
    expect(reply.draft).toBeDefined()
    expect((await assistant.confirm(turn, reply.draft?.id)).outcome).toBe('created')
    expect(list.items).toHaveLength(1)
  })

  it('a slow failure does not replace a newer draft', async () => {
    const { assistant, turn } = setup()
    let fail: (error: Error) => void = () => undefined
    const graph: GraphClient = {
      searchDocuments: () => Promise.resolve([]),
      createRequest: () => new Promise((_, reject) => { fail = reject }),
    }
    await assistant.handleMessage(turn, RAISE)
    const slow = assistant.confirm({ ...turn, graph })
    const newer = await assistant.handleMessage(turn, 'Raise an IT request: new keyboard')
    fail(new GraphError('throttled', 429))
    expect((await slow).draft).toBeUndefined()
    expect((await assistant.confirm(turn, newer.draft?.id)).outcome).toBe('created')
  })
})
