import 'server-only'

import { randomUUID } from 'node:crypto'
import { FatalError } from 'workflow'
import { authorizeBackground, chargeBackground, generateBackground } from '@/server/ai/background-text'
import { getOverlayServerContext } from '@/server/bootstrap'
import { readThreadModelLimits } from '@/server/chat/thread-memory/budget'
import { lazyConvex as convex } from '@/server/database/lazy-convex'
import { getInternalApiSecret } from '@/server/shared/internal-api-secret'
import { MEMORY_SUGGESTION_INSTRUCTIONS, memorySuggestionPrompt, readMemorySuggestions } from '@/shared/knowledge/memory-suggestions'

/** The most a run reads, whatever the model could take. About 40,000 tokens. */
const MAX_CHARACTERS = 160_000
const OUTPUT_TOKENS = 4_000
const KNOWN_MEMORIES = 200

type Words = { chats: Array<{ title: string; updatedAt: number; messages: string[] }>; modelId: string | null }

/**
 * Reads the person's own words in the chats they imported and suggests memories to review; nothing is saved. It runs
 * only when they ask, on their own agent's model, so it adds no provider, key or data policy they haven't chosen.
 */
export async function suggestMemoriesFromImports({ userId, workspaceId, billingProgrammaticSubjectId }: {
  userId: string
  workspaceId: string
  billingProgrammaticSubjectId?: string
}): Promise<{ ok: true; suggestions: string[] } | { ok: false; reason: 'budget' | 'model' }> {
  const words = await convex.query<Words>('chat/importedChats:ownWordsByServer', {
    serverSecret: getInternalApiSecret(), workspaceId, userId, maxCharacters: MAX_CHARACTERS,
  }, { throwOnError: true })
  if (!words?.chats.length) return { ok: true, suggestions: [] }
  if (!words.modelId) throw new Error('The person’s agent has no model')

  const operationId = `memory.suggestions:${randomUUID()}`
  const request = { scope: { actorUserId: userId, workspaceId }, modelId: words.modelId, billingProgrammaticSubjectId }
  const [authorized, limits, saved] = await Promise.all([
    // Refused when the person's plan doesn't include their agent's model, as on Free without their own AI account.
    authorizeBackground(request, operationId).catch((error: unknown) => {
      if (FatalError.is(error)) return 'refused' as const
      throw error
    }),
    readThreadModelLimits(words.modelId, userId),
    getOverlayServerContext().memoryService.list({ scope: 'owner', userId, workspaceId }),
  ])
  if (authorized === 'refused') return { ok: false, reason: 'model' }
  if (!authorized) return { ok: false, reason: 'budget' }
  const known = saved.slice(0, KNOWN_MEMORIES).map((memory) => memory.content)
  // Two characters a token leaves room for languages that take more tokens than English.
  const room = Math.min(MAX_CHARACTERS, Math.max(8_000, (limits.contextWindow - OUTPUT_TOKENS) * 2))
  const result = await generateBackground(request, {
    prompt: memorySuggestionPrompt(words.chats, known, room),
    maxOutputTokens: Math.min(limits.maxOutputTokens, OUTPUT_TOKENS),
    requiresZeroDataRetention: authorized.requiresZeroDataRetention,
  }, MEMORY_SUGGESTION_INSTRUCTIONS)
  await chargeBackground(request, operationId, result.usage)
  const suggestions = readMemorySuggestions(result.text, known)
  if (suggestions === null) throw new Error('The model’s answer could not be read')
  return { ok: true, suggestions }
}
