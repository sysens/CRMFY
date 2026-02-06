import { NextResponse } from "next/server"

export const dynamic = "force-dynamic"

// Railway cron yoki tashqi ping: har 10 daqiqada /api/cron/keep-alive chaqirish tavsiya etiladi
export async function GET() {
  const telegramServiceUrl = process.env.TELEGRAM_SERVICE_URL
  
  if (!telegramServiceUrl) {
    return NextResponse.json({ skipped: true, reason: "No service URL" })
  }

  try {
    const response = await fetch(`${telegramServiceUrl}/health`, {
      signal: AbortSignal.timeout(5000),
    })
    
    const data = await response.json()
    
    return NextResponse.json({ 
      success: true, 
      service: data,
      timestamp: new Date().toISOString(),
    })
  } catch (error) {
    return NextResponse.json({ 
      success: false, 
      error: error instanceof Error ? error.message : "Unknown error",
    }, { status: 500 })
  }
}
