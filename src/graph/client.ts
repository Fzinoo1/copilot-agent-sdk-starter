export const CATEGORIES = ['IT', 'HR', 'Facilities', 'Finance'] as const
export type Category = (typeof CATEGORIES)[number]

export const LIMITS = { title: 120, details: 2000, message: 4000, results: 5 } as const

export interface DocumentHit {
  title: string
  excerpt: string
  url: string
}

export interface RequestFields {
  title: string
  category: Category
  details: string
}

export interface CreatedRequest {
  id: string
}

/** Acts as one user. Mock and real implementations are interchangeable. */
export interface GraphClient {
  searchDocuments(terms: string): Promise<DocumentHit[]>
  createRequest(fields: RequestFields): Promise<CreatedRequest>
}

export type GraphErrorKind =
  | 'signed_out'
  | 'forbidden'
  | 'throttled'
  | 'unavailable'
  | 'rejected'
  /** A write may or may not have happened. Never retry it automatically. */
  | 'unknown_outcome'

export class GraphError extends Error {
  constructor(
    readonly kind: GraphErrorKind,
    readonly status?: number,
  ) {
    super(`Graph request failed: ${kind}`)
    this.name = 'GraphError'
  }
}
