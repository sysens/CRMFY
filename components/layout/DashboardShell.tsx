'use client'

import { useState, useEffect } from 'react'
import { Sidebar, View } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { useRouter, usePathname } from 'next/navigation'
import { Toaster as SileoToaster } from 'sileo'
import { IntegrationStatusAlerts } from '@/components/IntegrationStatusAlerts'
import { RealtimeProvider } from '@/components/realtime-provider'
import { Toaster } from 'sonner'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'
import { useTheme } from 'next-themes'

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
}

export function DashboardShell({ children, user, workspace }: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [displayUser, setDisplayUser] = useState<AuthUser>(user)
  const router = useRouter()
  const pathname = usePathname()
  const { resolvedTheme } = useTheme()
  const currentPath = pathname ?? '/'

  useEffect(() => {
    setDisplayUser(user)
  }, [user])

  useEffect(() => {
    const onProfileUpdated = async () => {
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
  }, [])

  const getCurrentView = (): View => {
    const routePrefixes: Array<{ prefix: string; view: View }> = [
      { prefix: '/dashboard', view: 'desktop' },
      { prefix: '/deals', view: 'deals' },
      { prefix: '/leads', view: 'leads' },
      { prefix: '/inbox', view: 'inbox' },
      { prefix: '/tasks', view: 'tasks' },
      { prefix: '/contacts', view: 'contacts' },
      { prefix: '/university', view: 'universities' },
      { prefix: '/settings/universities', view: 'universities' },
      { prefix: '/settings', view: 'settings' },
      { prefix: '/administrator', view: 'administrator' },
      { prefix: '/analytics', view: 'analytics' },
    ]

    const match = routePrefixes.find(({ prefix }) => currentPath === prefix || currentPath.startsWith(prefix + '/'))
    return match ? match.view : 'desktop'
  }

  const getPageTitle = (view: View) => {
    switch (view) {
      case 'desktop': return 'Dashboard'
      case 'deals': return 'Deals'
      case 'leads': return 'Lidlar'
      case 'inbox': return 'Inbox'
      case 'tasks': return 'Tasks'
      case 'contacts': return 'Contacts'
      case 'universities': return 'Universitetlar'
      case 'settings': return 'Sozlamalar'
      case 'administrator': return 'System Admin'
      case 'analytics': return 'Analytics'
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
      universities: '/university',
      settings: '/settings',
      administrator: '/administrator',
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
          <SileoToaster
            position="top-center"
            offset={{ top: 20 }}
            theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
            options={{
              roundness: 12,
              fill: 'var(--card)',
            }}
          />
          <Toaster
            position="top-right"
            richColors
            theme={resolvedTheme === 'dark' ? 'dark' : 'light'}
            toastOptions={{
              classNames: {
                toast: 'border-border bg-card text-card-foreground',
                title: 'text-card-foreground',
                description: 'text-muted-foreground',
                actionButton: 'bg-primary text-primary-foreground',
                cancelButton: 'bg-muted text-muted-foreground',
              },
            }}
          />
          <div className="h-screen overflow-hidden bg-background text-foreground font-sans">
            <Sidebar 
              isOpen={sidebarOpen} 
              setIsOpen={setSidebarOpen} 
              currentView={currentView} 
              onNavigate={handleNavigate}
            />
            
            <div className="flex h-full flex-col lg:ml-16">
              <Header 
                onMenuClick={() => setSidebarOpen(true)} 
                title={getPageTitle(currentView)}
                userName={displayUser.name || displayUser.email}
              />
              
              <main className="flex-1 min-h-0 overflow-auto pb-4 pt-3 lg:pb-5 lg:pt-4">
                <ErrorBoundary>
                  {children}
                </ErrorBoundary>
              </main>
            </div>
          </div>
        </ConfirmProvider>
      </RealtimeProvider>
    )
}
