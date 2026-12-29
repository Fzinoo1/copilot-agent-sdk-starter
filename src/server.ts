import type { Server } from 'node:http'
import { getAuthConfigWithDefaults } from '@microsoft/agents-hosting'
import { createAgentRequestHandler } from '@microsoft/agents-hosting-express'
import express from 'express'
import type { PolicyAgent } from './agent.js'

/**
 * Listens on this computer only. A dev tunnel connects from the same computer, so live testing
 * works too, and mock mode, which has no authentication, is never reachable from the network.
 */
export const HOST = '127.0.0.1'

export async function startServer(agent: PolicyAgent, port: number): Promise<Server> {
  // The SDK reads credentials once, when it is first imported. Without a client ID it accepts
  // unauthenticated requests, so live mode must not start in that state.
  if (agent.isLive && !getAuthConfigWithDefaults().clientId) {
    throw new Error('The Agents SDK did not load the bot credentials. Live mode will not start without them.')
  }

  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '256kb' }))
  app.post('/api/messages', createAgentRequestHandler(agent))

  return new Promise((resolve, reject) => {
    const server = app.listen(port, HOST, (error?: Error) => {
      if (error) reject(error)
      else resolve(server)
    })
  })
}
