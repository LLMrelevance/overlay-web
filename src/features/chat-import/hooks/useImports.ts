'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useConvexAuth, useQuery } from 'convex/react'
import type { DesktopBridge, LocalChatFound, LocalChatSummary } from '@overlay/desktop-bridge'
import type { ImportedChatSource } from '@overlay/desktop-bridge/imported-chats'
import { api } from '../../../../convex/_generated/api'
import { useDesktopBridge } from '@/components/desktop/DesktopProvider'
import { useLocalThreadOwner, type LocalThreadOwner } from '@/components/desktop/useLocalThreads'
import { useWorkspaceHref } from '@/hooks/use-workspace-href'
import { mergeHrefSearchParams } from '@/shared/workspaces/routing'

/** One row of Imported, from an export file (saved in Overlay) or from this computer (saved only there). */
export type ImportedChatRow = {
  /** A Convex id, or `<app>:<id>` for a chat on this computer. */
  id: string
  source: ImportedChatSource
  title: string
  folder: string | null
  updatedAt: number
}

/** The desktop app's coding chats, or null on the web and in older desktop apps. */
export function useLocalChatsBridge(): DesktopBridge | null {
  const desktop = useDesktopBridge()
  return desktop?.info.capabilities.includes('localChats') ? desktop.bridge : null
}

const NONE: LocalChatSummary[] = []
type Listed = { bridge: DesktopBridge; owner: LocalThreadOwner; chats: LocalChatSummary[] }

/** Coding chats imported on this computer, last used first. Null while loading. */
export function useLocalImports(workspaceId: string | null | undefined): LocalChatSummary[] | null {
  const bridge = useLocalChatsBridge()
  const owner = useLocalThreadOwner(workspaceId)
  const [listed, setListed] = useState<Listed | null>(null)
  useEffect(() => {
    if (!bridge || !owner) return
    let live = true
    const read = () => bridge.call('localChats.list', { owner })
      .then(({ chats }) => { if (live) setListed({ bridge, owner, chats }) })
      .catch(() => { if (live) setListed({ bridge, owner, chats: NONE }) })
    void read()
    const off = bridge.on('localChats.changed', event => {
      if (event.userId === owner.userId && event.workspaceId === owner.workspaceId) void read()
    })
    return () => { live = false; off() }
  }, [bridge, owner])
  if (!bridge) return NONE
  return listed && listed.bridge === bridge && listed.owner === owner ? listed.chats : null
}

/** The Codex and Claude Code chats found on this computer. */
export function useLocalChatScan(workspaceId: string | null | undefined) {
  const bridge = useLocalChatsBridge()
  const owner = useLocalThreadOwner(workspaceId)
  const [found, setFound] = useState<LocalChatFound[] | null>(null)
  const scan = useCallback(async () => {
    if (!bridge || !owner) return
    const { chats } = await bridge.call('localChats.scan', { owner }).catch(() => ({ chats: [] as LocalChatFound[] }))
    setFound([...chats].sort((a, b) => b.updatedAt - a.updatedAt))
  }, [bridge, owner])
  useEffect(() => {
    if (!bridge || !owner) return
    let live = true
    const read = () => bridge.call('localChats.scan', { owner }).catch(() => ({ chats: [] as LocalChatFound[] }))
      .then(({ chats }) => { if (live) setFound([...chats].sort((a, b) => b.updatedAt - a.updatedAt)) })
    void read()
    const off = bridge.on('localChats.changed', () => { void read() })
    return () => { live = false; off() }
  }, [bridge, owner])
  return { available: Boolean(bridge), bridge, owner, found, scan }
}

/** What the person imported from export files and the exports they are waiting for. Undefined while loading. */
export function useImportOverview(workspaceId: string | null | undefined) {
  const { isAuthenticated } = useConvexAuth()
  return useQuery(api.chat.importedChats.overview, workspaceId && isAuthenticated ? { workspaceId } : 'skip')
}

/** How many imported chats the person has here, from files and this computer; null until both are known. */
export function useImportedCount(workspaceId: string | null | undefined): number | null {
  const overview = useImportOverview(workspaceId)
  const local = useLocalImports(workspaceId)
  if (overview === undefined || local === null) return null
  return (overview?.sources ?? []).reduce((sum, row) => sum + row.chats, 0) + local.length
}

/** Links to Chats → Imported: the whole list, one app's, or one chat. */
export function useImportedHref(workspaceId: string | null | undefined) {
  const buildWorkspaceHref = useWorkspaceHref()
  return useMemo(() => {
    const href = (extra: Record<string, string> = {}) => mergeHrefSearchParams(
      buildWorkspaceHref(workspaceId ?? null, '/app/chat', 'personal'), new URLSearchParams({ view: 'imported', ...extra }))
    return {
      list: (source?: ImportedChatSource) => href(source ? { from: source } : {}),
      chat: (id: string) => href({ imported: id }),
    }
  }, [buildWorkspaceHref, workspaceId])
}
