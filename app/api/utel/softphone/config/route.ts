import { NextRequest, NextResponse } from "next/server"

import { createHandler } from "@/lib/server/api-utils"
import { getUtelSoftphoneConfig } from "@/lib/server/utel/softphone"

export const GET = createHandler<object>(async (_req: NextRequest, { auth }) => {
  const data = await getUtelSoftphoneConfig({
    workspaceId: auth.workspace!.id,
    userId: auth.user.id,
  })

  return NextResponse.json(
    { data },
    { headers: { "Cache-Control": "no-store" } },
  )
})
