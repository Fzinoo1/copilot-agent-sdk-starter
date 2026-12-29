import { describe, expect, it, vi } from 'vitest'
import { ModelPlanner } from '../src/planner/model.js'
import { PlannerUnavailableError, planSchema } from '../src/planner/planner.js'
import { planByRules } from '../src/planner/rules.js'

describe('rules planner', () => {
  it.each([
    ['How do I approve a leave request?', 'search'],
    ['What is the policy on contract staff?', 'search'],
    ['hello', 'clarify'],
    ['raise a ticket', 'draft_request'],
  ])('%s → %s', (text, action) => {
    expect(planByRules(text).action).toBe(action)
  })

  it('does not read the word "it" as the IT department', () => {
    expect(planByRules('Raise a request: it squeaks')).toMatchObject({ category: null })
  })

  it('lets a named team win over words in the description', () => {
    expect(planByRules('Raise an HR request: my laptop training')).toMatchObject({ category: 'HR' })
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
