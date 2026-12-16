import type { ClineCore } from '@cline/sdk'
import type { Usage } from '../shared/api'
import type { RuntimeTurn } from '../shared/runtime'
import { recordUsage } from '../shared/usage.ts'

type History = Awaited<ReturnType<ClineCore['readMessages']>>

// Tool results (including answers to questions) also have the SDK role "user".
// Only a standalone prompt can be a boundary for replacing conversation history.
export function promptText(message: History[number]) {
  if (message.role !== 'user' || message.metadata?.displayRole) return
  const content = message.content
  const text =
    typeof content === 'string'
      ? content
      : content.length === 1 && content[0]?.type === 'text'
        ? content[0].text
        : undefined
  return text?.match(/^<user_input\b[^>]*>([\s\S]*)<\/user_input>$/)?.[1]
}

export async function prepareHistory(core: ClineCore, { sessionId, folder, edit }: RuntimeTurn) {
  const history = sessionId ? await core.readMessages(sessionId) : []
  if (!edit)
    return {
      previous: history,
      initialCompactionState: sessionId ? await core.readSessionCompactionState(sessionId) : undefined,
    }
  const { sourceIndex, before } = edit
  const target = history[sourceIndex]
  if (
    !sessionId ||
    !Number.isSafeInteger(sourceIndex) ||
    !target ||
    typeof before !== 'string' ||
    promptText(target) !== before ||
    (await core.get(sessionId))?.cwd !== folder
  )
    throw Error('This message has changed. Reopen the conversation before editing it.')
  // Keep the session ID, but never seed a replacement from a summary of later turns.
  const previous = history.slice(0, sourceIndex)
  const retainedUsage: Usage = { totals: {} }
  for (const entry of previous) if (entry.metrics) recordUsage(retainedUsage, entry.metrics)
  return { previous, retainedUsage }
}
