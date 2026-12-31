'use client'

import React, { useCallback, useEffect, useMemo, useRef } from 'react'
import Image from 'next/image'
import useSWR, { mutate as globalMutate } from 'swr'
import {
  Briefcase,
  DollarSign,
  GraduationCap,
  History,
  LayoutDashboard,
  ListTodo,
  MessageSquare,
  PieChart,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  Webhook,
  Zap,
  type LucideIcon,
} from 'lucide-react'

import {
  Sidebar as RadixSidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/animate-ui/components/radix/sidebar'
import { cn } from '@/lib/utils'
import { usePusher } from '@/lib/client/use-pusher'
import type { ConversationUpdatedEvent, MessageReceivedEvent } from '@/lib/types/pusher'
import { isModuleEnabled, type WorkspaceSettingsDto } from '@/lib/shared/workspace-modules'

const meFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

const unreadFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

const permissionsFetcher = (url: string) =>
  fetch(url, { credentials: 'include', cache: 'no-store' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

export type View =
  | 'desktop'
  | 'deals'
  | 'leads'
  | 'inbox'
  | 'tasks'
  | 'contacts'
  | 'applications'
  | 'students'
  | 'presence'
  | 'universities'
  | 'settings'
  | 'admin'
  | 'administrator'
  | 'webhooks'
  | 'trash'
  | 'audit'
  | 'analytics'

interface SidebarProps {
  currentView: View
  onNavigate: (view: View) => void
}

interface SidebarMeResponse {
  user?: {
    id?: string
    email?: string | null
    isAdmin?: boolean
    name?: string | null
  }
  workspace?: {
    id?: string
    name?: string | null
  }
  membership?: {
    role?: 'admin' | 'custom'
  }
  workspaceSettings?: WorkspaceSettingsDto | null
}

interface MenuItem {
  icon: LucideIcon
  label: string
  id: View
  badge?: number
}

type PermissionMatrix = Record<string, Record<string, boolean>>

interface SidebarPermissionsResponse {
  permissions?: PermissionMatrix
}

const EMPTY_PERMISSION_MATRIX: PermissionMatrix = {}
const UNREAD_KEY = '/api/inbox/unread-count'
const ME_KEY = '/api/me'
const PERMISSIONS_KEY = '/api/me/permissions'
// Har bir message.received uchun unread-count so'ralmasin: trailing debounce + max kutish.
export const UNREAD_REFRESH_DEBOUNCE_MS = 1500
const UNREAD_REFRESH_MAX_WAIT_MS = 5000
/** Pusher sozlanmagan, uzilgan yoki hodisa yo'qolgan bo'lsa ham belgi shu oraliqda yangilanadi */
const UNREAD_POLL_MS = 60_000

export function shouldRefreshUnreadCount(event: ConversationUpdatedEvent): boolean {
  return (
    typeof event.unreadCount === 'number' ||
    event.archivedAt !== undefined ||
    event.blockedAt !== undefined ||
    event.deletedAt !== undefined
  )
}

/** Menyu va sarlavhadagi belgi bitta kesh yozuvini ko'rsatadi; uni realtime hodisalar bilan Sidebar yangilaydi. */
export function useInboxUnread() {
  const { data } = useSWR<SidebarPermissionsResponse>(PERMISSIONS_KEY, permissionsFetcher, { revalidateOnFocus: false })
  // Xabarlar huquqi yo'q rol uchun so'rov faqat 403 qaytaradi
  return useSWR<{ totalUnread?: number }>(data?.permissions?.inbox?.view ? UNREAD_KEY : null, unreadFetcher, {
    revalidateOnFocus: false,
    refreshInterval: UNREAD_POLL_MS,
  })
}

export function Sidebar({ currentView, onNavigate }: SidebarProps) {
  const { setOpenMobile, isMobile } = useSidebar()
  const { data: meData } = useSWR<SidebarMeResponse>(ME_KEY, meFetcher, { revalidateOnFocus: false })
  const { data: unreadData, mutate: mutateUnread } = useInboxUnread()
  const { data: permissionsData } = useSWR<SidebarPermissionsResponse>(
    PERMISSIONS_KEY,
    permissionsFetcher,
    // Butun menyu shu javobga bog'liq — xato bo'lsa SWR qayta so'raydi
    { revalidateOnFocus: false }
  )

  const isAdmin = !!meData?.user?.isAdmin
  const isMembershipAdmin = meData?.membership?.role === 'admin'
  const isWorkspaceAdmin = isAdmin || isMembershipAdmin
  const workspaceId = meData?.workspace?.id ?? null
  const inboxUnread = unreadData?.totalUnread ?? 0
  const permissions = permissionsData?.permissions ?? EMPTY_PERMISSION_MATRIX
  const canSubscribeWorkspaceInbox = isWorkspaceAdmin || Boolean(permissions.inbox?.view_all)
  const educationEnabled = isModuleEnabled(meData?.workspaceSettings?.enabledModules, 'education')

  const can = useCallback(
    (resource: string, action = 'view') =>
      isWorkspaceAdmin || Boolean(permissions[resource]?.[action]),
    [isWorkspaceAdmin, permissions]
  )

  const handleUnreadUpdate = useCallback((data: { totalUnread?: number }) => {
    if (typeof data.totalUnread === 'number') {
      globalMutate(UNREAD_KEY, { totalUnread: data.totalUnread }, false)
    }
  }, [])

  const unreadRefreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const unreadRefreshFirstRequestedAtRef = useRef<number | null>(null)

  const scheduleUnreadRefresh = useCallback(() => {
    const now = Date.now()
    if (unreadRefreshFirstRequestedAtRef.current === null) {
      unreadRefreshFirstRequestedAtRef.current = now
    }
    const waitedMs = now - unreadRefreshFirstRequestedAtRef.current
    const delayMs = Math.max(0, Math.min(UNREAD_REFRESH_DEBOUNCE_MS, UNREAD_REFRESH_MAX_WAIT_MS - waitedMs))

    if (unreadRefreshTimerRef.current) {
      clearTimeout(unreadRefreshTimerRef.current)
    }
    unreadRefreshTimerRef.current = setTimeout(() => {
      unreadRefreshTimerRef.current = null
      unreadRefreshFirstRequestedAtRef.current = null
      void mutateUnread()
    }, delayMs)
  }, [mutateUnread])

  useEffect(() => {
    return () => {
      if (unreadRefreshTimerRef.current) {
        clearTimeout(unreadRefreshTimerRef.current)
        unreadRefreshTimerRef.current = null
      }
    }
  }, [])

  const handleMessageReceived = useCallback((_event: MessageReceivedEvent) => {
    scheduleUnreadRefresh()
  }, [scheduleUnreadRefresh])

  const handleConversationUpdate = useCallback(
    (event: ConversationUpdatedEvent) => {
      if (shouldRefreshUnreadCount(event)) {
        scheduleUnreadRefresh()
      }
    },
    [scheduleUnreadRefresh]
  )

  usePusher({
    workspaceId,
    userId: meData?.user?.id ?? null,
    onNotification: handleUnreadUpdate,
    onMessage: handleMessageReceived,
    onConversationUpdate: handleConversationUpdate,
    enabled: !!workspaceId,
    workspaceScopesEnabled: canSubscribeWorkspaceInbox,
  })

  const menuItems = useMemo<MenuItem[]>(() => {
    const items: MenuItem[] = [{ icon: LayoutDashboard, label: 'Ish stoli', id: 'desktop' }]

    if (can('leads')) items.push({ icon: Zap, label: 'Lidlar', id: 'leads' })
    if (can('deals')) items.push({ icon: DollarSign, label: 'Bitimlar', id: 'deals' })
    if (educationEnabled && can('applications')) items.push({ icon: Briefcase, label: 'Hujjatlar', id: 'applications' })
    // Talabalar — Hujjatlar tagida, faqat workspace admin uchun
    if (educationEnabled && isWorkspaceAdmin) items.push({ icon: GraduationCap, label: 'Talabalar', id: 'students' })
    if (can('contacts')) items.push({ icon: Users, label: 'Mijozlar', id: 'contacts' })
    if (can('inbox')) items.push({ icon: MessageSquare, label: 'Xabarlar', id: 'inbox', badge: inboxUnread })
    if (can('tasks')) items.push({ icon: ListTodo, label: 'Vazifalar', id: 'tasks' })
    if (can('analytics')) items.push({ icon: PieChart, label: 'Analitika', id: 'analytics' })
    if (can('members')) items.push({ icon: History, label: 'Ish vaqti', id: 'presence' })
    if (educationEnabled && can('universities')) items.push({ icon: GraduationCap, label: 'Universitetlar', id: 'universities' })
    if (workspaceId) items.push({ icon: Settings, label: 'Sozlamalar', id: 'settings' })

    // Savatcha va audit API'lari faqat a'zolik rolini tekshiradi (platforma admini ham rad etiladi)
    if (isMembershipAdmin) {
      items.push({ icon: ShieldCheck, label: 'Admin panel', id: 'admin' })
      items.push({ icon: Trash2, label: 'Savatcha', id: 'trash' })
      items.push({ icon: History, label: 'Audit jurnali', id: 'audit' })
    }
    // Webhook jurnali API'si workspace:manage (settings:edit) huquqini tekshiradi
    if (isMembershipAdmin || permissions.settings?.edit) {
      items.push({ icon: Webhook, label: 'Webhook jurnali', id: 'webhooks' })
    }

    if (isAdmin) items.push({ icon: ShieldCheck, label: 'Tizim admini', id: 'administrator' })

    return items
  }, [can, educationEnabled, inboxUnread, isAdmin, isMembershipAdmin, isWorkspaceAdmin, permissions, workspaceId])

  const workspaceName = meData?.workspace?.name?.trim() || 'CRMFY'

  const navigate = (view: View) => {
    onNavigate(view)
    if (isMobile) setOpenMobile(false)
  }

  return (
    <RadixSidebar
      animateOnHover
      className="z-40 border-sidebar-border/80 backdrop-blur-[28px] backdrop-saturate-200 bg-white dark:bg-transparent"
      collapsible="icon"
    >
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" tooltip="Ish stoli" onClick={() => navigate('desktop')}>
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg text-sidebar-primary-foreground ring-1 ring-sidebar-border/80">
                <Image src="/logo.png" alt="CRMFY" width={22} height={22} className="rounded-full" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">{workspaceName}</span>
                <span className="truncate text-xs text-sidebar-foreground/70">CRM workspace</span>
              </div>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Navigatsiya</SidebarGroupLabel>
          <SidebarMenu>
            {menuItems.map((item) => {
              const Icon = item.icon
              const isActive = item.id === currentView

              return (
                <SidebarMenuItem key={item.id}>
                  <SidebarMenuButton
                    isActive={isActive}
                    onClick={() => navigate(item.id)}
                    tooltip={item.label}
                  >
                    <Icon />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                  {item.badge && item.badge > 0 ? (
                    <SidebarMenuBadge
                      className={cn(
                        isActive && 'text-sidebar-accent-foreground',
                        // Yig'ilgan panelda ham o'qilmagan xabarlar soni ikonka ustida ko'rinadi
                        'group-data-[collapsible=icon]:flex group-data-[collapsible=icon]:-top-1! group-data-[collapsible=icon]:-right-1 group-data-[collapsible=icon]:h-4 group-data-[collapsible=icon]:min-w-4 group-data-[collapsible=icon]:rounded-full group-data-[collapsible=icon]:bg-primary group-data-[collapsible=icon]:text-[10px] group-data-[collapsible=icon]:text-primary-foreground!'
                      )}
                    >
                      {item.badge > 99 ? '99+' : item.badge}
                    </SidebarMenuBadge>
                  ) : null}
                </SidebarMenuItem>
              )
            })}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarRail />
    </RadixSidebar>
  )
}
