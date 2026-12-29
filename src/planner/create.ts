import { DefaultAzureCredential, getBearerTokenProvider } from '@azure/identity'
import type { ModelConfig } from '../config.js'
import { ModelPlanner } from './model.js'
import type { Planner } from './planner.js'
import { RulesPlanner } from './rules.js'

export function createPlanner(model: ModelConfig | undefined): Planner {
  if (!model) return new RulesPlanner()
  const getToken = getBearerTokenProvider(new DefaultAzureCredential(), 'https://ai.azure.com/.default')
  return new ModelPlanner({ ...model, getToken })
}
