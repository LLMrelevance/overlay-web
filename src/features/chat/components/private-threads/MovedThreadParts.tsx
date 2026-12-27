'use client'

import { Fragment, useMemo } from 'react'
import { usePaginatedQuery, useQuery } from 'convex/react'
import type { UIMessage } from 'ai'
import { api } from '../../../../../convex/_generated/api'
import type { Id } from '../../../../../convex/_generated/dataModel'
import { parseLocalThreadCopyBody } from '@/shared/agents/local-thread-copy'
import { IMPORTED_CHAT_SOURCES, IMPORTED_CHAT_SOURCE_NAMES, type ImportedChatSource } from '@overlay/app-core/imported-chats'
import { LOCAL_IMPORT_PREFIX } from '@overlay/desktop-bridge'
import { ComputerChatMessages, SavedChatMessages } from '@/features/chat-import/components/ImportedMessages'
import type { ReplyAgent } from './PrivateThreadRows'
import { LoadMessages, PrivateAgentMessage, PrivateUserMessage } from './PrivateThreadRows'
import { joinedReply, replyGroups } from './private-thread-view'

/**
 * The earlier part of a thread that moved between the cloud and the person's computer
 * (internal/develop/private-threads.md, "Moving a thread"). It is shown above the part that runs here, read-only, with
 * a status line where the thread moved. Only the person whose thread it is can read it.
 */

const PAGE = 100
const NOOP = () => {}

/** Where the thread moved: one centred line, no rules either side. */
export function MoveStatus({ text }: { text: string }) {
  return (
    <div role="status" data-thread-move="" className="flex justify-center py-2 text-center text-xs text-(--muted)">
      {text}
    </div>
  )
}

/** "Moved to MacBook Pro · Payroll folder copied down · Synced". */
export function movedToComputerText(args: { computerName: string | null; folderName?: string | null; synced?: boolean | null }) {
  return [
    `Moved to ${args.computerName ?? 'your computer'}`,
    args.folderName ? `${args.folderName} folder copied down` : null,
    args.synced === true ? 'Synced' : args.synced === false ? 'Not synced' : null,
  ].filter(Boolean).join(' · ')
}

/** "Moved to the cloud · Payroll synced to Files". */
export function movedToCloudText(folderName?: string | null) {
  return ['Moved to the cloud', folderName ? `${folderName} synced to Files` : null].filter(Boolean).join(' · ')
}

/** "Continued from Claude Code", under a chat imported from another AI app. */
export function continuedFromText(source: ImportedChatSource) {
  return `Continued from ${IMPORTED_CHAT_SOURCE_NAMES[source]}`
}

function EarlierRows({ messages, agent, status, onLoad }: {
  messages: UIMessage[]
  agent: ReplyAgent
  status: string
  onLoad(): void
}) {
  return (
    <div data-earlier-thread="" className="flex flex-col gap-4">
      {replyGroups(messages).map(joinedReply).map((message, index) => (
        <div key={`${message.id}:${index}`}>
          {message.role === 'user' ? <PrivateUserMessage message={message} /> : (
            <PrivateAgentMessage message={message} agent={agent}
              streaming={false} latest={false} onApprove={NOOP} onAnswer={NOOP} />
          )}
        </div>
      ))}
      {status === 'CanLoadMore' || status === 'LoadingMore'
        ? <LoadMessages label="newer" loading={status === 'LoadingMore'} onLoad={onLoad} />
        : null}
    </div>
  )
}

/** The cloud part of a thread that now runs on this computer. */
export function EarlierCloudMessages({ workspaceId, conversationId, agent }: {
  workspaceId: string
  conversationId: string
  agent: ReplyAgent
}) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.agents.threadMoves.earlierMessages,
    { workspaceId, conversationId: conversationId as Id<'conversations'> },
    { initialNumItems: PAGE },
  )
  const messages = useMemo(() => results.map((row) => ({
    id: row.id, role: row.role, parts: [{ type: 'text' as const, text: row.text }],
  })) as UIMessage[], [results])
  return <EarlierRows messages={messages} agent={agent} status={status} onLoad={() => loadMore(PAGE)} />
}

