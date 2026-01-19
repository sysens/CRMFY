import { NextRequest, NextResponse } from 'next/server'
import { generateCsrfToken, setCsrfCookie } from '@/lib/server/csrf'
import { checkRateLimit, getIP } from '@/lib/server/rate-limit'

export async function GET(req: NextRequest) {
  const ip = getIP(req)
  const rateLimitResult = await checkRateLimit(`csrf:${ip}`, 10, 60)
  if (!rateLimitResult.success) {
    return NextResponse.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Retry-After': '60' } }
    )
  }

  const token = generateCsrfToken()
  await setCsrfCookie(token)
  
  return NextResponse.json({ csrfToken: token })
}
