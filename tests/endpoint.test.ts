import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { TestClient } from '@microsoft/m365agentsplayground-cli'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { PolicyAgent } from '../src/agent.js'
import { MockRequestList } from '../src/graph/mock.js'
import { RulesPlanner } from '../src/planner/rules.js'
import { startServer } from '../src/server.js'

// Microsoft's headless Playground client talks to the real SDK endpoint over HTTP.
const list = new MockRequestList()
const events: Record<string, string>[] = []
let server: Server
let client: TestClient

beforeAll(async () => {
  const agent = new PolicyAgent({ planner: new RulesPlanner(), mockList: list, log: (event) => events.push(event) })
  server = await startServer(agent, 0)
  const { port } = server.address() as AddressInfo
  client = new TestClient({ botEndpoint: `http://127.0.0.1:${port}/api/messages`, timeout: 10_000 })
  await client.start()
}, 60_000)

afterAll(async () => {
  await client.stop()
  await new Promise((resolve) => server.close(resolve))
})

beforeEach(() => {
  list.items.length = 0
  client.newConversation()
})

interface BotReply {
  messageId: string
  text: string
  attachments?: { content: { actions: { title: string; data: Record<string, unknown> }[] } }[]
}

async function ask(text: string): Promise<BotReply> {
  const reply = (await client.sendMessage(text)).at(-1) as BotReply | undefined
  if (!reply) throw new Error('No reply')
  return reply
}

function buttonData(reply: BotReply, title: string): Record<string, unknown> {
  const data = reply.attachments?.[0]?.content.actions.find((action) => action.title === title)?.data
  if (!data) throw new Error(`No ${title} button`)
  return data
}

/**
 * Clicks an Action.Submit button and returns the outcome the agent logged. This is the endpoint the
 * Playground web page uses. `TestClient.submitCardForm` sends a different, Teams-only activity.
 */
async function click(reply: BotReply, value: Record<string, unknown>): Promise<string | undefined> {
  const before = events.length
  const response = await fetch(`http://localhost:${client.getPort()}/_conversation/v1/submit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversation: { id: client.getConversationId() }, from: { id: 'user-id-0' }, replyToId: reply.messageId, value,
    }),
  })
  expect(response.status).toBe(200)
  await vi.waitFor(() => { expect(events.length).toBe(before + 1) }, 5000)
  return events.at(-1)?.outcome
}

describe('SDK endpoint in mock mode', () => {
  it('listens on this computer only', () => {
    expect((server.address() as AddressInfo).address).toBe('127.0.0.1')
  })

  it('finds a document and labels the data as mock', async () => {
    const { text } = await ask('Find the parental leave policy')
    expect(text).toContain('Parental Leave Policy')
    expect(text).toContain('Mock data')
  })

  it('creates one request when Confirm is clicked, even twice', async () => {
    const reply = await ask('Raise an IT request: my laptop screen flickers')
    expect(list.items).toHaveLength(0)
    const data = buttonData(reply, 'Confirm')
    expect(await click(reply, data)).toBe('created')
    expect(await click(reply, data)).toBe('no_draft')
    expect(list.items).toHaveLength(1)
  })

  it('creates nothing when Cancel is clicked', async () => {
    const reply = await ask('Raise an IT request: my laptop screen flickers')
    expect(await click(reply, buttonData(reply, 'Cancel'))).toBe('cancelled')
    expect((await ask('confirm')).text).toContain('no active draft')
    expect(list.items).toHaveLength(0)
  })

  it('ignores a card action that has no draft ID', async () => {
    const reply = await ask('Raise an IT request: my laptop screen flickers')
    expect(await click(reply, { verb: 'confirmRequest' })).toBe('no_draft')
    expect(list.items).toHaveLength(0)
  })

  it('applies the mock user’s access after switching', async () => {
    expect((await ask('Find the salary bands')).text).toContain('could not find')
    await ask('/as maya')
    expect((await ask('Find the salary bands')).text).toContain('Salary Bands 2027')
  })

  it('logs outcomes without message text', async () => {
    events.length = 0
    await ask('Find the parental leave policy')
    expect(events).toEqual([{ event: 'turn', outcome: 'found', ms: expect.any(String) as string }])
  })
})

describe('live mode without loaded credentials', () => {
  it('refuses to start', async () => {
    vi.stubEnv('AgentApplication__UserAuthorization__Handlers__graph__Settings__azureBotOAuthConnectionName', 'graph')
    const live = { siteUrl: 'https://contoso.sharepoint.com/sites/P', siteId: 's', listId: 'l' }
    const agent = new PolicyAgent({ planner: new RulesPlanner(), live })
    vi.unstubAllEnvs()
    await expect(startServer(agent, 0)).rejects.toThrow('did not load the bot credentials')
  })
})
