import React, { useMemo, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { Image } from 'expo-image'
import { usePathname, useRouter, type Href } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAppSession } from '../../contexts/AppSessionContext'
import { MODE_OPTIONS, useMode } from '../../contexts/ModeContext'
import { useWorkspace } from '../../contexts/WorkspaceContext'
import { useAccountIdentity } from '../../hooks/useAccountIdentity'
import { useAgentDirectory } from '../../hooks/useAgentDirectory'
import { SIDEBAR_WIDTH } from '../../hooks/useContentWidth'
import { useAgentRows, useChatRows } from '../../hooks/useConversationRows'
import { useTheme } from '../../hooks/useTheme'
import { hapticSelect } from '../../lib/haptics'
import { newChatRoute } from '../../lib/newChatRoute'
import { sidebarSection } from '../../lib/shellNavigation'
import { getRequestWorkspaceId } from '../../services/appApi'
import type { AgentRecord } from '../../services/agentThreadService'
import { openAgentThread } from '../../services/shellService'
import { ChatAvatar } from '../chat/ChatsScreen'
import { UserAvatar } from '../identity/IdentityAvatar'
import { AgentAvatar } from './AgentAvatar'
import { T } from './primitives'

const AVATAR = 26
const NO_AGENTS: AgentRecord[] = []

/**
 * The iPad's sidebar, always beside the page: Work, Agents, Chats and Files on top, then the agents and chats
 * themselves, live, with the account, search and a new chat at the bottom. It replaces the tab bar there.
 */
