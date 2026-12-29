import { DOCUMENTS } from '../data/documents.js'
import type { MockUser, PolicyDocument } from '../data/documents.js'
import { LIMITS } from './client.js'
import type { CreatedRequest, DocumentHit, GraphClient, RequestFields } from './client.js'
import { toSearchTerms } from './terms.js'

export const MOCK_SITE = 'https://haldenmere.example/sites/Policies'

export interface StoredRequest extends RequestFields {
  id: string
  createdBy: string
}

/** Stands in for the SharePoint list. Shared by every mock client in the process. */
export class MockRequestList {
  readonly items: StoredRequest[] = []

  add(fields: RequestFields, createdBy: string): StoredRequest {
    const item = { id: String(this.items.length + 1), createdBy, ...fields }
    this.items.push(item)
    return item
  }
}

export class MockGraphClient implements GraphClient {
  constructor(
    private readonly user: MockUser,
    private readonly list: MockRequestList,
    private readonly documents: readonly PolicyDocument[] = DOCUMENTS,
  ) {}

  // Like SharePoint, this drops documents the user cannot open before anything is returned.
  searchDocuments(text: string): Promise<DocumentHit[]> {
    const terms = toSearchTerms(text).map(stem)
    if (terms.length === 0) return Promise.resolve([])

    const hits = this.documents
      .filter((doc) => doc.groups.some((group) => this.user.groups.includes(group)))
      .flatMap((doc) => {
        const title = words(doc.title)
        const all = new Set([...title, ...words(doc.paragraphs.join(' '))])
        if (!terms.every((term) => all.has(term))) return []
        return [{ doc, score: terms.filter((term) => title.includes(term)).length }]
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, LIMITS.results)
      .map(({ doc }) => ({
        title: doc.title,
        excerpt: bestParagraph(doc, terms),
        url: `${MOCK_SITE}/Shared%20Documents/${encodeURIComponent(doc.title)}.docx`,
      }))
    return Promise.resolve(hits)
  }

  createRequest(fields: RequestFields): Promise<CreatedRequest> {
    return Promise.resolve({ id: this.list.add(fields, this.user.id).id })
  }
}

function words(text: string): string[] {
  return toWords(text).map(stem)
}

function toWords(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
}

/** Rough stand-in for SharePoint's matching of word forms. */
function stem(word: string): string {
  if (word.length <= 3) return word
  return word.replace(/ies$/, 'y').replace(/(?<!s)s$/, '')
}

function bestParagraph(doc: PolicyDocument, terms: string[]): string {
  const count = (p: string) => words(p).filter((w) => terms.includes(w)).length
  return doc.paragraphs.reduce((best, p) => (count(p) > count(best) ? p : best), doc.paragraphs[0] ?? '')
}
