import type { AdaptiveCard } from '@microsoft/agents-hosting'
import type { Draft } from './core/drafts.js'

export const CONFIRM_VERB = 'confirmRequest'
export const CANCEL_VERB = 'cancelRequest'

/**
 * Shows exactly what will be saved. Text runs do not render Markdown, but cards do replace
 * {{DATE(...)}} and {{TIME(...)}}, so an invisible space is put between the braces.
 */
export function confirmationCard({ id, fields }: Draft): AdaptiveCard {
  const field = (label: string, value: string) => [
    { type: 'TextBlock', text: label, weight: 'Bolder', spacing: 'Medium' },
    { type: 'RichTextBlock', inlines: [{ type: 'TextRun', text: value.replace(/\{(?=\{)/g, '{\u200B') }], spacing: 'None' },
  ]
  return {
    $schema: 'https://adaptivecards.io/schemas/adaptive-card.json',
    type: 'AdaptiveCard',
    version: '1.4',
    body: [
      { type: 'TextBlock', text: 'Confirm your request', size: 'Medium', weight: 'Bolder' },
      ...field('Title', fields.title),
      ...field('Category', fields.category),
      ...field('Details', fields.details),
    ],
    actions: [
      { type: 'Action.Submit', title: 'Confirm', style: 'positive', data: { verb: CONFIRM_VERB, draftId: id } },
      { type: 'Action.Submit', title: 'Cancel', data: { verb: CANCEL_VERB, draftId: id } },
    ],
  }
}
