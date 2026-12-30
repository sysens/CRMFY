import { NextRequest, NextResponse } from "next/server"
import { processApproachingDeadlines } from "@/lib/server/services/deadline-monitor.service"
import { processTaskReminders } from "@/lib/server/tasks"
import { verifyCronAuth } from "@/lib/server/cron-auth"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  const now = new Date()
  const sentCount = await processTaskReminders()
  const approachingDeadlines = await processApproachingDeadlines(now)

  return NextResponse.json({ 
    success: true, 
    remindedTasks: sentCount,
    approachingDeadlines,
    timestamp: now.toISOString() 
  })
}
