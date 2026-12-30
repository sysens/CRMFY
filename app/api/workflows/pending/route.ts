import { NextRequest } from "next/server"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { jsonSuccess } from "@/lib/server/responses"
import { workflowService } from "@/lib/server/services/workflow"
import { getWorkflowActor } from "../_helpers"

/**
 * Joriy foydalanuvchining javobini kutayotgan approval va formalar.
 * `workflows:view` talab qilinmaydi: hal qiluvchi oddiy xodim bo'lishi mumkin,
 * ro'yxatni servis faqat u hal qila oladiganlari bilan cheklaydi.
 */
export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  const items = await workflowService.listPendingForActor(auth.workspace.id, getWorkflowActor(auth))
  return jsonSuccess({ items })
})
