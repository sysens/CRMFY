'use client'

import { useState } from 'react'
import { Sidebar, View } from '@/components/layout/Sidebar'
import { Header } from '@/components/layout/Header'
import { useRouter, usePathname } from 'next/navigation'
import { RealtimeProvider } from '@/components/realtime-provider'
import { Toaster } from 'sonner'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'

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
  const router = useRouter()
  const pathname = usePathname()

  const getCurrentView = (): View => {
    const routePrefixes: Array<{ prefix: string; view: View }> = [
      { prefix: '/dashboard', view: 'desktop' },
      { prefix: '/deals', view: 'deals' },
      { prefix: '/leads', view: 'leads' },
      { prefix: '/inbox', view: 'inbox' },
      { prefix: '/tasks', view: 'tasks' },
      { prefix: '/lists', view: 'lists' },
      { prefix: '/contacts', view: 'contacts' },
      { prefix: '/settings', view: 'settings' },
      { prefix: '/administrator', view: 'administrator' },
      { prefix: '/analytics', view: 'analytics' },
    ]

    const match = routePrefixes.find(({ prefix }) => pathname === prefix || pathname.startsWith(prefix + '/'))
    return match ? match.view : 'desktop'
  }

  const getPageTitle = (view: View) => {
    switch (view) {
      case 'desktop': return 'Dashboard'
      case 'deals': return 'Deals'
      case 'leads': return 'Lidlar'
      case 'inbox': return 'Inbox'
      case 'tasks': return 'Tasks'
      case 'lists': return 'Lists'
      case 'contacts': return 'Contacts'
      case 'settings': return 'Settings'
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
      lists: '/lists',
      contacts: '/contacts',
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
      <RealtimeProvider workspaceId={workspace.id}>
        <ConfirmProvider>
          <Toaster position="top-right" richColors />
          <div className="h-screen overflow-hidden bg-background text-foreground font-sans">
            <Sidebar 
              isOpen={sidebarOpen} 
              setIsOpen={setSidebarOpen} 
              currentView={currentView} 
              onNavigate={handleNavigate}
            />
            
            <div className="lg:ml-14 h-full flex flex-col">
              <Header 
                onMenuClick={() => setSidebarOpen(true)} 
                title={getPageTitle(currentView)}
                userName={user.name || user.email}
              />
              
              <main className="flex-1 min-h-0 p-4 lg:p-6 overflow-auto">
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
