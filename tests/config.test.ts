import { describe, expect, it } from 'vitest'
import { loadConfig } from '../src/config.js'

const live = {
  GRAPH_MODE: 'live',
  connections__serviceConnection__settings__clientId: 'id',
  connections__serviceConnection__settings__clientSecret: 'super-secret-value',
  connections__serviceConnection__settings__tenantId: 'tenant',
  connectionsMap__0__connection: 'serviceConnection',
  connectionsMap__0__serviceUrl: '*',
  AgentApplication__UserAuthorization__Handlers__graph__Settings__azureBotOAuthConnectionName: 'graph',
  POLICY_SITE_URL: 'https://contoso.sharepoint.com/sites/Policies/',
  REQUESTS_SITE_ID: 'site',
  REQUESTS_LIST_ID: 'list',
}

describe('loadConfig', () => {
  it('needs nothing in mock mode', () => {
    expect(loadConfig({})).toEqual({ port: 3978 })
  })

  it('reads live settings', () => {
    expect(loadConfig(live).live).toEqual({
      siteUrl: 'https://contoso.sharepoint.com/sites/Policies', siteId: 'site', listId: 'list',
    })
  })

  it.each(Object.keys(live).filter((name) => name !== 'GRAPH_MODE'))('stops live mode when %s is blank', (name) => {
    const attempt = () => loadConfig({ ...live, [name]: ' ' })
    expect(attempt).toThrow(name)
    expect(attempt).not.toThrow('super-secret-value')
  })

  it.each(['LIVE', 'real'])('rejects GRAPH_MODE=%s instead of falling back to mock', (GRAPH_MODE) => {
    expect(() => loadConfig({ ...live, GRAPH_MODE })).toThrow('GRAPH_MODE must be one of')
  })

  it.each(['http://contoso.sharepoint.com/sites/P', 'https://a.example/x"y', 'https://a.example/x%22y', 'nope'])(
    'rejects site URL %s', (POLICY_SITE_URL) => {
      expect(() => loadConfig({ ...live, POLICY_SITE_URL })).toThrow('POLICY_SITE_URL')
    },
  )

  it('needs a deployment for the model planner', () => {
    expect(() => loadConfig({ PLANNER: 'model' })).toThrow('AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_DEPLOYMENT')
  })
})
