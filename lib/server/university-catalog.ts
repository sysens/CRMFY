import { z, type ZodError, type ZodIssue } from "zod"

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { SUPPORTED_CURRENCIES } from "@/lib/shared/workspace-modules"

/** Program.tuitionFee ustuni int4 — kattaroq son bazaga yozilmaydi */
export const tuitionFeeSchema = z.number().int().min(0).max(2_147_483_647).optional().nullable()

/** `javascript:` kabi sxemalar ham URL hisoblanadi, shuning uchun faqat http(s) qabul qilinadi */
export const catalogUrlSchema = z.url({ protocol: /^https?$/ }).optional().nullable()

export const UNSUPPORTED_CURRENCY_MESSAGE = `Bu valyuta qo'llab-quvvatlanmaydi. Ruxsat etilganlari: ${SUPPORTED_CURRENCIES.join(", ")}`

type CatalogScope = { universityId: string } | { facultyId: string } | { programId: { in: string[] } }

/**
 * O'chirishga to'sqinlik qiladigan yozuvlar haqida xabar, ular bo'lmasa null.
 * Kontakt/Lid/Bitim tashqi kalitlari RESTRICT, shuning uchun axlat qutisidagilar ham sanaladi.
 */
export async function getCatalogInUseMessage(
  db: Pick<TransactionClient, "application" | "contact" | "lead" | "deal">,
  workspaceId: string,
  subject: string,
  scope: CatalogScope
): Promise<string | null> {
  // Universitet bilan birga uning fakultet va dasturlari ham o'chadi
  const where =
    "universityId" in scope
      ? { workspaceId, OR: [scope, { faculty: scope }, { program: scope }] }
      : { workspaceId, ...scope }

  const [applications, contacts, leads, deals] = await Promise.all([
    "facultyId" in scope ? 0 : db.application.count({ where: { workspaceId, ...scope } }),
    db.contact.count({ where }),
    db.lead.count({ where }),
    db.deal.count({ where }),
  ])

  const references = [
    { count: applications, label: "ariza" },
    { count: contacts, label: "kontakt" },
    { count: leads, label: "lid" },
    { count: deals, label: "bitim" },
  ]
    .filter(({ count }) => count > 0)
    .map(({ count, label }) => `${count} ta ${label}`)
    .join(", ")

  return references
    ? `${subject} o'chirib bo'lmaydi: unga ${references} bog'langan (savatchadagilar ham hisoblanadi)`
    : null
}

const FIELD_LABELS: Record<string, string> = {
  brochurePdfFileName: "PDF fayl nomi",
  brochurePdfSizeBytes: "PDF hajmi",
  brochurePdfUrl: "PDF havolasi",
  city: "Shahar",
  country: "Mamlakat",
  currency: "Valyuta",
  customFields: "Qo'shimcha maydonlar",
  degree: "Daraja",
  degrees: "Darajalar",
  description: "Tavsif",
  durationYears: "Davomiyligi (yil)",
  facultyId: "Fakultet",
  facultyName: "Fakultet nomi",
  language: "Til",
  logoUrl: "Logotip",
  name: "Nomi",
  requirements: "Talablar",
  tuitionFee: "To'lov",
  website: "Veb-sayt",
}

const LIST_ITEM_LABELS: Record<string, string> = {
  faculties: "fakultet",
  programs: "dastur",
}

function describeRule(issue: ZodIssue): string {
  if (issue.code === "too_small") {
    if (issue.origin === "string") return Number(issue.minimum) > 1 ? `kamida ${issue.minimum} ta belgi kiriting` : "maydonni to'ldiring"
    if (issue.origin === "array") return `kamida ${issue.minimum} ta tanlang`
    return `${issue.minimum} dan kam bo'lmasin`
  }
  if (issue.code === "too_big") {
    if (issue.origin === "string") return `${issue.maximum} ta belgidan oshmasin`
    if (issue.origin === "array") return `${issue.maximum} tadan oshmasin`
    return `${issue.maximum} dan oshmasin`
  }
  if (issue.code === "invalid_type" && issue.expected === "int") return "butun son kiriting"
  if (issue.code === "invalid_format" && issue.format === "url") {
    return "to'liq havola kiriting (masalan, https://example.com)"
  }
  return "qiymat noto'g'ri"
}

/** Birinchi xatoni maydon nomi bilan tushuntiradi: "2-dastur, Nomi: kamida 2 ta belgi kiriting" */
export function describeCatalogValidationError(error: ZodError): string {
  let issue: ZodIssue | undefined = error.issues[0]
  if (issue?.code === "invalid_union") {
    const { path } = issue
    const nested = issue.errors.flat()
    const cause = nested.find((candidate) => candidate.code !== "invalid_type") ?? nested[0]
    // Ichki xato yo'li union maydoniga nisbatan beriladi
    issue = cause && { ...cause, path: [...path, ...cause.path] }
  }
  if (!issue || issue.path.length === 0) return "So'rov ma'lumotlari noto'g'ri"

  const [root, index] = issue.path
  const itemLabel = typeof index === "number" ? LIST_ITEM_LABELS[String(root)] : undefined
  const field = issue.path.findLast((part): part is string => typeof part === "string" && part in FIELD_LABELS)
  const label = [itemLabel ? `${Number(index) + 1}-${itemLabel}` : null, field === undefined ? null : FIELD_LABELS[field]]
    .filter(Boolean)
    .join(", ")

  return label ? `${label}: ${describeRule(issue)}` : "So'rov ma'lumotlari noto'g'ri"
}
