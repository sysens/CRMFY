import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { jsonSuccess, handleApiError } from "@/lib/server/responses"
import { getSalarySnapshot } from "@/lib/server/services/salary.service"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const snapshot = await getSalarySnapshot({
      workspaceId: auth.workspace.id,
      userId: auth.user.id,
    })
    return jsonSuccess(snapshot)
  } catch (err) {
    return handleApiError(err, "salary.me")
  }
})
