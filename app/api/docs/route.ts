import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from '@/lib/server/auth'
import { openApiSpec } from '@/lib/swagger/openapi-spec'

function canAccessApiDocs(auth: Awaited<ReturnType<typeof getAuth>>): boolean {
  if (!auth || !auth.workspace || !auth.membership) {
    return false
  }

  return auth.user.isAdmin || auth.membership.role === 'admin'
}

/**
 * GET /api/docs
 * OpenAPI specification JSON qaytaradi
 */
export async function GET(req: NextRequest) {
  const auth = await getAuth(req, { applyWorkspaceScope: false })
  if (!canAccessApiDocs(auth)) {
    return NextResponse.json({ error: auth ? 'Forbidden' : 'Unauthorized' }, { status: auth ? 403 : 401 })
  }

  return NextResponse.json(openApiSpec, {
    headers: {
      'Content-Type': 'application/json',
    },
  })
}
