import { useEffect, useState } from 'react'
import type { FunctionArgs } from 'convex/server'
import { withUnreadActivity } from '../lib/sidebarChats'
import type { SidebarChat } from '../components/shell/SidebarView'
import { api, subscribeConvex } from '../services/convexClient'
import { subscribeAllPages } from '../services/convexPagination'

export function useShellChats(workspaceId: string | null, scope: 'personal' | 'workspace') {
  const [chats, setChats] = useState<SidebarChat[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Reset the previous workspace's subscription snapshot.
    setChats([])
    setLoading(true)
    setError(null)
    if (!workspaceId) return
    let active = true
    let personal: SidebarChat[] = []
    let rooms: SidebarChat[] = []
    let notifications: Array<{ conversationId?: string; readAt?: number }> = []
    // Your own chats, and in Workspace the people and channels too: an empty list means nothing until both are in.
    const waiting = new Set(scope === 'workspace' ? ['personal', 'rooms'] : ['personal'])
    const emit = (from?: 'personal' | 'rooms') => {
      if (active) {
        if (from) waiting.delete(from)
        setChats(withUnreadActivity([...personal, ...rooms], notifications))
        setLoading(waiting.size > 0)
        setError(null)
      }
    }
    const fail = () => {
      if (active) {
        setError('Unable to load conversations. Check your connection.')
        setLoading(false)
      }
    }
    const personalArgs: Omit<FunctionArgs<typeof api.chat.personal.list>, 'paginationOpts'> = {
      workspaceId,
      archived: false,
      scope,
    }
    const stopPersonal = subscribeAllPages(
      api.chat.personal.list,
      personalArgs,
      (rows) => {
        personal = rows.map((chat) => ({
          id: chat._id,
          title: chat.title,
          kind: 'personal',
          unread: chat.unread,
          at: chat.lastModified,
        }))
        emit('personal')
      },
      fail,
    )
    const stopRooms =
      scope === 'workspace'
        ? subscribeConvex(
            api.collaboration.roomList.list,
            { workspaceId, kind: 'all', limit: 500 },
            (result) => {
              rooms = (result?.rooms ?? []).map((room) => ({
                id: room._id,
                title: room.title,
                kind: room.conversationType,
                at: room.lastModified,
              }))
              emit('rooms')
            },
            fail,
          )
        : () => undefined
    const stopNotifications =
      scope === 'workspace'
        ? subscribeConvex(
            api.collaboration.activity.notifications,
            { workspaceId },
            (value) => {
              notifications = value ?? []
              emit()
            },
            fail,
          )
        : () => undefined
    return () => {
      active = false
      stopPersonal()
      stopRooms()
      stopNotifications()
    }
  }, [workspaceId, scope])
  return { chats, loading, error }
}
