import { NextRequest, NextResponse } from "next/server"
import { processTaskReminders } from "@/lib/server/tasks"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const now = new Date()
  const sentCount = await processTaskReminders()

  return NextResponse.json({ 
    success: true, 
    remindedTasks: sentCount,
    timestamp: now.toISOString() 
  })
}
