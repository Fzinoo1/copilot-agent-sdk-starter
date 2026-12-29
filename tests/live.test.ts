import type { AddressInfo } from 'node:net'
import { Activity } from '@microsoft/agents-activity'
import { BaseAdapter, TurnContext } from '@microsoft/agents-hosting'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PolicyAgent } from '../src/agent.js'
import { RulesPlanner } from '../src/planner/rules.js'
import { startServer } from '../src/server.js'

// The live agent and the SDK's own sign-in route, with the Azure token service and Graph simulated.
// The SDK reads credentials when it is first imported, so these are set before any import runs.
vi.hoisted(() => {
  const connection = 'connections__serviceConnection__settings__'
  Object.assign(process.env, {
    [`${connection}clientId`]: '00000000-0000-0000-0000-000000000001',
    [`${connection}clientSecret`]: 'not-a-real-secret',
    [`${connection}tenantId`]: '00000000-0000-0000-0000-000000000002',
    connectionsMap__0__connection: 'serviceConnection',
    connectionsMap__0__serviceUrl: '*',
    AgentApplication__UserAuthorization__Handlers__graph__Settings__azureBotOAuthConnectionName: 'graph',
  })
})

const LIVE = { siteUrl: 'https://contoso.sharepoint.com/sites/Policies', siteId: 'site', listId: 'list' }
const RAISE = 'Raise an IT request: my laptop screen flickers'
const TOKEN = 'user-graph-token'

class FakeAdapter extends BaseAdapter {
  readonly sent: Activity[] = []
  override sendActivities(_context: TurnContext, activities: Activity[]) {
    this.sent.push(...activities)
    return Promise.resolve(activities.map((_, i) => ({ id: String(i) })))
  }
  override updateActivity() { return Promise.resolve(undefined) }
  override deleteActivity() { return Promise.resolve() }
  override continueConversation() { return Promise.resolve() }
  override uploadAttachment(): Promise<never> { return Promise.reject(new Error('not used')) }
  override getAttachmentInfo(): Promise<never> { return Promise.reject(new Error('not used')) }
  override getAttachment(): Promise<never> { return Promise.reject(new Error('not used')) }
}

let signedIn: boolean
let agent: PolicyAgent
let logged: string[]
const signOut = vi.fn(() => Promise.resolve())
const graph = vi.fn<typeof fetch>()

