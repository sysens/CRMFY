import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { generateWeeklySummary } from "@/lib/server/reports"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { logger } from "@/lib/server/logger"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const workspaces = await prisma.workspace.findMany()

    for (const workspace of workspaces) {
      await generateWeeklySummary(workspace.id)
    }

    return NextResponse.json({ success: true, workspacesProcessed: workspaces.length })
  } catch (error) {
    logger.error({ err: error }, "Cron weekly reports error")
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