export function PermanentSidebar(): React.ReactElement {
  const { theme, isDark } = useTheme()
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const pathname = usePathname()
  const { activeWorkspaceId, workspaces } = useWorkspace()
  const { mode, setMode, canSwitch } = useMode()
  const { isFeatureEnabled, capabilities } = useAppSession()
  const identity = useAccountIdentity()
  const showAgents = isFeatureEnabled('agents')
  const { agents: everyAgent } = useAgentDirectory(activeWorkspaceId)
  const { agents: directory } = useAgentDirectory(activeWorkspaceId, 0, mode)
  const { rows: agents } = useAgentRows(activeWorkspaceId, directory ?? NO_AGENTS)
  const { rows: chats, loading, error } = useChatRows(activeWorkspaceId, mode)
  const agentsById = useMemo(() => new Map((everyAgent ?? []).map((agent) => [agent.principalId, agent])), [everyAgent])
  const [opening, setOpening] = useState<string | null>(null)
  const section = sidebarSection(pathname)
  const openId = pathname.split('/')[2]
  const workspaceName = workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name ?? ''

  // The page beside the sidebar changes in place: whatever was opened over the tabs closes first, so Back never
  // walks through every conversation that was looked at.
  const show = (href: Href) => {
    hapticSelect()
    if (!section.inTabs && router.canDismiss()) router.dismissAll()
    router.push(href)
  }
  const showTab = (href: Href) => {
    hapticSelect()
    if (!section.inTabs && router.canDismiss()) router.dismissAll()
    router.navigate(href)
  }
  const openAgent = (agent: AgentRecord, conversationId?: string) => {
    if (conversationId) return show(`/dm/${conversationId}` as Href)
    if (!activeWorkspaceId || opening) return
    const workspaceId = activeWorkspaceId
    setOpening(agent.id)
    openAgentThread(workspaceId, agent.id)
      .then((result) => { if (result && getRequestWorkspaceId() === workspaceId) show(`/dm/${result.conversationId}` as Href) })
      .catch(() => Alert.alert(`Could not open ${agent.name}`, 'Try again in a moment.'))
      .finally(() => setOpening(null))
  }

  const destinations = [
    { id: 'work', label: 'Work', icon: 'checklist', selected: 'checklist', shown: true },
    { id: 'agents', label: 'Agents', icon: 'person.2', selected: 'person.2.fill', shown: showAgents },
    { id: 'chats', label: 'Chats', icon: 'bubble.left.and.bubble.right', selected: 'bubble.left.and.bubble.right.fill', shown: capabilities.chat },
    { id: 'files', label: 'Files', icon: 'folder', selected: 'folder.fill', shown: capabilities.files },
  ].filter((item) => item.shown)

  return (
    <View
      accessibilityLabel="Sidebar"
      style={{
        width: SIDEBAR_WIDTH, paddingTop: insets.top + 8, backgroundColor: theme.sidebarSurface,
        borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: theme.border,
      }}
    >
      {canSwitch ? (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', marginHorizontal: 12, marginBottom: 10, padding: 3, borderRadius: 11, borderCurve: 'continuous', backgroundColor: theme.surfaceSubtle }}>
          {MODE_OPTIONS.map((option) => {
            const selected = option.value === mode
            return (
              <Pressable
                key={option.value}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => { if (!selected) setMode(option.value) }}
                style={{ flex: 1, height: 32, borderRadius: 8, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? theme.surfaceElevated : 'transparent' }}
              >
                <T style={{ color: selected ? theme.foreground : theme.muted, fontSize: 14, fontFamily: 'GeistMedium' }}>{option.label}</T>
              </Pressable>
            )
          })}
        </View>
      ) : null}
      <View style={{ paddingHorizontal: 12, gap: 2 }}>
        {destinations.map((item) => {
          const selected = section.tab === item.id
          return (
            <SidebarRow key={item.id} label={item.label} selected={selected} onPress={() => showTab(`/${item.id}` as Href)}
              leading={<Symbol name={selected ? item.selected : item.icon} color={theme.foreground} />} />
          )
        })}
      </View>
      <ScrollView style={{ flex: 1, marginTop: 8 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
        {showAgents && agents.length ? (
          <>
            <Heading>Agents</Heading>
            {agents.map((row) => (
              <SidebarRow
                key={row.id}
                label={row.agent.name}
                selected={Boolean(openId) && openId === row.conversationId}
                unread={row.unread}
                note={row.live ? 'Working' : undefined}
                onPress={() => openAgent(row.agent, row.conversationId)}
                leading={<AgentAvatar agent={row.agent} dark={isDark} foreground={theme.foreground} size={AVATAR} working={row.live} />}
                trailing={opening === row.id ? <ActivityIndicator size="small" color={theme.muted} /> : null}
              />
            ))}
          </>
        ) : null}
        {capabilities.chat ? (
          <>
            <Heading>Chats</Heading>
            {chats.map((row) => (
              <SidebarRow
                key={row.id}
                label={row.title}
                selected={openId === row.id}
                unread={row.unread}
                note={row.preview?.working ? 'Working' : undefined}
                onPress={() => show((row.chat.kind === 'personal' ? `/chat/${row.id}` : `/${row.chat.kind}/${row.id}`) as Href)}
                leading={<ChatAvatar chat={row.chat} preview={row.preview} agents={agentsById} dark={isDark} size={AVATAR} />}
              />
            ))}
            {!chats.length ? (
              <T style={{ color: theme.muted, fontSize: 14, lineHeight: 20, paddingHorizontal: 10, paddingVertical: 6 }}>
                {loading ? 'Loading' : error ? 'Chats could not load. Check your connection.' : 'No chats yet'}
              </T>
            ) : null}
          </>
        ) : null}
      </ScrollView>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 12), borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Account and settings, ${identity.name}`}
          onPress={() => show('/account')}
          style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 6, borderRadius: 10, borderCurve: 'continuous', backgroundColor: pressed ? theme.surfaceSubtle : 'transparent' })}
        >
          <UserAvatar name={identity.name} photo={identity.photo} size={32} />
          <View style={{ flex: 1 }}>
            <T numberOfLines={1} style={{ color: theme.foreground, fontSize: 15, fontFamily: 'GeistMedium' }}>{identity.name}</T>
            {workspaceName ? <T numberOfLines={1} style={{ color: theme.muted, fontSize: 13 }}>{workspaceName}</T> : null}
          </View>
        </Pressable>
        <RoundButton icon="magnifyingglass" label="Search" onPress={() => show('/search')} />
        {capabilities.chat ? <RoundButton icon="square.and.pencil" label="New chat" onPress={() => show(newChatRoute() as Href)} /> : null}
      </View>
    </View>
  )
}

function Symbol({ name, color }: { name: string; color: string }) {
  return (
    <View style={{ width: AVATAR, alignItems: 'center' }}>
      <Image alt="" source={`sf:${name}`} style={{ width: 21, height: 21 }} contentFit="contain" tintColor={color} />
    </View>
  )
}

function Heading({ children }: { children: string }) {
  const { theme } = useTheme()
  return <T accessibilityRole="header" style={{ color: theme.muted, fontSize: 13, fontFamily: 'GeistMedium', paddingHorizontal: 10, paddingTop: 16, paddingBottom: 6 }}>{children}</T>
}

function RoundButton({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  const { theme } = useTheme()
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? theme.surfaceSubtle : 'transparent' })}>
      <Symbol name={icon} color={theme.foreground} />
    </Pressable>
  )
}

function SidebarRow({ label, leading, trailing, note, unread = 0, selected, onPress }: {
  label: string
  leading: React.ReactNode
  trailing?: React.ReactNode
  /** Said in place of the unread count while an agent works. */
  note?: string
  unread?: number
  selected: boolean
  onPress: () => void
}) {
  const { theme } = useTheme()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[label, note, unread ? `${unread} unread` : ''].filter(Boolean).join(', ')}
      accessibilityState={{ selected }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 10, borderRadius: 10, borderCurve: 'continuous',
        backgroundColor: selected || pressed ? theme.surfaceSubtle : 'transparent',
      })}
    >
      {leading}
      <T numberOfLines={1} style={{ flex: 1, color: theme.foreground, fontSize: 16, fontFamily: selected || unread ? 'GeistMedium' : 'Geist' }}>{label}</T>
      {trailing ?? (note ? <T style={{ color: theme.muted, fontSize: 13 }}>{note}</T> : unread ? (
        <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.foreground }}>
          <T style={{ fontSize: 12, fontFamily: 'GeistSemibold', color: theme.background, fontVariant: ['tabular-nums'] }}>{unread >= 20 ? '20+' : unread}</T>
        </View>
      ) : null)}
    </Pressable>
  )
}
