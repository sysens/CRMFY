import { NextRequest, NextResponse } from "next/server"

import { getAuth } from "@/lib/server/auth"
import { prisma } from "@/lib/server/db"

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const { id } = await params
  const url = new URL(req.url)
  const page = Math.max(1, parseInt(url.searchParams.get("page") || "1", 10))
  const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") || "20", 10)))

  const webform = await prisma.webform.findFirst({
    where: { id, workspaceId: auth.workspace.id },
  })

  if (!webform) {
    return NextResponse.json({ error: "Webform not found" }, { status: 404 })
  }

  const [submissions, total] = await Promise.all([
    prisma.webformSubmission.findMany({
      where: { webformId: id, workspaceId: auth.workspace.id },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.webformSubmission.count({
      where: { webformId: id, workspaceId: auth.workspace.id },
    }),
  ])

  return NextResponse.json({
    submissions,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  })
}
