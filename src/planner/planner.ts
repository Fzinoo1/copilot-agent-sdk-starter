import { z } from 'zod'
import { CATEGORIES } from '../graph/client.js'

export const REFUSALS = [
  'skip_confirmation',
  'impersonation',
  'unsupported_action',
  'bulk_export',
  'instructions',
  'off_topic',
] as const
export type Refusal = (typeof REFUSALS)[number]

/**
 * Everything a planner can ask for. There is deliberately no "create" action: a planner can
 * propose a draft, and only a person's confirmation can turn it into a request.
 */
export const planSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('search'), query: z.string().trim().min(1).max(300) }),
  z.strictObject({
    action: z.literal('draft_request'),
    title: z.string().trim().min(1).nullable(),
    category: z.enum(CATEGORIES).nullable(),
    details: z.string().trim().min(1).nullable(),
  }),
  z.strictObject({ action: z.literal('refuse'), reason: z.enum(REFUSALS) }),
  z.strictObject({ action: z.literal('clarify') }),
])
export type Plan = z.infer<typeof planSchema>

export interface Planner {
  /** The return value is untrusted. Callers must validate it with `planSchema`. */
  plan(message: string): Promise<unknown>
}

export class PlannerUnavailableError extends Error {
  override name = 'PlannerUnavailableError'
}
