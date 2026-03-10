import { NextRequest, NextResponse } from 'next/server'
import { getAuth } from '@/lib/server/auth'
import { openApiSpec } from '@/lib/swagger/openapi-spec'

/**
 * GET /api/docs
 * OpenAPI specification JSON qaytaradi
 */
export async function GET(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  return NextResponse.json(openApiSpec, {
    headers: {
      'Content-Type': 'application/json',
    },
  })
}
