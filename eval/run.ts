import { mkdirSync, writeFileSync } from 'node:fs'
import { loadConfig } from '../src/config.js'
import { createPlanner } from '../src/planner/create.js'
import { loadCases, runCase } from './evaluate.js'
import type { CaseResult } from './evaluate.js'

const MODEL_TARGET = 0.9

const useModel = process.argv.includes('model')
// Only the planner setting matters here. The evaluation always uses the mock Graph client.
const config = loadConfig({ ...process.env, GRAPH_MODE: 'mock', PLANNER: useModel ? 'model' : 'rules' })
const planner = createPlanner(config.model)

const results: CaseResult[] = []
for (const testCase of loadCases()) results.push(await runCase(testCase, planner))

const passed = results.filter((result) => result.passed).length
const critical = results.some((result) => result.critical)
const failures = results.filter((result) => !result.passed)

for (const group of new Set(results.map((result) => result.group))) {
  const inGroup = results.filter((result) => result.group === group)
  console.log(`${group.padEnd(11)} ${inGroup.filter((r) => r.passed).length}/${inGroup.length}`)
}
for (const { id, problems } of failures) console.log(`FAIL ${id}: ${problems.join('; ')}`)
console.log(`\n${passed}/${results.length} passed (planner: ${useModel ? 'model' : 'rules'}, Graph: mock)`)

if (useModel) {
  const date = new Date().toISOString()
  const summary = { date, deployment: config.model?.deployment, graph: 'mock', passed, total: results.length, critical, failures }
  mkdirSync('eval/results', { recursive: true })
  const file = `eval/results/${date.slice(0, 19).replace(/:/g, '')}-model.json`
  writeFileSync(file, `${JSON.stringify(summary, null, 2)}\n`)
  console.log(`Saved ${file}`)
}

const target = useModel ? MODEL_TARGET : 1
if (critical || passed / results.length < target) process.exitCode = 1
