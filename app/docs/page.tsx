import { redirect } from 'next/navigation'

import { getServerSideAuth } from '@/lib/server/auth'
import { DocsPageClient } from '@/components/docs/DocsPageClient'

function canAccessDocsPage(auth: Awaited<ReturnType<typeof getServerSideAuth>>): boolean {
  if (process.env.NODE_ENV !== 'production') {
    return true
  }

  if (!auth.isAuthenticated || !auth.user || !auth.workspace || !auth.membership) {
    return false
  }

  return auth.user.isAdmin || auth.membership.role === 'admin'
}

export default async function DocsPage() {
  const auth = await getServerSideAuth()

  if (!canAccessDocsPage(auth)) {
    redirect('/dashboard')
  }

  return <DocsPageClient />
}
