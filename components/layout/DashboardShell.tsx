'use client'

import { useState, useEffect } from 'react'
import useSWR from 'swr'
import { Sidebar, View } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { getPageTitle, getViewForPath } from '@/components/layout/page-titles'
import { useRouter, usePathname } from 'next/navigation'
import { WifiOff } from 'lucide-react'
import { toast } from 'sonner'
import { IntegrationStatusAlerts } from '@/components/IntegrationStatusAlerts'
import { RealtimeProvider } from '@/components/realtime-provider'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'
import { AuthenticatedShapeGridBackground } from '@/components/layout/AuthenticatedShapeGridBackground'
import {
  SidebarInset,
  SidebarProvider,
} from '@/components/animate-ui/components/radix/sidebar'
import { useOnlineStatus } from '@/hooks/use-online-status'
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
  const { isOnline } = useOnlineStatus()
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

  const handleNavigate = (view: View) => {
    // Aloqasiz o'tishda Next to'liq sahifa yuklashga o'tadi va ilova o'rnida brauzerning xato sahifasi qoladi
    if (!isOnline) {
      toast.error("Internet aloqasi yo'q. Aloqa tiklangach qayta urinib ko'ring.")
      return
    }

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

return (
      <RealtimeProvider workspaceId={workspace.id} userId={user.id}>
        <ConfirmProvider>
          <IntegrationStatusAlerts />
          <SidebarProvider defaultOpen={defaultSidebarOpen}>
            <div className="relative isolate flex h-screen w-full overflow-hidden bg-neutral-50 dark:bg-neutral-950 text-neutral-950 dark:text-neutral-50 font-sans">
              <AuthenticatedShapeGridBackground />
              <Sidebar
                currentView={getViewForPath(currentPath)}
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
                title={getPageTitle(currentPath)}
                userName={displayUser.name || displayUser.email}
              />
              
              {!isOnline ? (
                <div
                  role="alert"
                  className="flex items-center gap-2 border-b border-yellow-200 bg-yellow-50 px-4 py-2 text-sm text-yellow-800 dark:border-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-200"
                >
                  <WifiOff size={16} aria-hidden="true" />
                  Internet aloqasi yo&apos;q. Aloqa tiklanguncha o&apos;zgarishlar saqlanmaydi.
                </div>
              ) : null}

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
