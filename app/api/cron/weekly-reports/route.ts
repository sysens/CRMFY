import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { generateBatchWeeklySummaries } from "@/lib/server/reports"
import { verifyCronAuth } from "@/lib/server/cron-auth"
import { logger } from "@/lib/server/logger"

export async function GET(req: NextRequest) {
  const authError = verifyCronAuth(req)
  if (authError) return authError

  try {
    const workspaces = await prisma.workspace.findMany({
      select: { id: true },
    })

    const workspaceIds = workspaces.map(w => w.id)
    
    await generateBatchWeeklySummaries(workspaceIds)

    return NextResponse.json({ success: true, workspacesProcessed: workspaces.length })
  } catch (error) {
    logger.error({ err: error }, "Cron weekly reports error")
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
