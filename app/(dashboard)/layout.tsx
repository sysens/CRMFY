import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { DashboardShell } from '@/components/layout/DashboardShell'
import { SESSION_COOKIE_NAME } from '@/lib/server/auth'
import { getRedisSession } from '@/lib/server/auth/redis-session'

async function getAuthData() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value
  
  if (!sessionId) {
    return null
  }

  const cached = await getRedisSession(sessionId)
  
  if (!cached) {
    return null
  }

  return {
    user: {
      id: cached.user.id,
      email: cached.user.email,
      name: cached.user.name,
    },
    workspace: cached.workspace ? {
      id: cached.workspace.id,
      name: cached.workspace.name,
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
    // Eski/amalga oshmagan sessiya cookie'sini o'chirish – keyingi safar redirect loop bo'lmasligi uchun
    const cookieStore = await cookies()
    cookieStore.delete(SESSION_COOKIE_NAME)
    redirect('/login')
  }

  if (!auth.workspace) {
    redirect('/onboarding/workspace')
  }

  return (
    <DashboardShell user={auth.user} workspace={auth.workspace}>
      {children}
    </DashboardShell>
  )
}
