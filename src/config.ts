export const AUTH_HANDLER = 'graph'

export interface LiveConfig {
  siteUrl: string
  siteId: string
  listId: string
}

export interface ModelConfig {
  endpoint: string
  deployment: string
}

export interface Config {
  port: number
  /** Undefined means mock mode. */
  live?: LiveConfig
  /** Undefined means the rules planner. */
  model?: ModelConfig
}

type Env = Record<string, string | undefined>

const SDK_SETTINGS = [
  'connections__serviceConnection__settings__clientId',
  'connections__serviceConnection__settings__clientSecret',
  'connections__serviceConnection__settings__tenantId',
  'connectionsMap__0__connection',
  'connectionsMap__0__serviceUrl',
  `AgentApplication__UserAuthorization__Handlers__${AUTH_HANDLER}__Settings__azureBotOAuthConnectionName`,
]

/** Error messages name settings and never include their values. */
export function loadConfig(env: Env): Config {
  const graphMode = oneOf(env, 'GRAPH_MODE', ['mock', 'live'])
  const planner = oneOf(env, 'PLANNER', ['rules', 'model'])
  const port = Number(env.PORT ?? 3978)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be a port number.')

  const live = graphMode === 'live'
  const model = planner === 'model'
  const required = [
    ...(live ? [...SDK_SETTINGS, 'POLICY_SITE_URL', 'REQUESTS_SITE_ID', 'REQUESTS_LIST_ID'] : []),
    ...(model ? ['AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT'] : []),
  ]
  const missing = required.filter((name) => !env[name]?.trim())
  if (missing.length > 0) throw new Error(`Missing settings: ${missing.join(', ')}`)

  const value = (name: string) => env[name]?.trim() ?? ''
  const config: Config = { port }
  if (live) {
    config.live = {
      siteUrl: httpsUrl('POLICY_SITE_URL', value('POLICY_SITE_URL')),
      siteId: value('REQUESTS_SITE_ID'),
      listId: value('REQUESTS_LIST_ID'),
    }
  }
  if (model) {
    config.model = {
      endpoint: httpsUrl('AZURE_OPENAI_ENDPOINT', value('AZURE_OPENAI_ENDPOINT')),
      deployment: value('AZURE_OPENAI_DEPLOYMENT'),
    }
  }
  return config
}

function oneOf<T extends string>(env: Env, name: string, allowed: [T, ...T[]]): T {
  const value = env[name]?.trim() ?? ''
  if (value === '') return allowed[0]
  const match = allowed.find((option) => option === value)
  if (!match) throw new Error(`${name} must be one of: ${allowed.join(', ')}.`)
  return match
}

function httpsUrl(name: string, value: string): string {
  const url = URL.canParse(value) ? new URL(value) : undefined
  // A quote could close the path filter in the search query.
  if (url?.protocol !== 'https:' || url.search || url.hash || /"|%22/.test(value)) {
    throw new Error(`${name} must be an https URL without a query string.`)
  }
  return url.href.replace(/\/+$/, '')
}
