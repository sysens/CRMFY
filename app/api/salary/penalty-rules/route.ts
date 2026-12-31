import { NextRequest } from "next/server"
import { z } from "zod"

import { withAuth, type AuthenticatedContext } from "@/lib/server/api-handler"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { badRequest, forbidden, jsonSuccess, handleApiError } from "@/lib/server/responses"
import { getPenaltyRules, upsertPenaltyRule } from "@/lib/server/services/salary.service"

export const dynamic = "force-dynamic"

export const GET = withAuth(async (_req: NextRequest, auth: AuthenticatedContext) => {
  try {
    const rules = await getPenaltyRules(auth.workspace.id)
    return jsonSuccess({ rules })
  } catch (err) {
    return handleApiError(err, "salary.penalty_rules.list")
  }
})

const upsertSchema = z.object({
  // salary-tasks.ts faqat shu kodlarni qo'llaydi; boshqasi hech qachon ishlamaydigan, o'chirib bo'lmaydigan qoida bo'lib qolardi
  code: z.string().trim().max(64).regex(/^(LATE_\w+|ABSENT|EARLY_LEAVE)$/, "Noma'lum shtraf qoidasi"),
  label: z.string().trim().min(1, "Tavsifni kiriting").max(255, "Tavsif juda uzun"),
  amountCents: z.number("Shtraf summasini kiriting").int("Shtraf summasi noto'g'ri").min(0, "Shtraf summasi manfiy bo'lishi mumkin emas"),
  thresholdMinutes: z
    .number()
    .int("Daqiqa butun son bo'lishi kerak")
    .min(0, "Daqiqa manfiy bo'lishi mumkin emas")
    .max(1440, "Daqiqa 1440 dan oshmasin")
    .nullable()
    .optional(),
  enabled: z.boolean().optional().default(true),
}).refine(
  // Chegarasiz kechikish qoidasini salary-tasks.ts tashlab ketadi: u "Yoqilgan" ko'rinib, hech qachon qo'llanmasdi
  (rule) => !rule.enabled || !rule.code.startsWith("LATE_") || rule.thresholdMinutes != null,
  { message: "Kechikish chegarasini daqiqada kiriting yoki \"Yoqilgan\" belgisini o'chiring", path: ["thresholdMinutes"] }
)

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  try {
    if (!(await hasPermissionForAuth(auth, "workspace:manage"))) {
      return forbidden("Shtraflarni faqat workspace administratori o'zgartirishi mumkin")
    }

    const parsed = upsertSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0].message, parsed.error.flatten())
    }

    const rule = await upsertPenaltyRule({
      workspaceId: auth.workspace.id,
      code: parsed.data.code,
      label: parsed.data.label,
      amountCents: parsed.data.amountCents,
      thresholdMinutes: parsed.data.thresholdMinutes ?? null,
      enabled: parsed.data.enabled,
    })

    return jsonSuccess({ rule })
  } catch (err) {
    return handleApiError(err, "salary.penalty_rules.upsert")
  }
})
