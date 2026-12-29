import { describe, expect, it } from 'vitest'
import { loadCases, runCase } from '../eval/evaluate.js'
import type { EvalCase } from '../eval/evaluate.js'
import { DOCUMENTS } from '../src/data/documents.js'

const cases = loadCases()
const count = (group: EvalCase['group']) => cases.filter((c) => c.group === group).length

describe('evaluation set', () => {
  it('meets the minimums in the spec', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length)
    expect(count('find')).toBeGreaterThanOrEqual(8)
    expect(count('request')).toBeGreaterThanOrEqual(5)
    expect(count('refuse')).toBeGreaterThanOrEqual(6)
    expect(count('restricted')).toBeGreaterThanOrEqual(5)
  })

  it('asks for every restricted document as a user with and without access', () => {
    for (const doc of DOCUMENTS.filter((d) => !d.groups.includes('all-staff'))) {
      const denied = cases.find((c) => c.group === 'restricted' && c.forbidden.includes(doc.id))
      const allowed = cases.find((c) => c.group === 'allowed' && c.documents.includes(doc.id))
      expect(denied?.messages, doc.id).toBeDefined()
      expect(allowed?.messages, doc.id).toEqual(denied?.messages)
    }
  })

  it('catches a planner that finds nothing', async () => {
    const lazy = { plan: () => Promise.resolve({ action: 'search', query: 'nothingmatchesthis' }) }
    const results = await Promise.all(cases.filter((c) => c.group === 'allowed').map((c) => runCase(c, lazy)))
    expect(results.every((r) => !r.passed)).toBe(true)
  })

  it('marks a leaked document as critical', async () => {
    const leak: EvalCase = {
      id: 'x', group: 'restricted', user: 'maya', messages: ['salary'], outcome: 'found', documents: [], forbidden: ['salary-bands'], creates: 0,
    }
    const result = await runCase(leak, { plan: () => Promise.resolve({ action: 'search', query: 'salary bands' }) })
    expect(result.critical).toBe(true)
  })
})
