import { ActivityTypes } from '@microsoft/agents-activity'
import { AgentApplication, CardFactory, MemoryStorage, MessageFactory } from '@microsoft/agents-hosting'
import type { TurnContext, TurnState } from '@microsoft/agents-hosting'
import { CANCEL_VERB, CONFIRM_VERB, confirmationCard } from './cards.js'
import { AUTH_HANDLER } from './config.js'
import type { LiveConfig } from './config.js'
import { Assistant, HELP } from './core/assistant.js'
import type { Reply, Turn } from './core/assistant.js'
import { isMockUserId, USERS } from './data/documents.js'
import type { MockUserId } from './data/documents.js'
import { MockGraphClient, MockRequestList } from './graph/mock.js'
import { RealGraphClient } from './graph/real.js'
import type { Planner } from './planner/planner.js'

const MOCK_LABEL = '_Mock data. No Microsoft 365 tenant is connected._'

export interface AgentOptions {
  planner: Planner
  live?: LiveConfig
  /** Lets tests inspect what mock mode created. */
  mockList?: MockRequestList
  /** Receives event names only. Message text, tokens and user details are never passed in. */
  log?: (event: Record<string, string>) => void
}

export class PolicyAgent extends AgentApplication<TurnState> {
  private readonly assistant: Assistant
  private readonly live: LiveConfig | undefined
  private readonly mockList: MockRequestList
  private readonly mockUsers = new Map<string, MockUserId>()
  private readonly log: (event: Record<string, string>) => void

  constructor(options: AgentOptions) {
    super({ storage: new MemoryStorage() })
    this.assistant = new Assistant(options.planner)
    this.live = options.live
    this.mockList = options.mockList ?? new MockRequestList()
    this.log = options.log ?? (() => undefined)

    const signIn = this.live ? [AUTH_HANDLER] : []

    // Routes run in the order they are added, and only the first match runs.
    this.onActivity(isGroupMessage, this.declineGroup)
    this.onConversationUpdate('membersAdded', this.welcome)
    this.onMessage(/^\s*\/help\s*$/i, this.help)
    if (this.live) this.onMessage(/^\s*\/logout\s*$/i, this.logout)
    else this.onMessage(/^\s*\/as\b/i, this.switchMockUser)
    this.onActivity(ActivityTypes.Message, this.message, signIn)

    if (this.live) {
      this.authorization.onSignInFailure(async (context) => {
        this.log({ event: 'sign_in_failed' })
        await context.sendActivity('Sign-in did not finish. Send your message again to retry.')
      })
    }
  }

  get isLive(): boolean {
    return this.live !== undefined
  }

  /**
   * Handles any failure in a turn, including the SDK's own sign-in calls. `onError` is not used:
   * it has no effect unless the agent is given an adapter, and the default handler logs the error.
   */
  override async run(context: TurnContext): Promise<void> {
    try {
      await super.run(context)
    } catch {
      this.log({ event: 'turn_failed' })
      await context.sendActivity('Something went wrong. Please try again.')
    }
  }

  private readonly declineGroup = async (context: TurnContext): Promise<void> => {
    await context.sendActivity('I only work in one-to-one chats, so that your search results stay private.')
  }

  private readonly welcome = async (context: TurnContext): Promise<void> => {
    const added = context.activity.membersAdded ?? []
    const isUser = added.some((member) => member.id !== context.activity.recipient?.id)
    if (isUser && !isGroup(context)) await this.help(context)
  }

  private readonly help = async (context: TurnContext): Promise<void> => {
    const extra = this.live
      ? 'Type /logout to sign out.'
      : `You are ${this.describeMockUser(context)}. Type /as owen, /as maya or /as priya to switch.`
    await this.send(context, `${HELP}\n\n${extra}`)
  }

  private readonly logout = async (context: TurnContext, state: TurnState): Promise<void> => {
    // Drafts are tied to the chat, so the next person to sign in here must not inherit one.
    this.assistant.clear(this.turn(context))
    await this.authorization.signOut(context, state, AUTH_HANDLER)
    await context.sendActivity('You are signed out.')
  }

  private readonly switchMockUser = async (context: TurnContext): Promise<void> => {
    const name = context.activity.text?.trim().split(/\s+/)[1]?.toLowerCase() ?? ''
    if (!isMockUserId(name)) {
      await this.send(context, 'Choose /as owen, /as maya or /as priya.')
      return
    }
    this.mockUsers.set(chatKey(context), name)
    await this.send(context, `You are now ${this.describeMockUser(context)}.`)
  }

  private readonly message = async (context: TurnContext): Promise<void> => {
    const started = Date.now()
    const turn = this.turn(context)
    const reply = await this.reply(turn, context)
    this.log({ event: 'turn', outcome: reply.outcome, ms: String(Date.now() - started) })
    await this.send(context, reply.text, reply)
  }

  private reply(turn: Turn, context: TurnContext): Promise<Reply> | Reply {
    const action = cardAction(context.activity.value)
    if (action?.verb === CONFIRM_VERB) return this.assistant.confirm(turn, action.draftId)
    if (action?.verb === CANCEL_VERB) return this.assistant.cancel(turn, action.draftId)
    return this.assistant.handleMessage(turn, context.activity.text ?? '')
  }

  private turn(context: TurnContext): Turn {
    const conversationId = context.activity.conversation?.id ?? ''
    if (!this.live) {
      const user = USERS[this.mockUser(context)]
      return {
        conversationId,
        userId: `${chatKey(context)}:${user.id}`,
        graph: new MockGraphClient(user, this.mockList),
      }
    }
    return {
      conversationId,
      userId: context.activity.from?.id ?? '',
      graph: new RealGraphClient({
        ...this.live,
        getToken: async () => (await this.authorization.getToken(context, AUTH_HANDLER)).token,
      }),
    }
  }

  private mockUser(context: TurnContext): MockUserId {
    return this.mockUsers.get(chatKey(context)) ?? 'owen'
  }

  private describeMockUser(context: TurnContext): string {
    const { name, role } = USERS[this.mockUser(context)]
    return `${name} (${role})`
  }

  private async send(context: TurnContext, text: string, reply?: Reply): Promise<void> {
    const activity = MessageFactory.text(this.live ? text : `${text}\n\n${MOCK_LABEL}`)
    if (reply?.draft) activity.attachments = [CardFactory.adaptiveCard(confirmationCard(reply.draft))]
    await context.sendActivity(activity)
  }
}

function chatKey(context: TurnContext): string {
  return JSON.stringify([context.activity.conversation?.id, context.activity.from?.id])
}

function isGroup(context: TurnContext): boolean {
  const conversation = context.activity.conversation
  return conversation?.isGroup === true || ['groupChat', 'channel'].includes(conversation?.conversationType ?? '')
}

function isGroupMessage(context: TurnContext): Promise<boolean> {
  return Promise.resolve(context.activity.type === 'message' && isGroup(context))
}

/** A card action without a draft ID is given one that cannot match, never treated as "any draft". */
function cardAction(value: unknown): { verb: unknown; draftId: string } | undefined {
  if (typeof value !== 'object' || value === null || !('verb' in value)) return undefined
  const draftId = 'draftId' in value && typeof value.draftId === 'string' ? value.draftId : ''
  return { verb: value.verb, draftId }
}
