import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, handleApiError, jsonSuccess, notFound } from "@/lib/server/responses"
import { deleteSalaryConfig, listSalaryConfigs, upsertSalaryConfig } from "@/lib/server/services/salary.service"

export const dynamic = "force-dynamic"

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

const upsertSchema = z
  .object({
    userId: z.string().trim().min(1).max(64),
    baseMonthlyCents: z.number().int().positive().max(1_000_000_000_000),
    workStartTime: timeSchema,
    workEndTime: timeSchema,
    workDays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  })
  // shortcut: faqat kunduzgi smena, tungi smena kerak bo'lsa ish kuni chegarasi ham qayta ko'riladi
  .refine((data) => data.workStartTime < data.workEndTime, {
    path: ["workEndTime"],
    message: "Ish tugash vaqti boshlanish vaqtidan keyin bo'lishi kerak",
  })

/** Oyliklar maxfiy: ro'yxat ham, o'zgartirish ham faqat workspace:manage huquqi bilan. */
async function ensureManager(auth: AuthenticatedContext) {
  return (await hasPermissionForAuth(auth, "workspace:manage"))
    ? null
    : forbidden("Oyliklarni faqat workspace administratori boshqarishi mumkin")
}

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const blocked = await ensureManager(auth)
    if (blocked) return blocked

    return jsonSuccess({ members: await listSalaryConfigs(auth.workspace.id) })
  } catch (err) {
    return handleApiError(err, "salary.configs.list")
  }
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const blocked = await ensureManager(auth)
    if (blocked) return blocked

    const parsed = upsertSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest("Oylik ma'lumotlari noto'g'ri", parsed.error.flatten())
    }

    const config = await upsertSalaryConfig({ workspaceId: auth.workspace.id, ...parsed.data })
    if (!config) return notFound("Xodim ushbu workspace a'zosi emas")

    return jsonSuccess({ config })
  } catch (err) {
    return handleApiError(err, "salary.configs.upsert")
  }
})

export const DELETE = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const blocked = await ensureManager(auth)
    if (blocked) return blocked

    const userId = req.nextUrl.searchParams.get("userId")
    if (!userId) return badRequest("Xodim ko'rsatilmagan")
    if (!(await deleteSalaryConfig(auth.workspace.id, userId))) return notFound("Oylik sozlamasi topilmadi")

    return jsonSuccess({ success: true })
  } catch (err) {
    return handleApiError(err, "salary.configs.delete")
  }
})
