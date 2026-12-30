/**
 * Webform sozlamalari API'si uchun umumiy yordamchilar.
 * Webhook secret hech qachon ro'yxat/detal javoblarida qaytarilmaydi — faqat `hasWebhookSecret`.
 * Ochiq secret faqat settings:edit huquqi bilan alohida endpoint'dan olinadi.
 */

import type { NextRequest } from "next/server"
import { z } from "zod"

import type { AuthContext } from "@/lib/server/auth"
import { getAppUrlBase } from "@/lib/server/app-url"
import { hasResourceActionForAuth } from "@/lib/server/permissions"
import { normalizeSuccessRedirectUrl } from "@/lib/server/webforms/webhook-auth"

export const webformFieldSchema = z.object({
  key: z.string().trim().min(1, "Maydon kalitini kiriting").max(64, "Maydon kaliti 64 belgidan oshmasin"),
  label: z.string().max(200, "Maydon nomi 200 belgidan oshmasin"),
  type: z.enum(["text", "email", "phone", "textarea"]),
  required: z.boolean().optional(),
})

/** Bo'sh satr → null; absolute http(s) URL bo'lmasa validatsiya xatosi. */
export const successRedirectUrlSchema = z
  .union([z.string().max(2048, "Muvaffaqiyat sahifasi manzili juda uzun"), z.null()])
  .transform((value, ctx) => {
    const normalized = normalizeSuccessRedirectUrl(value)
    if (normalized === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Muvaffaqiyat sahifasi to'liq URL bo'lishi kerak (https://...)",
      })
      return z.NEVER
    }
    return normalized
  })

export type WebformSettingsPermissions = {
  canView: boolean
  canEdit: boolean
}

export async function getWebformSettingsPermissions(auth: AuthContext): Promise<WebformSettingsPermissions> {
  const [canView, canEdit] = await Promise.all([
    hasResourceActionForAuth(auth, "settings", "view"),
    hasResourceActionForAuth(auth, "settings", "edit"),
  ])
  // edit huquqi bor foydalanuvchi ko'ra ham oladi
  return { canView: canView || canEdit, canEdit }
}

/** Javobdan `webhookSecret` ni olib tashlaydi va `hasWebhookSecret` qo'shadi. */
export function toWebformResponse<T extends { webhookSecret?: string | null }>(
  webform: T
): Omit<T, "webhookSecret"> & { hasWebhookSecret: boolean } {
  const { webhookSecret, ...rest } = webform
  return { ...rest, hasWebhookSecret: Boolean(webhookSecret) }
}

export function generateWebformWebhookUrl(req: NextRequest, webformId: string): string {
  const appUrl = getAppUrlBase() || req.nextUrl.origin
  return `${appUrl.replace(/\/+$/, "")}/api/public/webforms/${webformId}/webhook`
}
