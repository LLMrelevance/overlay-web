import type { MutationCtx, QueryCtx } from '../_generated/server'
import type { Doc, Id } from '../_generated/dataModel'
import { internal } from '../_generated/api'
import { applyStorageUsageDelta } from '../files/lib/storageQuota'

/** Chats imported from other AI apps (internal/develop/chat-import.md): what threads and storage need to know of them. */

export type ImportOwner = { workspaceId: string; userId: string }

const DELETE_BATCH = 200

/** The chat, if it is this person's. Takes any id, such as one from the address bar. */
export async function ownImportedChat(ctx: Pick<QueryCtx, 'db'>, owner: ImportOwner, id: string): Promise<Doc<'importedChats'> | null> {
  const chatId = ctx.db.normalizeId('importedChats', id)
  const chat = chatId ? await ctx.db.get(chatId) : null
  return chat && chat.workspaceId === owner.workspaceId && chat.userId === owner.userId ? chat : null
}

/** The person's own agent in this workspace, which continues their imported chats. */
export async function personalChief(ctx: Pick<QueryCtx, 'db'>, owner: ImportOwner): Promise<Doc<'workspaceAgentDefinitions'> | null> {
  const rows = await ctx.db.query('workspaceAgentDefinitions')
    .withIndex('by_chiefOwnerUserId', q => q.eq('chiefOwnerUserId', owner.userId)).collect()
  return rows.find(row => row.workspaceId === owner.workspaceId && row.agentRole === 'personal_chief' && row.deletedAt === undefined) ?? null
}

export async function addToImportTotals(ctx: MutationCtx, owner: ImportOwner, source: string, change: { chats: number; sizeBytes: number }) {
  const total = await ctx.db.query('importedChatTotals')
    .withIndex('by_owner_source', q => q.eq('workspaceId', owner.workspaceId).eq('userId', owner.userId).eq('source', source)).unique()
  const next = { chats: Math.max(0, (total?.chats ?? 0) + change.chats), sizeBytes: Math.max(0, (total?.sizeBytes ?? 0) + change.sizeBytes) }
  if (total) await ctx.db.patch(total._id, next)
  else await ctx.db.insert('importedChatTotals', { workspaceId: owner.workspaceId, userId: owner.userId, source, ...next })
  if (change.sizeBytes !== 0) await applyStorageUsageDelta(ctx, owner.userId, change.sizeBytes)
}

/** Whether a thread the person still has starts from this chat. */
async function startsAThread(ctx: Pick<QueryCtx, 'db'>, chat: Doc<'importedChats'>): Promise<boolean> {
  const conversation = await ctx.db.query('conversations')
    .withIndex('by_continuedFromImport', q => q.eq('continuedFromImport', chat._id))
    .filter(q => q.eq(q.field('deletedAt'), undefined)).first()
  if (conversation) return true
  const copy = await ctx.db.query('localThreadCopies')
    .withIndex('by_continuesImportId', q => q.eq('continuesImportId', chat._id))
    .filter(q => q.eq(q.field('userId'), chat.userId)).first()
  return copy !== null
}

/** Deletes the chat's messages a batch at a time, then the chat. */
export async function deleteImportedChat(ctx: MutationCtx, chatId: Id<'importedChats'>) {
  const rows = await ctx.db.query('importedChatMessages')
    .withIndex('by_chatId_position', q => q.eq('chatId', chatId)).take(DELETE_BATCH)
  for (const row of rows) await ctx.db.delete(row._id)
  if (rows.length === DELETE_BATCH) {
    await ctx.scheduler.runAfter(0, internal.chat.importedChats.finishDeleting, { chatId })
    return
  }
  if (await ctx.db.get(chatId)) await ctx.db.delete(chatId)
}

/**
 * Takes a chat out of Imported and stops counting its storage. Its text is deleted, unless a thread continued it: then
 * it stays as that thread's start until the thread is deleted.
 */
export async function removeImportedChat(ctx: MutationCtx, chat: Doc<'importedChats'>) {
  if (chat.state === 'thread') return
  await addToImportTotals(ctx, chat, chat.source, { chats: chat.state === 'ready' ? -1 : 0, sizeBytes: -chat.sizeBytes })
  await ctx.db.patch(chat._id, { state: 'thread' })
  await releaseImportedChat(ctx, chat._id)
}

/** A thread that started from this chat is gone: a chat kept only for it goes too. */
export async function releaseImportedChat(ctx: MutationCtx, chatId: Id<'importedChats'>) {
  const chat = await ctx.db.get(chatId)
  if (!chat || chat.state !== 'thread' || await startsAThread(ctx, chat)) return
  await ctx.db.patch(chat._id, { userId: `deleted:${chat.userId}` })
  await deleteImportedChat(ctx, chat._id)
}
