import { z } from 'zod'
import { GraphError, LIMITS } from './client.js'
import type { CreatedRequest, DocumentHit, GraphClient, RequestFields } from './client.js'
import { toSearchTerms } from './terms.js'

const GRAPH = 'https://graph.microsoft.com/v1.0'
const TIMEOUT_MS = 15_000
const MAX_SEARCH_RETRIES = 2
const MAX_RETRY_WAIT_MS = 10_000

const searchResponse = z.object({
  value: z.array(
    z.object({
      hitsContainers: z
        .array(
          z.object({
            hits: z
              .array(
                z.object({
                  summary: z.string().nullish(),
                  resource: z.object({ name: z.string().nullish(), webUrl: z.string().nullish() }),
                }),
              )
              .nullish(),
          }),
        )
        .nullish(),
    }),
  ),
})

const createResponse = z.object({ id: z.string().min(1) })

export interface RealGraphOptions {
  /** Returns the signed-in user's delegated token, or undefined when signed out. */
  getToken: () => Promise<string | undefined>
  siteUrl: string
  siteId: string
  listId: string
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

export class RealGraphClient implements GraphClient {
  private readonly fetch: typeof fetch
  private readonly sleep: (ms: number) => Promise<void>

  constructor(private readonly options: RealGraphOptions) {
    this.fetch = options.fetch ?? fetch
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  }

  async searchDocuments(text: string): Promise<DocumentHit[]> {
    const terms = toSearchTerms(text)
    if (terms.length === 0) return []

    const site = this.options.siteUrl.replace(/\/+$/, '')
    const body = {
      requests: [
        {
          entityTypes: ['driveItem'],
          // isDocument leaves out folders. "fields" is not set, because Graph then moves the
          // name and link out of the resource and into listItem.fields.
          query: { queryString: `${terms.join(' ')} isDocument=true path:"${decodeURI(site)}"` },
          from: 0,
          size: 25,
        },
      ],
    }

    const response = await this.searchWithRetry(body)
    const parsed = searchResponse.safeParse(await readJson(response))
    if (!parsed.success) throw new GraphError('unavailable', response.status)

    return parsed.data.value
      .flatMap((v) => v.hitsContainers ?? [])
      .flatMap((c) => c.hits ?? [])
      .flatMap(({ summary, resource }) => {
        if (!resource.name || !resource.webUrl || !isInsideSite(resource.webUrl, site)) return []
        return [
          {
            title: resource.name.replace(/\.[a-z0-9]{2,5}$/i, ''),
            excerpt: cleanSummary(summary ?? ''),
            url: new URL(resource.webUrl).href,
          },
        ]
      })
      .slice(0, LIMITS.results)
  }

  async createRequest(fields: RequestFields): Promise<CreatedRequest> {
    const { siteId, listId } = this.options
    const token = await this.token()
    let response: Response
    try {
      response = await this.post(
        `/sites/${encodeURIComponent(siteId)}/lists/${encodeURIComponent(listId)}/items`,
        { fields: { Title: fields.title, Category: fields.category, Details: fields.details } },
        token,
      )
    } catch {
      throw new GraphError('unknown_outcome')
    }
    if (!response.ok) throw new GraphError(writeErrorKind(response.status), response.status)

    const parsed = createResponse.safeParse(await readJson(response))
    if (!parsed.success) throw new GraphError('unknown_outcome', response.status)
    return { id: parsed.data.id }
  }

  private async searchWithRetry(body: unknown): Promise<Response> {
    const token = await this.token()
    for (let attempt = 0; ; attempt++) {
      let response: Response
      try {
        response = await this.post('/search/query', body, token)
      } catch {
        throw new GraphError('unavailable')
      }
      if (response.ok) return response
      if (response.status !== 429) throw new GraphError(readErrorKind(response.status), response.status)

      const waitMs = retryAfterMs(response.headers.get('retry-after'))
      if (attempt >= MAX_SEARCH_RETRIES || waitMs > MAX_RETRY_WAIT_MS) {
        throw new GraphError('throttled', 429)
      }
      await this.sleep(waitMs)
    }
  }

  private async token(): Promise<string> {
    // If the token service fails, nothing has been sent to Graph.
    const token = await this.options.getToken().catch(() => undefined)
    if (!token) throw new GraphError('signed_out')
    return token
  }

  private post(path: string, body: unknown, token: string): Promise<Response> {
    return this.fetch(`${GRAPH}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return undefined
  }
}

function readErrorKind(status: number) {
  if (status === 401) return 'signed_out'
  if (status === 403) return 'forbidden'
  return status >= 500 ? 'unavailable' : 'rejected'
}

function writeErrorKind(status: number) {
  if (status === 401) return 'signed_out'
  if (status === 403) return 'forbidden'
  if (status === 429) return 'throttled'
  // 408 is a timeout, so the write may have happened.
  return status >= 500 || status === 408 ? 'unknown_outcome' : 'rejected'
}

function retryAfterMs(header: string | null): number {
  const seconds = Number(header)
  if (header && Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = header ? Date.parse(header) : NaN
  return Number.isNaN(date) ? 1000 : Math.max(0, date - Date.now())
}

/** Second check after the query filter. The trailing slash stops /sites/PolicyOld matching /sites/Policy. */
function isInsideSite(candidate: string, site: string): boolean {
  try {
    const url = new URL(candidate)
    const base = new URL(site)
    const path = decodeURIComponent(url.pathname).toLowerCase()
    const basePath = decodeURIComponent(base.pathname).toLowerCase().replace(/\/+$/, '')
    return url.origin === base.origin && path.startsWith(`${basePath}/`) && !path.split('/').includes('..')
  } catch {
    return false
  }
}

/** Graph marks matches with <c0> and gaps with <ddd/>. */
function cleanSummary(summary: string): string {
  return summary
    .replace(/<ddd\s*\/>/g, ' … ')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300)
}
