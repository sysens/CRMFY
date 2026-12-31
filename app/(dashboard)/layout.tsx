import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { cookies, headers } from 'next/headers'
import { Providers } from '@/components/Providers'
import { DashboardShell } from '@/components/layout/DashboardShell'
import { getPageTitle } from '@/components/layout/page-titles'
import { SESSION_COOKIE_NAME, getAuthBySessionId } from '@/lib/server/auth'
import { extractRequestContext } from '@/lib/server/auth/request-context'
import { redirectToLogin } from './_lib/dashboard-permissions'

export async function generateMetadata(): Promise<Metadata> {
  // proxy.ts bu sarlavhani har so'rovga qo'yadi: menyu orqali o'tilganda ham yorliq nomi yangilanadi
  const [path] = ((await headers()).get('x-return-url') ?? '').split('?')

  return {
    title: getPageTitle(path),
    robots: {
      index: false,
      follow: false,
    },
  }
}

async function getAuthData() {
  const cookieStore = await cookies()
  const requestHeaders = await headers()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  
  if (!sessionId) {
    return null
  }

  const auth = await getAuthBySessionId(
    sessionId,
    extractRequestContext({ headers: requestHeaders })
  )

  if (!auth) {
    return null
  }

  return {
    user: {
      id: auth.user.id,
      email: auth.user.email,
      name: auth.user.name,
    },
    workspace: auth.workspace ? {
      id: auth.workspace.id,
      name: auth.workspace.name,
    } : null,
  }
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const auth = await getAuthData()
  
  if (!auth) {
    // Cookie faqat Route Handler yoki Server Action'da o'zgartiriladi; shu yerda faqat redirect
    redirectToLogin(await headers())
  }

  if (!auth.workspace) {
    redirect('/onboarding/workspace')
  }

  return (
    <Providers>
      <DashboardShell
        user={auth.user}
        workspace={auth.workspace}
        // Bu cookie'ni SidebarProvider yozadi (components/animate-ui/components/radix/sidebar.tsx)
        defaultSidebarOpen={(await cookies()).get('sidebar_state')?.value === 'true'}
      >
        {children}
      </DashboardShell>
    </Providers>
  )
}
