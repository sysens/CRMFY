'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import useSWR, { mutate as globalMutate } from 'swr'
import {
  DollarSign,
  GraduationCap,
  History,
  LayoutDashboard,
  MessageSquare,
  PieChart,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  Zap,
  ListTodo,
  Webhook,
} from 'lucide-react'
import Image from 'next/image'

import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { usePusher } from '@/lib/client/use-pusher'
import type { ConversationUpdatedEvent, MessageReceivedEvent } from '@/lib/types/pusher'

const meFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

const unreadFetcher = (url: string) =>
  fetch(url, { credentials: 'include' }).then((res) =>
    res.ok ? res.json() : Promise.reject(new Error('Not ok'))
  )

export type View =
  | 'desktop'
  | 'deals'
  | 'leads'
  | 'inbox'
  | 'tasks'
  | 'contacts'
  | 'universities'
  | 'settings'
  | 'admin'
  | 'administrator'
  | 'webhooks'
  | 'trash'
  | 'audit'
  | 'analytics'

interface SidebarProps {
  isOpen: boolean
  setIsOpen: (v: boolean) => void
  currentView: View
  onNavigate: (view: View) => void
}

interface SidebarMeResponse {
  user?: {
    id?: string
    isAdmin?: boolean
  }
  workspace?: {
    id?: string
  }
  membership?: {
    role?: 'admin' | 'custom'
  }
}

interface MenuItem {
  icon: React.ElementType
  label: string
  id?: View
  badge?: number
}

const UNREAD_KEY = '/api/inbox/unread-count'
const ME_KEY = '/api/me'

export function shouldRefreshUnreadCount(event: ConversationUpdatedEvent): boolean {
  return (
    typeof event.unreadCount === "number" ||
    event.archivedAt !== undefined ||
    event.blockedAt !== undefined ||
    event.deletedAt !== undefined
  )
}

function SidebarNav({
  items,
  currentView,
  onNavigate,
  compact,
}: {
  items: MenuItem[]
  currentView: View
  onNavigate: (view: View) => void
  compact: boolean
}) {
  return (
    <ScrollArea className="h-full">
      <nav className={cn('flex flex-col gap-1', compact ? 'items-center' : 'pr-1')}>
        {items.map((item) => {
          const isActive = item.id === currentView
          const isSystemAdmin = item.id === 'administrator'
          const Icon = item.icon

          const button = (
            <Button
              type="button"
              variant={isActive ? 'secondary' : 'ghost'}
              size={compact ? 'icon' : 'default'}
              className={cn(
                'relative rounded-md transition-all duration-200',
                compact
                  ? 'size-9'
                  : 'h-8 w-full justify-start gap-2 px-2.5 text-sm font-medium',
                isActive &&
                  'bg-sidebar-primary text-sidebar-primary-foreground hover:bg-sidebar-primary/90 hover:text-sidebar-primary-foreground shadow-sm',
                !isActive &&
                  'text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                isSystemAdmin &&
                  !isActive &&
                  'text-amber-600 hover:bg-amber-500/10 hover:text-amber-700 dark:text-amber-400 dark:hover:bg-amber-400/10 dark:hover:text-amber-300'
              )}
              onClick={() => {
                if (item.id) {
                  onNavigate(item.id)
                }
              }}
            >
              <Icon className="size-4" />
              {!compact ? <span className="truncate">{item.label}</span> : null}
              {item.badge !== undefined && item.badge > 0 ? (
                <span
                  className={cn(
                    'absolute inline-flex min-w-4 items-center justify-center rounded-full bg-primary px-1 py-0 text-[10px] font-semibold text-primary-foreground',
                    compact ? 'right-0 top-0' : 'right-1.5'
                  )}
                >
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              ) : null}
            </Button>
          )

          if (!compact) {
            return <div key={item.label}>{button}</div>
          }

          return (
            <Tooltip key={item.label}>
              <TooltipTrigger asChild>{button}</TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                {item.label}
              </TooltipContent>
            </Tooltip>
          )
        })}
      </nav>
    </ScrollArea>
  )
}