/** The part of a thread said on the person's computer, before it moved to the cloud. */
export function EarlierComputerMessages({ workspaceId, copyId, agent }: {
  workspaceId: string
  copyId: string
  agent: ReplyAgent
}) {
  const { results, status, loadMore } = usePaginatedQuery(
    api.agents.localThreadCopies.messages,
    { workspaceId, copyId: copyId as Id<'localThreadCopies'> },
    { initialNumItems: PAGE },
  )
  const messages = useMemo(
    () => results.map((row) => parseLocalThreadCopyBody(row.body)).filter((message): message is NonNullable<typeof message> => Boolean(message)) as unknown as UIMessage[],
    [results],
  )
  return <EarlierRows messages={messages} agent={agent} status={status} onLoad={() => loadMore(PAGE)} />
}

/**
 * Everything a thread said before it ran here, oldest first, up to and including `last`: a thread that moved more
 * than once shows each part, with the line for each move between them. The caller adds the line after `last`, except
 * after an imported chat, which says itself which app it came from.
 */
export function EarlierParts({ workspaceId, last, agent }: {
  workspaceId: string
  last: { kind: 'cloud' | 'computer' | 'import'; id: string }
  agent: ReplyAgent
}) {
  const history = useQuery(api.agents.threadMoves.history, { workspaceId, kind: last.kind, id: last.id })
  // Until the history loads, the part this thread came from.
  const parts = history ?? (last.kind === 'import' ? [] : [{ kind: last.kind, id: last.id, computerName: null, folderName: null }])
  return (
    <>
      {parts.map((part, index) => part.kind === 'import' ? (
        <Fragment key={`import:${part.id}`}>
          <SavedChatMessages workspaceId={workspaceId} chatId={part.id} source={part.source} />
          <MoveStatus text={continuedFromText(part.source)} />
        </Fragment>
      ) : (
        <Fragment key={`${part.kind}:${part.id}`}>
          {part.kind === 'cloud'
            ? <EarlierCloudMessages workspaceId={workspaceId} conversationId={part.id} agent={agent} />
            : <EarlierComputerMessages workspaceId={workspaceId} copyId={part.id} agent={agent} />}
          {index < parts.length - 1 ? (
            <MoveStatus text={part.kind === 'cloud'
              ? movedToComputerText({ computerName: part.computerName, folderName: part.folderName })
              : movedToCloudText(part.folderName)} />
          ) : null}
        </Fragment>
      ))}
    </>
  )
}

/**
 * What a thread on this computer continues, above its first message here: a coding chat imported on this computer, a
 * chat imported from an export file, or a cloud thread that moved here, with `moved` as the line for that move.
 */
export function EarlierForLocalThread({ workspaceId, continues, agent, moved }: {
  workspaceId: string
  continues: string
  agent: ReplyAgent
  moved: string
}) {
  const localChat = continues.startsWith(LOCAL_IMPORT_PREFIX) ? continues.slice(LOCAL_IMPORT_PREFIX.length) : null
  const imported = useQuery(api.chat.importedChats.get, localChat ? 'skip' : { workspaceId, chatId: continues })
  if (localChat) {
    const source = IMPORTED_CHAT_SOURCES.find((name) => localChat.startsWith(`${name}:`))
    return (
      <>
        <ComputerChatMessages workspaceId={workspaceId} chatId={localChat} />
        {source ? <MoveStatus text={continuedFromText(source)} /> : null}
      </>
    )
  }
  if (imported === undefined) return null
  if (imported) return <EarlierParts workspaceId={workspaceId} last={{ kind: 'import', id: continues }} agent={agent} />
  return (
    <>
      <EarlierParts workspaceId={workspaceId} last={{ kind: 'cloud', id: continues }} agent={agent} />
      <MoveStatus text={moved} />
    </>
  )
}
