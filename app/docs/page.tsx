import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'

import { redirectToLogin } from '@/app/(dashboard)/_lib/dashboard-permissions'
import { DocsPageClient } from '@/components/docs/DocsPageClient'
import { SESSION_COOKIE_NAME, getAuthBySessionId } from '@/lib/server/auth'
import { extractRequestContext } from '@/lib/server/auth/request-context'

export default async function DocsPage() {
  const requestHeaders = await headers()
  const sessionId = (await cookies()).get(SESSION_COOKIE_NAME)?.value
  const auth = sessionId
    ? await getAuthBySessionId(sessionId, extractRequestContext({ headers: requestHeaders }))
    : null

  if (!auth) {
    redirectToLogin(requestHeaders)
  }

  if (!auth.workspace || !auth.membership || (!auth.user.isAdmin && auth.membership.role !== 'admin')) {
    redirect('/dashboard')
  }

  return <DocsPageClient />
}
