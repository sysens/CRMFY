import { redirect } from 'next/navigation'

import { getServerSideAuth } from '@/lib/server/auth'
import { DocsPageClient } from '@/components/docs/DocsPageClient'

function canAccessDocsPage(auth: Awaited<ReturnType<typeof getServerSideAuth>>): boolean {
  if (!auth.isAuthenticated || !auth.user || !auth.workspace || !auth.membership) {
    return false
  }

  return auth.user.isAdmin || auth.membership.role === 'admin'
}

export default async function DocsPage() {
  const auth = await getServerSideAuth()

  if (!canAccessDocsPage(auth)) {
    redirect(auth.isAuthenticated ? '/dashboard' : '/login')
  }

  return <DocsPageClient />
}
