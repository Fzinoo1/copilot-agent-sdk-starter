import { describe, expect, it, vi } from 'vitest'
import { DOCUMENTS, USERS } from '../src/data/documents.js'
import { GraphError } from '../src/graph/client.js'
import type { GraphClient, RequestFields } from '../src/graph/client.js'
import { MockGraphClient, MockRequestList } from '../src/graph/mock.js'
import { RealGraphClient } from '../src/graph/real.js'
import { toSearchTerms } from '../src/graph/terms.js'

const SITE = 'https://contoso.sharepoint.com/sites/Policies'
const FIELDS: RequestFields = { title: 'New chair', category: 'Facilities', details: 'My chair is broken' }

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers })
}

function searchBody(hits: { name: string; webUrl: string; summary?: string }[]) {
  return {
    value: [
      { hitsContainers: [{ hits: hits.map(({ summary, ...resource }) => ({ summary, resource })) }] },
    ],
  }
}

function realClient(respond: (url: string, init: RequestInit) => Response | Promise<Response>, token: string | undefined = 'token-123') {
  const fetchMock = vi.fn((url: string | URL | Request, init?: RequestInit) =>
    Promise.resolve(respond(url as string, init ?? {})),
  )
  const sleep = vi.fn(() => Promise.resolve())
  const client = new RealGraphClient({
    getToken: () => Promise.resolve(token),
    siteUrl: SITE,
    siteId: 'contoso.sharepoint.com,1,2',
    listId: 'list-1',
    fetch: fetchMock,
    sleep,
  })
  return { client, fetchMock, sleep }
}

function sentBody(fetchMock: ReturnType<typeof realClient>['fetchMock']): unknown {
  return JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)
}

// AC-9: both clients must satisfy the same contract.
const clients: [string, () => GraphClient][] = [
  ['mock', () => new MockGraphClient(USERS.owen, new MockRequestList())],
  [
    'real',
    () =>
      realClient((url, init) => {
        if (url.endsWith('/items')) return json({ id: '7' }, 201)
        const found = (init.body as string).includes('parental')
        return json(
          searchBody(
            found ? [{ name: 'Parental Leave Policy.docx', webUrl: `${SITE}/Docs/Parental.docx`, summary: 'Covers leave' }] : [],
          ),
        )
      }).client,
  ],
]

