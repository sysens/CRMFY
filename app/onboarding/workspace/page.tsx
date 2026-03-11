import { redirect } from 'next/navigation'
import { cookies, headers } from 'next/headers'
import { prisma } from '@/lib/server/db'
import { SESSION_COOKIE_NAME, getAuthBySessionId } from '@/lib/server/auth'
import { extractRequestContext } from '@/lib/server/auth/request-context'
import WorkspaceForm from './WorkspaceForm'

export default async function OnboardingWorkspacePage() {
  const cookieStore = await cookies()
  const requestHeaders = await headers()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionId) {
    redirect('/login')
  }

  const auth = await getAuthBySessionId(
    sessionId,
    extractRequestContext({ headers: requestHeaders })
  )

  if (!auth) {
    redirect('/login')
  }

  const existingMembership = await prisma.workspaceMember.findFirst({
    where: { userId: auth.user.id },
    include: { workspace: true }
  })

  if (existingMembership?.workspace) {
    redirect('/dashboard')
  }

  return <WorkspaceForm />
}
