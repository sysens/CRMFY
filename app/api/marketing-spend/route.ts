/**
 * Marketing Spend CRUD API
 * GET – List spends with filtering; POST – Create new spend entry
 */
import { NextRequest } from "next/server"
import { z } from "zod"
import { withAuth, AuthenticatedContext } from "@/lib/server/api-handler"
import { bumpDashboardCacheVersion } from "@/lib/server/cache"
import { prisma } from "@/lib/server/db"
import { hasPermissionForAuth } from "@/lib/server/permissions"
import { forbidden, jsonSuccess, badRequest } from "@/lib/server/responses"
import { isSameCurrency } from "@/lib/server/services/analytics/deal-outcome"
import { getWorkspaceDefaultCurrency } from "@/lib/server/services/analytics/workspace-time-zone"
import { isSupportedCurrencyInput, normalizeCurrencyForStorage } from "@/lib/currency"

export const dynamic = "force-dynamic"

/** `amountCents` ustuni DOUBLE PRECISION — 2^53 gacha butun sonlar aniq saqlanadi. */
const MAX_AMOUNT_CENTS = Number.MAX_SAFE_INTEGER

const createSchema = z
  .object({
    utmSource: z.string().trim().min(1, "Manba (utmSource) majburiy").max(255),
    amountCents: z
      .number({ invalid_type_error: "Summa son bo'lishi kerak" })
      .int("Summa butun son (tiyin/sentlarda) bo'lishi kerak")
      .min(0, "Summa manfiy bo'lishi mumkin emas")
      .max(MAX_AMOUNT_CENTS, "Summa juda katta"),
    currency: z
      .string()
      .trim()
      .max(10)
      .refine((value) => isSupportedCurrencyInput(value), "Valyuta qo'llab-quvvatlanmaydi")
      .optional(),
    periodStart: z.string().datetime({ message: "Boshlanish sanasi noto'g'ri formatda" }),
    periodEnd: z.string().datetime({ message: "Tugash sanasi noto'g'ri formatda" }),
  })
  .refine((data) => new Date(data.periodEnd).getTime() >= new Date(data.periodStart).getTime(), {
    message: "Tugash sanasi boshlanish sanasidan oldin bo'lishi mumkin emas",
    path: ["periodEnd"],
  })

export const GET = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) return forbidden("Ruxsat yo'q")
  const url = new URL(req.url)
  const workspaceId = auth.workspace.id
  const utmSource = url.searchParams.get("utmSource")?.trim().slice(0, 255) || undefined

  const [spends, totals, currency] = await Promise.all([
    prisma.marketingSpend.findMany({ where: { workspaceId, ...(utmSource ? { utmSource } : {}) }, orderBy: { createdAt: "desc" }, take: 50 }),
    prisma.marketingSpend.groupBy({ by: ["utmSource", "currency"], where: { workspaceId }, _sum: { amountCents: true }, _count: true }),
    getWorkspaceDefaultCurrency(workspaceId),
  ])

  // Summalar faqat workspace asosiy valyutasida jamlanadi; boshqa valyutadagi
  // yozuvlar soni alohida qaytariladi (turli valyutalarni qo'shib bo'lmaydi).
  const breakdownBySource = new Map<string, { source: string; amount: number; count: number }>()
  let totalSpendCents = 0
  let otherCurrencySpendCount = 0
  for (const row of totals) {
    if (!isSameCurrency(row.currency, currency)) {
      otherCurrencySpendCount += row._count
      continue
    }
    const amountCents = row._sum.amountCents ?? 0
    totalSpendCents += amountCents
    const source = row.utmSource ?? "?"
    const existing = breakdownBySource.get(source) ?? { source, amount: 0, count: 0 }
    existing.amount += amountCents / 100
    existing.count += row._count
    breakdownBySource.set(source, existing)
  }

  const sourceBreakdown = [...breakdownBySource.values()].sort((a, b) => b.amount - a.amount)

  return jsonSuccess({
    spends,
    totalSpend: totalSpendCents / 100,
    sourceBreakdown,
    currency,
    otherCurrencySpendCount,
  })
})

export const POST = withAuth(async (req: NextRequest, auth: AuthenticatedContext) => {
  if (!(await hasPermissionForAuth(auth, "workspace:manage"))) return forbidden("Ruxsat yo'q")
  const parsed = createSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest("Ma'lumotlar noto'g'ri", parsed.error.flatten())

  const workspaceId = auth.workspace.id
  const currency = parsed.data.currency
    ? normalizeCurrencyForStorage(parsed.data.currency)
    : await getWorkspaceDefaultCurrency(workspaceId)

  const spend = await prisma.marketingSpend.create({
    data: {
      workspaceId,
      utmSource: parsed.data.utmSource,
      amountCents: parsed.data.amountCents,
      currency,
      periodStart: new Date(parsed.data.periodStart),
      periodEnd: new Date(parsed.data.periodEnd),
    },
  })

  // ROI analitikasi keshi yangi xarajatni darhol hisobga olishi uchun.
  await bumpDashboardCacheVersion(workspaceId)

  return jsonSuccess({ spend })
})
