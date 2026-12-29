import { PolicyAgent } from './agent.js'
import { loadConfig } from './config.js'
import type { Config } from './config.js'
import { createPlanner } from './planner/create.js'
import { HOST, startServer } from './server.js'

let config: Config
try {
  config = loadConfig(process.env)
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Invalid settings.')
  process.exit(1)
}

const agent = new PolicyAgent({
  planner: createPlanner(config.model),
  ...(config.live && { live: config.live }),
  log: (event) => {
    console.log(JSON.stringify(event))
  },
})

await startServer(agent, config.port)
console.log(
  `Listening on http://${HOST}:${config.port}/api/messages ` +
    `(Graph: ${config.live ? 'live' : 'mock'}, planner: ${config.model ? 'model' : 'rules'})`,
)