export function Sidebar({
  isOpen,
  setIsOpen,
  currentView,
  onNavigate,
}: SidebarProps) {
  const [isMobile, setIsMobile] = useState(false)

  const { data: meData } = useSWR<SidebarMeResponse>(
    ME_KEY,
    meFetcher,
    { revalidateOnFocus: false }
  )
  const { data: unreadData, mutate: mutateUnread } = useSWR<{ totalUnread?: number }>(
    UNREAD_KEY,
    unreadFetcher,
    { revalidateOnFocus: false }
  )

  const isAdmin = !!meData?.user?.isAdmin
  const isWorkspaceAdmin = isAdmin || meData?.membership?.role === 'admin'
  const workspaceId = meData?.workspace?.id ?? null
  const inboxUnread = unreadData?.totalUnread ?? 0

  const handleUnreadUpdate = useCallback((data: { totalUnread?: number }) => {
    if (typeof data.totalUnread === 'number') {
      globalMutate(UNREAD_KEY, { totalUnread: data.totalUnread }, false)
    }
  }, [])

  const handleMessageReceived = useCallback((_event: MessageReceivedEvent) => {
    void mutateUnread()
  }, [mutateUnread])

  const handleConversationUpdate = useCallback(
    (event: ConversationUpdatedEvent) => {
      if (shouldRefreshUnreadCount(event)) {
        void mutateUnread()
      }
    },
    [mutateUnread]
  )

  usePusher({
    workspaceId,
    userId: meData?.user?.id ?? null,
    onNotification: handleUnreadUpdate,
    onMessage: handleMessageReceived,
    onConversationUpdate: handleConversationUpdate,
    enabled: !!workspaceId,
  })

  useEffect(() => {
    const updateIsMobile = () => setIsMobile(window.innerWidth < 1024)
    updateIsMobile()
    window.addEventListener('resize', updateIsMobile)
    return () => window.removeEventListener('resize', updateIsMobile)
  }, [])

  useEffect(() => {
    const onUnreadChanged = () => void mutateUnread()
    window.addEventListener('inbox:unread-changed', onUnreadChanged)
    return () => window.removeEventListener('inbox:unread-changed', onUnreadChanged)
  }, [mutateUnread])

  const menuItems = useMemo<MenuItem[]>(() => {
    const baseItems: MenuItem[] = [
      { icon: LayoutDashboard, label: 'Ish stoli', id: 'desktop' },
      { icon: DollarSign, label: 'Bitimlar', id: 'deals' },
      { icon: Zap, label: 'Talabalar', id: 'leads' },
      { icon: Users, label: 'Kontaktlar', id: 'contacts' },
      { icon: MessageSquare, label: 'Xabarlar', id: 'inbox', badge: inboxUnread },
      { icon: ListTodo, label: 'Vazifalar', id: 'tasks' },
      { icon: PieChart, label: 'Analitika', id: 'analytics' },
      { icon: GraduationCap, label: 'Universitetlar', id: 'universities' },
      { icon: Settings, label: 'Sozlamalar', id: 'settings' },
    ]

    if (isWorkspaceAdmin) {
      baseItems.push({ icon: ShieldCheck, label: 'Admin panel', id: 'admin' })
      baseItems.push({ icon: Trash2, label: 'Savatcha', id: 'trash' })
      baseItems.push({ icon: History, label: 'Audit logi', id: 'audit' })
      baseItems.push({ icon: Webhook, label: 'Webhook loglari', id: 'webhooks' })
    }

    if (isAdmin) {
      baseItems.push({ icon: ShieldCheck, label: 'Tizim admini', id: 'administrator' })
    }

    return baseItems
  }, [inboxUnread, isAdmin, isWorkspaceAdmin])

  return (
    <TooltipProvider delayDuration={100}>
      <aside className="fixed inset-y-0 left-0 z-30 hidden px-1.5 border-r border-sidebar-border bg-sidebar lg:flex lg:flex-col">
        <div className="flex h-14 items-center justify-center border-b border-sidebar-border">
          <div className="flex size-9 items-center justify-center rounded-md bg-sidebar-accent ring-1 ring-border/70">
            <Image src="/logo.png" alt="CRMFY" width={22} height={22} className="rounded-full" />
          </div>
        </div>
        <div className="min-h-0 flex-1 py-2">
          <SidebarNav items={menuItems} currentView={currentView} onNavigate={onNavigate} compact />
        </div>
      </aside>

      <Sheet open={isMobile ? isOpen : false} onOpenChange={setIsOpen}>
        <SheetContent
          side="left"
          className="w-[272px] border-sidebar-border bg-sidebar px-0 text-sidebar-foreground sm:max-w-[272px]"
        >
          <SheetHeader className="border-b border-sidebar-border px-4 pb-3 text-left">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-md bg-sidebar-accent ring-1 ring-border/70">
                <Image src="/logo.png" alt="CRMFY" width={22} height={22} className="rounded-full" />
              </div>
              <div>
                <SheetTitle className="text-sm">CRMFY</SheetTitle>
                <SheetDescription className="text-[11px]">
                  Navigatsiya
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>
          <div className="min-h-0 flex-1 py-2">
            <SidebarNav
              items={menuItems}
              currentView={currentView}
              onNavigate={(view) => {
                onNavigate(view)
                setIsOpen(false)
              }}
              compact={false}
            />
          </div>
        </SheetContent>
      </Sheet>
    </TooltipProvider>
  )
}
