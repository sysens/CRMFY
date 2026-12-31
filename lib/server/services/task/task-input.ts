import { z } from "zod"

import type { AuthContext } from "@/lib/server/auth"
import { canAccessEntity, hasResourceActionForAuth } from "@/lib/server/permissions"
import { canAccessLead } from "@/lib/server/services/lead-access"
import { taskService } from "./task.service"

/** Yil qisqa yozilsa (26) `0026-12-30` keladi. Chegara 2000-yildan bir kun oldin: vaqt UTC'da yuboriladi */
export const taskDateTimeSchema = z
  .string()
  .datetime()
  .refine((value) => value >= "1999-12-31", "Sana noto'g'ri")

/** Chegaralar vazifa formasidagi bilan bir xil (components/tasks/utils/validation.ts) */
export const taskTitleSchema = z
  .string()
  .trim()
  .min(3, "Vazifa nomi kamida 3 ta belgidan iborat bo'lishi kerak")
  .max(200, "Vazifa nomi maksimal 200 ta belgidan iborat bo'lishi mumkin")

export const taskDescriptionSchema = z.string().trim().max(1000, "Tavsif maksimal 1000 ta belgidan iborat bo'lishi mumkin")

/** Nom yoki tavsif uzunligi mos kelmasa sababi aytiladi, qolgan xatolarda umumiy xabar */
export function taskInputErrorMessage(error: z.ZodError): string {
  const lengthIssue = error.issues.find(
    ({ code, path }) => (code === "too_small" || code === "too_big") && (path[0] === "title" || path[0] === "description")
  )
  return lengthIssue?.message ?? "So'rov ma'lumotlari noto'g'ri"
}

interface TaskLinks {
  contactId?: string | null
  dealId?: string | null
  leadId?: string | null
}

/**
 * Vazifa bog'lanadigan yozuvni xodim ko'ra olishi shart, aks holda vazifa orqali birovning
 * kontakti yoki bitimi ochilib qolardi. Ko'rinmaydigan yozuvga ham "topilmadi" deyiladi.
 */
export async function findTaskLinkError(auth: AuthContext, workspaceId: string, links: TaskLinks): Promise<string | null> {
  if (links.contactId) {
    const contact = await taskService.validateContact(links.contactId, workspaceId)
    const visible =
      contact &&
      (await hasResourceActionForAuth(auth, "contacts", "view")) &&
      (await canAccessEntity(auth, contact, "contacts:view_all"))
    if (!visible) return "Kontakt topilmadi"
  }

  if (links.dealId) {
    const deal = await taskService.validateDeal(links.dealId, workspaceId)
    const visible =
      deal &&
      (await hasResourceActionForAuth(auth, "deals", "view")) &&
      (await canAccessEntity(auth, deal, "deals:view_all"))
    if (!visible) return "Bitim topilmadi"
  }

  if (links.leadId) {
    const lead = await taskService.validateLead(links.leadId, workspaceId)
    const visible =
      lead && (await hasResourceActionForAuth(auth, "leads", "view")) && (await canAccessLead(auth, lead, "leads:view_all"))
    if (!visible) return "Lid topilmadi"
  }

  return null
}
