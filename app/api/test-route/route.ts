import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json({ 
    message: 'Test route works!',
    timestamp: new Date().toISOString(),
    env: {
      hasDatabase: !!process.env.DATABASE_URL,
      hasRedis: !!process.env.UPSTASH_REDIS_REST_URL,
      hasSession: !!process.env.SESSION_SECRET,
      nodeEnv: process.env.NODE_ENV,
    }
  })
}

export async function POST() {
  return NextResponse.json({ 
    message: 'POST method works!',
    timestamp: new Date().toISOString(),
  })
}
