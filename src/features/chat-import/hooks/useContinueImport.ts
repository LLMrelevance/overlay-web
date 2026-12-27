'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useMutation, useQuery } from 'convex/react'
import { toast } from '@overlay/ui/primitives'
import { LOCAL_IMPORT_PREFIX } from '@overlay/desktop-bridge'
import { api } from '../../../../convex/_generated/api'
import { useLocalThreadOwner } from '@/components/desktop/useLocalThreads'
import { useEnsurePersonalChief } from '@/hooks/use-agent-directory'
import { useWorkspaceHref } from '@/hooks/use-workspace-href'
import { newPrivateThreadId } from '@/shared/agents/private-threads'
import { threadWorkErrorText } from '@/shared/agents/thread-work'
import { mergeHrefSearchParams } from '@/shared/workspaces/routing'
import { isComputerChatId } from '../lib/apps'
import { useLocalChatsBridge } from './useImports'

/**
 * Continue on an imported chat: a new thread with the person's own agent, which reads the chat first. A coding chat
 * continues on this computer, in its folder. One from an export file continues in the cloud, or on this computer on
 * Free; Free on the web has neither, so it is shown the plans.
 */
export function useContinueImport(workspaceId: string) {
  const router = useRouter()
  const buildWorkspaceHref = useWorkspaceHref()
  const bridge = useLocalChatsBridge()
  const owner = useLocalThreadOwner(workspaceId)
  // Their agent is created on the first visit to Agents, which may not have happened yet.
  useEnsurePersonalChief(true)
  const chief = useQuery(api.chat.importedChats.chief, { workspaceId })
  const cloudAllowed = useQuery(api.agents.threadMoves.cloudAllowed, { workspaceId })
  const continueInCloud = useMutation(api.chat.importedChats.continueInCloud)
  const [starting, setStarting] = useState(false)
  const [needsPlan, setNeedsPlan] = useState(false)

  const open = useCallback((agentId: string, id: string) => router.push(mergeHrefSearchParams(
    buildWorkspaceHref(workspaceId, '/app/agents', 'personal'), new URLSearchParams({ agent: agentId, id }))), [buildWorkspaceHref, router, workspaceId])

  const start = useCallback(async (chatId: string) => {
    const onComputer = isComputerChatId(chatId)
    if (!onComputer && cloudAllowed === false && !bridge) {
      setNeedsPlan(true)
      return
    }
    setStarting(true)
    try {
      if (!onComputer && cloudAllowed !== false) {
        const thread = await continueInCloud({ workspaceId, chatId })
        open(thread.agentId, thread.conversationId)
        return
      }
      if (!bridge || !owner) throw new Error('Open this chat in the Overlay desktop app to continue it.')
      if (!chief) throw new Error('Your agent isn’t ready yet. Try again in a moment.')
      let folder: string | null = null
      if (onComputer) {
        const chosen = await bridge.call('localChats.useFolder', { owner, id: chatId })
        if (!chosen) return
        folder = chosen.path
      }
      const threadId = newPrivateThreadId()
      await bridge.call('localThreads.create', { owner, threadId, agentId: chief, folder, continues: onComputer ? LOCAL_IMPORT_PREFIX + chatId : chatId })
      open(chief, threadId)
    } catch (error) {
      const message = error instanceof Error && !/ConvexError|Server Error|\[CONVEX/.test(error.message) ? error.message : null
      toast.error(message ?? threadWorkErrorText(error, 'Couldn’t continue this chat. Try again.'))
    } finally {
      setStarting(false)
    }
  }, [bridge, chief, cloudAllowed, continueInCloud, open, owner, workspaceId])

  return { start, starting, ready: Boolean(chief) && cloudAllowed !== undefined, needsPlan, closePlan: () => setNeedsPlan(false) }
}
