import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { prisma } from '@/lib/server/db'
import { SESSION_COOKIE_NAME } from '@/lib/server/auth'
import WorkspaceForm from './WorkspaceForm'

export default async function OnboardingWorkspacePage() {
  const cookieStore = await cookies()
  const sessionId = cookieStore.get(SESSION_COOKIE_NAME)?.value

  if (!sessionId) {
    redirect('/login')
  }

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { user: true }
  })

  if (!session || session.expiresAt < new Date()) {
    redirect('/login')
  }

  const existingMembership = await prisma.workspaceMember.findFirst({
    where: { userId: session.userId },
    include: { workspace: true }
  })

  if (existingMembership?.workspace) {
    redirect('/dashboard')
  }

  return <WorkspaceForm />
}
