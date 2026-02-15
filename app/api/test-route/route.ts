import { NextResponse } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function disabledInProduction(): NextResponse | null {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }
  return null
}

export async function GET() {
  const disabled = disabledInProduction()
  if (disabled) return disabled

  return NextResponse.json({ 
    message: 'Test route works!',
    timestamp: new Date().toISOString(),
  })
}

export async function POST() {
  const disabled = disabledInProduction()
  if (disabled) return disabled

  return NextResponse.json({ 
    message: 'POST method works!',
    timestamp: new Date().toISOString(),
  })
}