describe.each(clients)('GraphClient contract: %s', (_name, create) => {
  it('returns title, excerpt and link for a match', async () => {
    const hits = await create().searchDocuments('parental leave')
    expect(hits[0]?.title).toBe('Parental Leave Policy')
    expect(hits[0]?.excerpt).not.toBe('')
    expect(hits[0]?.url).toMatch(/^https:\/\//)
    expect(hits.length).toBeLessThanOrEqual(5)
  })

  it('returns an empty list when nothing matches', async () => {
    expect(await create().searchDocuments('submarines')).toEqual([])
  })

  it('returns an empty list for text with no words', async () => {
    expect(await create().searchDocuments('?!')).toEqual([])
  })

  it('returns an ID for a created request', async () => {
    expect((await create().createRequest(FIELDS)).id).toMatch(/\S/)
  })
})

describe('search terms', () => {
  it('removes everything that could act as query syntax', () => {
    expect(toSearchTerms('leave" OR path:"https://evil.example" NOT author:me*')).toEqual([
      'leave', 'or', 'path', 'https', 'evil', 'example', 'not', 'author', 'me',
    ])
  })
})

describe('mock client', () => {
  it('has the data the spec asks for', () => {
    expect(DOCUMENTS.length).toBeGreaterThanOrEqual(12)
    expect(Object.keys(USERS)).toHaveLength(3)
    expect(new Set(Object.values(USERS).map((user) => user.groups.join())).size).toBe(3)
  })

  it('never returns a document outside the user’s groups', async () => {
    for (const user of Object.values(USERS)) {
      const client = new MockGraphClient(user, new MockRequestList())
      for (const doc of DOCUMENTS) {
        const allowed = doc.groups.some((group) => (user.groups as string[]).includes(group))
        const titles = (await client.searchDocuments(doc.title)).map((hit) => hit.title)
        expect(titles.includes(doc.title), `${user.id} / ${doc.id}`).toBe(allowed)
      }
    }
  })
})

describe('real client: search', () => {
  it('sends one site-limited file search as the signed-in user', async () => {
    const { client, fetchMock } = realClient(() => json(searchBody([])))
    await client.searchDocuments('Parental LEAVE" OR path:"x')

    const [url, init] = fetchMock.mock.calls[0] ?? []
    expect(url).toBe('https://graph.microsoft.com/v1.0/search/query')
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer token-123')
    expect(sentBody(fetchMock)).toMatchObject({
      requests: [
        { entityTypes: ['driveItem'], query: { queryString: `parental leave or path x isDocument=true path:"${SITE}"` } },
      ],
    })
    // With "fields" set, Graph moves name and webUrl elsewhere and every result would be dropped.
    expect(JSON.stringify(sentBody(fetchMock))).not.toContain('"fields"')
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('discards results outside the policy site', async () => {
    const outside = [
      'https://contoso.sharepoint.com/sites/PoliciesOld/a.docx',
      'https://contoso.sharepoint.com/sites/Finance/a.docx',
      'https://contoso.sharepoint.com/sites/Policies/%2e%2e/Finance/a.docx',
      'https://contoso.sharepoint.com.evil.example/sites/Policies/a.docx',
      'http://contoso.sharepoint.com/sites/Policies/a.docx',
      'not a url',
    ]
    const hits = [...outside, `${SITE.toLowerCase()}/ok.docx`].map((webUrl) => ({ name: 'Doc.docx', webUrl }))
    const { client } = realClient(() => json(searchBody(hits)))
    expect((await client.searchDocuments('doc')).map((hit) => hit.url)).toEqual([`${SITE.toLowerCase()}/ok.docx`])
  })

  it('returns at most five results and removes highlight tags', async () => {
    const hits = Array.from({ length: 9 }, (_, i) => ({
      name: `Doc ${i}.docx`, webUrl: `${SITE}/${i}.docx`, summary: '<c0>Leave</c0> rules<ddd/>',
    }))
    const { client } = realClient(() => json(searchBody(hits)))
    const result = await client.searchDocuments('leave')
    expect(result).toHaveLength(5)
    expect(result[0]).toEqual({ title: 'Doc 0', excerpt: 'Leave rules …', url: `${SITE}/0.docx` })
  })

  it('waits as Graph directs after 429, then succeeds', async () => {
    let calls = 0
    const { client, sleep } = realClient(() =>
      ++calls === 1 ? json({}, 429, { 'retry-after': '3' }) : json(searchBody([])),
    )
    await client.searchDocuments('leave')
    expect(sleep).toHaveBeenCalledWith(3000)
    expect(calls).toBe(2)
  })

  it('stops retrying after the limit', async () => {
    const { client, fetchMock } = realClient(() => json({}, 429, { 'retry-after': '1' }))
    await expect(client.searchDocuments('leave')).rejects.toMatchObject({ kind: 'throttled' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('does not hold the user for a long wait', async () => {
    const { client, fetchMock } = realClient(() => json({}, 429, { 'retry-after': '600' }))
    await expect(client.searchDocuments('leave')).rejects.toMatchObject({ kind: 'throttled' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it.each([[401, 'signed_out'], [403, 'forbidden'], [500, 'unavailable'], [400, 'rejected']])(
    'maps %i to %s', async (status, kind) => {
      const { client } = realClient(() => json({ error: { message: 'secret detail' } }, status))
      await expect(client.searchDocuments('leave')).rejects.toMatchObject({ kind })
    },
  )

  it('reports a malformed response as unavailable, not as no results', async () => {
    const { client } = realClient(() => json({ unexpected: true }))
    await expect(client.searchDocuments('leave')).rejects.toMatchObject({ kind: 'unavailable' })
  })
})

describe('real client: create', () => {
  it('posts only the three fields to the configured list', async () => {
    const { client, fetchMock } = realClient(() => json({ id: '42' }, 201))
    const extra = { ...FIELDS, createdBy: 'someone else' }
    expect(await client.createRequest(extra)).toEqual({ id: '42' })
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'https://graph.microsoft.com/v1.0/sites/contoso.sharepoint.com%2C1%2C2/lists/list-1/items',
    )
    expect(sentBody(fetchMock)).toEqual({
      fields: { Title: 'New chair', Category: 'Facilities', Details: 'My chair is broken' },
    })
  })

  it.each([
    [401, 'signed_out'], [403, 'forbidden'], [429, 'throttled'], [400, 'rejected'],
    [408, 'unknown_outcome'], [500, 'unknown_outcome'], [503, 'unknown_outcome'],
  ])('maps %i to %s and never retries', async (status, kind) => {
    const { client, fetchMock } = realClient(() => json({}, status))
    await expect(client.createRequest(FIELDS)).rejects.toMatchObject({ kind })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('treats a dropped connection as an unknown outcome', async () => {
    const { client, fetchMock } = realClient(() => Promise.reject(new TypeError('socket closed')))
    await expect(client.createRequest(FIELDS)).rejects.toMatchObject({ kind: 'unknown_outcome' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('sets a time limit', async () => {
    const { client, fetchMock } = realClient(() => json({ id: '1' }, 201))
    await client.createRequest(FIELDS)
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('reports a token service failure as signed out, because nothing was sent', async () => {
    const { fetchMock } = realClient(() => json({}))
    const client = new RealGraphClient({
      getToken: () => Promise.reject(new Error('token service down')), siteUrl: SITE, siteId: 's', listId: 'l', fetch: fetchMock,
    })
    await expect(client.createRequest(FIELDS)).rejects.toMatchObject({ kind: 'signed_out' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('makes no call when signed out', async () => {
    const { fetchMock } = realClient(() => json({}))
    const client = new RealGraphClient({
      getToken: () => Promise.resolve(undefined), siteUrl: SITE, siteId: 's', listId: 'l', fetch: fetchMock,
    })
    await expect(client.createRequest(FIELDS)).rejects.toBeInstanceOf(GraphError)
    await expect(client.searchDocuments('leave')).rejects.toMatchObject({ kind: 'signed_out' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
