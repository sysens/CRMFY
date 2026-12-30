'use client'

import { useState, useEffect } from 'react'
import useSWR from 'swr'
import { Sidebar, View } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { useRouter, usePathname } from 'next/navigation'
import { IntegrationStatusAlerts } from '@/components/IntegrationStatusAlerts'
import { RealtimeProvider } from '@/components/realtime-provider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'
import { AuthenticatedShapeGridBackground } from '@/components/layout/AuthenticatedShapeGridBackground'
import {
  SidebarInset,
  SidebarProvider,
} from '@/components/animate-ui/components/radix/sidebar'
import { subscribeToWorkspaceSwitch } from '@/lib/client/storage-sync'
import { cn } from '@/lib/utils'

interface AuthUser {
  id: string
  email: string
  name: string | null
}

interface AuthWorkspace {
  id: string
  name: string
}

interface DashboardShellProps {
  children: React.ReactNode
  user: AuthUser
  workspace: AuthWorkspace
  defaultSidebarOpen: boolean
}

interface DashboardAppearanceResponse {
  user?: {
    dashboardConfig?: {
      backgroundImageUrl?: string | null
    } | null
  }
}

async function dashboardAppearanceFetcher(url: string): Promise<DashboardAppearanceResponse> {
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Dashboard appearance not loaded')
  }

  return (await res.json()) as DashboardAppearanceResponse
}

export function DashboardShell({ children, user, workspace, defaultSidebarOpen }: DashboardShellProps) {
  const [displayUser, setDisplayUser] = useState<AuthUser>(user)
  const router = useRouter()
  const pathname = usePathname()
  const currentPath = pathname ?? '/'
  const { data: appearanceData, mutate: mutateAppearance } = useSWR<DashboardAppearanceResponse>(
    '/api/me',
    dashboardAppearanceFetcher,
    { revalidateOnFocus: false }
  )
  const hasDashboardBackground =
    Boolean(appearanceData?.user?.dashboardConfig?.backgroundImageUrl?.trim())

  const [prevUser, setPrevUser] = useState(user)
  if (user !== prevUser) {
    setPrevUser(user)
    setDisplayUser(user)
  }

  useEffect(() => subscribeToWorkspaceSwitch(() => window.location.assign('/dashboard')), [])

  useEffect(() => {
    const onProfileUpdated = async () => {
      void mutateAppearance()

      try {
        const res = await fetch('/api/me', { cache: 'no-store', credentials: 'include' })
        if (res.ok) {
          const data = await res.json()
          if (data?.user) setDisplayUser(data.user)
        }
      } catch {
        // ignore
      }
    }
    window.addEventListener('crm:profile-updated', onProfileUpdated)
    return () => window.removeEventListener('crm:profile-updated', onProfileUpdated)
  }, [mutateAppearance])

  const getCurrentView = (): View => {
    const routePrefixes: Array<{ prefix: string; view: View }> = [
      { prefix: '/dashboard', view: 'desktop' },
      { prefix: '/deals', view: 'deals' },
      { prefix: '/leads', view: 'leads' },
      { prefix: '/inbox', view: 'inbox' },
      { prefix: '/tasks', view: 'tasks' },
      { prefix: '/contacts', view: 'contacts' },
      { prefix: '/applications', view: 'applications' },
      { prefix: '/presence', view: 'presence' },
      { prefix: '/university', view: 'universities' },
      { prefix: '/settings/universities', view: 'universities' },
      { prefix: '/settings', view: 'settings' },
      { prefix: '/admin/webhooks', view: 'webhooks' },
      { prefix: '/admin/trash', view: 'trash' },
      { prefix: '/admin/audit', view: 'audit' },
      { prefix: '/admin/students', view: 'students' },
      { prefix: '/admin', view: 'admin' },
      { prefix: '/administrator', view: 'administrator' },
      { prefix: '/analytics', view: 'analytics' },
    ]

    const match = routePrefixes.find(({ prefix }) => currentPath === prefix || currentPath.startsWith(prefix + '/'))
    return match ? match.view : 'desktop'
  }

  const getPageTitle = (view: View) => {
    switch (view) {
      case 'desktop': return 'Dashboard'
      case 'deals': return 'Bitimlar'
      case 'leads': return 'Lidlar'
      case 'inbox': return 'Xabarlar'
      case 'tasks': return 'Vazifalar'
      case 'contacts': return 'Mijozlar'
      case 'applications': return 'Hujjatlar'
      case 'students': return 'Talabalar'
      case 'presence': return 'Ish vaqti tarixi'
      case 'universities': return 'Universitetlar'
      case 'settings': return 'Sozlamalar'
      case 'admin': return 'Admin panel'
      case 'administrator': return 'Tizim admini'
      case 'webhooks': return 'Webhook loglari'
      case 'trash': return 'Savatcha'
      case 'audit': return 'Audit logi'
      case 'analytics': return 'Analitika'
      default: return 'Dashboard'
    }
  }

  const handleNavigate = (view: View) => {
    const routes: Record<View, string> = {
      desktop: '/dashboard',
      deals: '/deals',
      leads: '/leads',
      inbox: '/inbox',
      tasks: '/tasks',
      contacts: '/contacts',
      applications: '/applications',
      students: '/admin/students',
      presence: '/presence/history',
      universities: '/university',
      settings: '/settings',
      admin: '/admin',
      administrator: '/administrator',
      webhooks: '/admin/webhooks',
      analytics: '/analytics',
      trash: '/admin/trash',
      audit: '/admin/audit',
    }
    router.push(routes[view])
  }

  const currentView = getCurrentView()

return (
      <RealtimeProvider workspaceId={workspace.id} userId={user.id}>
        <ConfirmProvider>
          <IntegrationStatusAlerts />
          <SidebarProvider defaultOpen={defaultSidebarOpen}>
            <div className="relative isolate flex h-screen w-full overflow-hidden bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50 font-sans">
              <AuthenticatedShapeGridBackground />
              <Sidebar
                currentView={currentView}
                onNavigate={handleNavigate}
              />

              <SidebarInset
                className={cn(
                  "relative z-10 h-full min-w-0",
                  hasDashboardBackground
                    ? "bg-transparent dark:bg-transparent"
                    : "bg-neutral-50 dark:bg-neutral-950"
                )}
              >
              <Header 
                title={getPageTitle(currentView)}
                userName={displayUser.name || displayUser.email}
              />
              
              <main className="flex-1 min-h-0 overflow-auto p-1.5">
                <ErrorBoundary>
                  {children}
                </ErrorBoundary>
              </main>
              </SidebarInset>
            </div>
          </SidebarProvider>
        </ConfirmProvider>
      </RealtimeProvider>
    )
}
