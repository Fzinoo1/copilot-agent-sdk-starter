import type { AdaptiveCard } from '@microsoft/agents-hosting'
import type { Draft } from './core/drafts.js'

export const CONFIRM_VERB = 'confirmRequest'
export const CANCEL_VERB = 'cancelRequest'

/** Text runs do not render Markdown, so the user sees exactly what will be saved. */
export function confirmationCard({ id, fields }: Draft): AdaptiveCard {
  const field = (label: string, value: string) => [
    { type: 'TextBlock', text: label, weight: 'Bolder', spacing: 'Medium' },
    { type: 'RichTextBlock', inlines: [{ type: 'TextRun', text: value }], spacing: 'None' },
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
