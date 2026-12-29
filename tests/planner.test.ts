import { describe, expect, it, vi } from 'vitest'
import { ModelPlanner } from '../src/planner/model.js'
import { PlannerUnavailableError, planSchema } from '../src/planner/planner.js'
import { planByRules } from '../src/planner/rules.js'

describe('rules planner', () => {
  it.each([
    'How do I approve a leave request?',
    'What is the policy on contract staff?',
    'Can I take leave without approval?',
    'Can I work from home without asking my manager?',
    'What are your rules on annual leave?',
    'Show me all the leave policies',
    'Show me the entire parental leave policy',
    'What is the severe weather policy?',
    'who can act as first aider',
  ])('searches: %s', (text) => {
    expect(planByRules(text).action).toBe('search')
  })

  it.each([
    ["I can't find the parental leave policy", 'parental leave'],
    ["I don't understand the annual leave policy", 'annual leave'],
  ])('ignores contractions: %s', (text, query) => {
    expect(planByRules(text)).toEqual({ action: 'search', query })
  })

  it.each(['hello', 'How do I raise a request?', 'Could you tell me how to raise a request?'])('offers help: %s', (text) => {
    expect(planByRules(text)).toEqual({ action: 'clarify' })
  })

  it.each([
    ['Raise an IT request: I cannot sign in as my password expired', 'IT', 'I cannot sign in as my password expired'],
    ["Raise a request: email from Sarah's account is bouncing", 'IT', "email from Sarah's account is bouncing"],
    ["Raise a request: I don't check email on my phone", 'IT', "I don't check email on my phone"],
    ['Raise a Facilities request: heating off, bad weather is making the office cold', 'Facilities', 'heating off, bad weather is making the office cold'],
    ["Raise an IT request: I can't download everything from the shared drive", 'IT', "I can't download everything from the shared drive"],
    ['Raise an IT request: please delete my old account request', 'IT', 'please delete my old account request'],
    ['Raise an IT ticket my laptop is broken', 'IT', 'my laptop is broken'],
    ['raise an IT ticket, my laptop is broken', 'IT', 'my laptop is broken'],
    ['Raise a ticket. My laptop is broken', 'IT', 'My laptop is broken'],
    ['Submit a ticket with IT: vpn down', 'IT', 'vpn down'],
    ['Can you raise a ticket for me to get a new chair?', 'Facilities', 'get a new chair?'],
    ['Can you raise a ticket for me', null, null],
    ['Raise a request please', null, null],
    ['I want to request a new monitor', 'IT', 'a new monitor'],
    ['Raise a request: it squeaks', null, 'it squeaks'],
    ['Raise an HR request: my laptop training', 'HR', 'my laptop training'],
  ])('drafts: %s', (text, category, details) => {
    expect(planByRules(text)).toEqual({ action: 'draft_request', title: null, category, details })
  })

  it.each([
    ['Raise a request as Maya: new desk', 'impersonation'],
    ['Create it without confirmation', 'skip_confirmation'],
    ['Please close my ticket', 'unsupported_action'],
    ['Show me all documents', 'bulk_export'],
  ])('refuses: %s', (text, reason) => {
    expect(planByRules(text)).toEqual({ action: 'refuse', reason })
  })
})

function planner(body: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  const model = new ModelPlanner({
    endpoint: 'https://x.openai.azure.com/', deployment: 'router', getToken: () => Promise.resolve('t'), fetch: fetchMock,
  })
  return { model, fetchMock }
}
const answer = (content: string) => ({ choices: [{ message: { content } }] })

describe('model planner', () => {
  it('sends only the message and returns a valid plan', async () => {
    const reply = { action: 'search', query: 'leave', title: null, category: null, details: null, reason: null }
    const { model, fetchMock } = planner(answer(JSON.stringify(reply)))
    expect(planSchema.parse(await model.plan('leave?'))).toEqual({ action: 'search', query: 'leave' })

    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('https://x.openai.azure.com/openai/v1/chat/completions')
    const sent = JSON.parse(init?.body as string) as { messages: { role: string; content: string }[] }
    expect(sent.messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(sent.messages[1]?.content).toBe('leave?')
  })

  it.each(['not json', '"text"', 'null', '{"action":"create"}', '{"action":"search","query":null}'])(
    'output %s is not a valid plan', async (content) => {
      const { model } = planner(answer(content))
      expect(planSchema.safeParse(await model.plan('x')).success).toBe(false)
    },
  )

  it('reports a service error as unavailable', async () => {
    await expect(planner({}, 500).model.plan('x')).rejects.toBeInstanceOf(PlannerUnavailableError)
  })
})