beforeEach(() => {
  graph.mockReset()
  graph.mockImplementation((url) =>
    Promise.resolve(
      (url as string).endsWith('/items')
        ? new Response('{"id":"42"}', { status: 201 })
        : new Response('{"value":[]}', { status: 200 }),
    ),
  )
  signOut.mockClear()
  signedIn = false
  logged = []
  agent = new PolicyAgent({ planner: new RulesPlanner(), live: LIVE, log: (event) => logged.push(JSON.stringify(event)) })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

async function send(message: { text?: string; value?: unknown }, conversation: Record<string, unknown> = {}) {
  vi.stubGlobal('fetch', graph)
  const adapter = new FakeAdapter()
  const activity = Activity.fromObject({
    type: 'message', id: 'a1', channelId: 'webchat', serviceUrl: 'https://example.invalid',
    from: { id: 'user-1' }, recipient: { id: 'bot' }, conversation: { id: 'c1', ...conversation }, ...message,
  })
  const context = new TurnContext(adapter, activity)
  context.turnState.set(adapter.UserTokenClientKey, {
    getTokenOrSignInResource: () =>
      Promise.resolve(
        signedIn
          ? { tokenResponse: { token: TOKEN } }
          : { signInResource: { signInLink: 'https://example.invalid/signin' } },
      ),
    signOut,
  })
  await agent.run(context)
  return adapter.sent
}

const isSignInCard = (sent: Activity[]) =>
  sent.some((a) => a.attachments?.[0]?.contentType === 'application/vnd.microsoft.card.oauth')

function confirmValue(sent: Activity[]): unknown {
  const card = sent.at(-1)?.attachments?.[0]?.content as { actions: { data: unknown }[] } | undefined
  return card?.actions[0]?.data
}

describe('live mode sign-in', () => {
  it('asks a signed-out user to sign in before searching', async () => {
    expect(isSignInCard(await send({ text: 'Find the parental leave policy' }))).toBe(true)
    expect(graph).not.toHaveBeenCalled()
  })

  it('searches with the signed-in user’s token and no mock label', async () => {
    signedIn = true
    const sent = await send({ text: 'Find the parental leave policy' })
    expect(new Headers(graph.mock.calls[0]?.[1]?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(sent.at(-1)?.text).toContain('could not find')
    expect(sent.at(-1)?.text).not.toContain('Mock')
  })

  it('creates only after the Confirm button is pressed', async () => {
    signedIn = true
    const value = confirmValue(await send({ text: RAISE }))
    expect(graph).not.toHaveBeenCalled()
    expect((await send({ value })).at(-1)?.text).toContain('42')
    expect(graph).toHaveBeenCalledTimes(1)
  })

  it('asks for sign-in again if it expired before Confirm, and creates nothing', async () => {
    signedIn = true
    const value = confirmValue(await send({ text: RAISE }))
    signedIn = false
    expect(isSignInCard(await send({ value }))).toBe(true)
    expect(graph).not.toHaveBeenCalled()
  })

  it('/logout signs the user out', async () => {
    signedIn = true
    expect((await send({ text: '/logout' })).at(-1)?.text).toContain('signed out')
    expect(signOut).toHaveBeenCalledTimes(1)
  })

  it('/logout discards the draft, so the next person to sign in cannot confirm it', async () => {
    signedIn = true
    const value = confirmValue(await send({ text: RAISE }))
    await send({ text: '/logout' })
    expect((await send({ value })).at(-1)?.text).toContain('no active draft')
    expect((await send({ text: 'confirm' })).at(-1)?.text).toContain('no active draft')
    expect(graph).not.toHaveBeenCalled()
  })

  it('answers the original message once sign-in is complete', async () => {
    expect(isSignInCard(await send({ text: 'Find the parental leave policy' }))).toBe(true)
    signedIn = true
    const sent = await send({ text: '123456' })
    expect(sent.at(-1)?.text).toContain('could not find')
    expect(graph.mock.calls[0]?.[1]?.body).toContain('parental leave')
  })

  it('logs only an event name when a turn crashes', async () => {
    agent = new PolicyAgent({
      planner: { plan: (message) => Promise.reject(new Error(message)) }, live: LIVE, log: (event) => logged.push(JSON.stringify(event)),
    })
    signedIn = true
    const sent = await send({ text: 'private words' })
    expect(logged).toEqual(['{"event":"turn_failed"}'])
    expect(sent.at(-1)?.text).toBe('Something went wrong. Please try again.')
  })

  it.each([{ isGroup: true }, { conversationType: 'channel' }, { conversationType: 'groupChat' }])(
    'declines in a group: %o', async (conversation) => {
      signedIn = true
      expect((await send({ text: 'Find the parental leave policy' }, conversation)).at(-1)?.text).toContain('one-to-one')
      expect(graph).not.toHaveBeenCalled()
    },
  )

  it('hides Graph error details and writes no message, token or secret to the log', async () => {
    const console_ = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockReturnValue())
    signedIn = true
    graph.mockResolvedValue(new Response('{"error":{"message":"tenant internals"}}', { status: 403 }))
    const sent = await send({ text: 'Find the parental leave policy' })
    const output = JSON.stringify([logged, console_.map((spy) => spy.mock.calls)])
    expect(logged).toHaveLength(1)
    for (const secret of ['parental', TOKEN, 'not-a-real-secret', 'user-1', 'tenant internals']) {
      expect(output).not.toContain(secret)
    }
    expect(sent.at(-1)?.text).toContain('did not allow')
    expect(sent.at(-1)?.text).not.toContain('tenant internals')
  })
})

describe('live endpoint', () => {
  it('rejects requests that carry no Azure Bot token', async () => {
    const server = await startServer(agent, 0)
    const { port } = server.address() as AddressInfo
    const response = await fetch(`http://127.0.0.1:${port}/api/messages`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"type":"message","text":"hi"}',
    })
    server.close()
    expect(response.status).toBe(401)
  })
})
