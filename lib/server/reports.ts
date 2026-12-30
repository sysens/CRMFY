import { jsPDF } from "jspdf";
import { Resend } from "resend";

import { formatCurrencyValue } from "@/lib/currency";
import { prisma } from "./db";
import { hasResendConfig } from "./email";
import { logger } from "./logger";
import { redis } from "./redis";
import { buildWonDealWhere, isSameCurrency } from "./services/analytics/deal-outcome";
import { addZonedDays, startOfZonedWeek, zonedDayKey } from "./services/analytics/time-zone";
import { getWorkspaceDefaultCurrency, getWorkspaceTimeZone } from "./services/analytics/workspace-time-zone";

export interface WeeklySummaryData {
  workspaceId: string
  workspaceName: string
  newDeals: number
  wonDeals: number
  wonValueCents: number
  /** `wonDeals` ichida bor, lekin valyutasi boshqa bo'lgani uchun summaga kirmagan bitimlar */
  otherCurrencyDeals: number
  currency: string
  newMessages: number
  startDate: Date
  endDate: Date
}

interface WorkspaceAdminEmailRow {
  user: {
    id: string
    email: string | null
    name: string | null
  } | null
}

interface EmailRecipient {
  email: string
  name: string | null
  lockKey: string
}

/** Bir hafta + zaxira: takroriy cron ishga tushishlari xabarni qayta yubormaydi */
const WEEKLY_REPORT_LOCK_TTL_SECONDS = 8 * 24 * 60 * 60

/** Har bir administrator uchun alohida: bittasiga yetib bormasa, qayta ishga tushirish faqat unga yuboradi */
function weeklyReportLockKey(workspaceId: string, weekKey: string, userId: string): string {
  return `reports:weekly:${workspaceId}:${weekKey}:${userId}`
}

/** Workspace timezone'idagi oldingi to'liq hafta (dushanba 00:00 — keyingi dushanba 00:00) */
export function resolvePreviousWeek(now: Date, timeZone: string): { start: Date; end: Date; weekKey: string } {
  const thisWeekStart = startOfZonedWeek(now, timeZone)
  const start = addZonedDays(thisWeekStart, -7, timeZone)
  return { start, end: thisWeekStart, weekKey: zonedDayKey(start, timeZone) }
}

async function collectWeeklySummary(
  workspace: { id: string; name: string },
  period: { start: Date; end: Date },
  currency: string
): Promise<WeeklySummaryData> {
  const range = { gte: period.start, lt: period.end }

  const [newDeals, wonRows, newMessages] = await Promise.all([
    prisma.deal.count({
      where: {
        workspaceId: workspace.id,
        deletedAt: null,
        createdAt: range,
      },
    }),
    // Yutilgan bitimlar: faqat shu haftada yopilganlar (o'chirilganlarsiz)
    prisma.deal.groupBy({
      by: ["currency"],
      where: {
        workspaceId: workspace.id,
        deletedAt: null,
        closedAt: range,
        AND: [buildWonDealWhere()],
      },
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    prisma.message.count({
      where: {
        workspaceId: workspace.id,
        deletedAt: null,
        createdAt: range,
      },
    }),
  ]);

  let wonDeals = 0
  let wonValueCents = 0
  let otherCurrencyDeals = 0
  for (const row of wonRows) {
    wonDeals += row._count._all
    if (isSameCurrency(row.currency, currency)) {
      wonValueCents += row._sum.valueCents ?? 0
    } else {
      otherCurrencyDeals += row._count._all
    }
  }

  return {
    workspaceId: workspace.id,
    workspaceName: workspace.name,
    newDeals,
    wonDeals,
    wonValueCents,
    otherCurrencyDeals,
    currency,
    newMessages,
    startDate: period.start,
    endDate: period.end,
  }
}

function formatPeriodLabel(summary: WeeklySummaryData, timeZone: string): string {
  const lastDay = addZonedDays(summary.endDate, -1, timeZone)
  return `${zonedDayKey(summary.startDate, timeZone)} - ${zonedDayKey(lastDay, timeZone)}`
}

/** Kirill (rus, o'zbek, qozoq, qirg'iz, tojik) va turkcha ı — NFKD bilan lotinga aylanmaydigan harflar */
const PDF_LATIN_LETTERS: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "yo", ж: "j", з: "z", и: "i", й: "y", к: "k", л: "l",
  м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "x", ц: "ts", ч: "ch", ш: "sh",
  щ: "sh", ъ: "'", ы: "i", ь: "", э: "e", ю: "yu", я: "ya", ў: "o'", қ: "q", ғ: "g'", ҳ: "h",
  ә: "a", ң: "ng", ө: "o", ұ: "u", ү: "u", һ: "h", і: "i", ӣ: "i", ӯ: "u", ҷ: "j", ı: "i",
}

/**
 * PDF standart shrifti faqat WinAnsi belgilarini biladi: bitta begona harf butun qatorni buzadi,
 * shuning uchun matn lotinga o'giriladi.
 * shortcut: lotin va kirilldan boshqa yozuv "?" bo'lib chiqadi, kerak bo'lsa Unicode TTF shrift ulansin.
 */
function toPdfText(value: string): string {
  return value
    .normalize("NFC")
    .replace(/[‘’ʻʼ]/g, "'")
    .replace(/[^\x20-\x7E\xA0-\xFF€–—“”„]/gu, (char) => {
      const lower = char.toLowerCase()
      const latin = PDF_LATIN_LETTERS[lower]
      if (latin !== undefined) return char === lower ? latin : latin.charAt(0).toUpperCase() + latin.slice(1)
      const base = char.normalize("NFKD").replace(/\p{M}/gu, "")
      return /^[\x20-\x7E]+$/.test(base) ? base : "?"
    })
}

function buildWeeklyReportPdf(summary: WeeklySummaryData, timeZone: string): Buffer {
  const doc = new jsPDF();
  const wonValue = formatCurrencyValue(summary.wonValueCents / 100, summary.currency, { maximumFractionDigits: 0 })

  doc.setFontSize(20);
  // 170 mm: A4 kengligi (210) minus ikki tomondan 20 mm hoshiya
  const titleLines: string[] = doc.splitTextToSize(toPdfText(`Haftalik hisobot: ${summary.workspaceName}`), 170)
  doc.text(titleLines, 20, 20);
  const titleEnd = 20 + (titleLines.length - 1) * 9

  doc.setFontSize(12);
  doc.text(toPdfText(`Davr: ${formatPeriodLabel(summary, timeZone)} (${timeZone})`), 20, titleEnd + 10);

  const lines = [
    `Yangi bitimlar: ${summary.newDeals}`,
    `Yutilgan bitimlar: ${summary.wonDeals}`,
    `Yutilgan bitimlar summasi (${summary.currency}): ${wonValue}`,
    ...(summary.otherCurrencyDeals > 0
      ? [`Boshqa valyutada: ${summary.otherCurrencyDeals} ta bitim (summaga kirmagan)`]
      : []),
    `Qayta ishlangan xabarlar: ${summary.newMessages}`,
  ]
  lines.forEach((line, index) => doc.text(toPdfText(line), 20, titleEnd + 30 + index * 10))

  return Buffer.from(doc.output("arraybuffer"));
}

let cachedResend: Resend | null = null

function getResendClient(): Resend | null {
  if (cachedResend) return cachedResend
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) return null
  cachedResend = new Resend(apiKey)
  return cachedResend
}

/**
 * PDF ilovasi bilan yuborish. lib/server/email.ts dagi sendEmail hozircha
 * attachment'larni qo'llab-quvvatlamaydi, shuning uchun Resend to'g'ridan-to'g'ri ishlatiladi
 * (xuddi shu RESEND_API_KEY / RESEND_FROM sozlamalari).
 */
async function sendReportEmail(input: {
  to: string
  subject: string
  text: string
  attachment: { filename: string; content: Buffer }
}): Promise<boolean> {
  const from = process.env.RESEND_FROM
  const client = getResendClient()
  if (!from || !client) return false

  try {
    const { error } = await client.emails.send({
      from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      attachments: [{ filename: input.attachment.filename, content: input.attachment.content }],
    })
    if (error) {
      logger.warn({ err: error.message, to: input.to }, "[reports] weekly report email failed")
      return false
    }
    return true
  } catch (error) {
    logger.warn({ err: error, to: input.to }, "[reports] weekly report email failed")
    return false
  }
}

async function acquireWeeklyLock(key: string): Promise<boolean> {
  try {
    const acquired = await redis.set(key, "1", { ex: WEEKLY_REPORT_LOCK_TTL_SECONDS, nx: true })
    return Boolean(acquired)
  } catch (error) {
    // Idempotentlikni kafolatlab bo'lmasa — takroriy xabar yubormaslik uchun o'tkazib yuboramiz
    logger.warn({ err: error, key }, "[reports] weekly report lock unavailable, skipping")
    return false
  }
}

async function releaseWeeklyLock(key: string): Promise<void> {
  try {
    await redis.del(key)
  } catch (error) {
    logger.warn({ err: error, key }, "[reports] failed to release weekly report lock")
  }
}

export async function generateWeeklySummary(workspaceId: string, now: Date = new Date()) {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
    select: { id: true, name: true },
  });

  if (!workspace) return;

  if (!hasResendConfig()) {
    logger.warn({ workspaceId }, "[reports] Resend not configured; weekly report skipped")
    return
  }

  const [timeZone, currency] = await Promise.all([
    getWorkspaceTimeZone(workspaceId),
    getWorkspaceDefaultCurrency(workspaceId),
  ])
  const period = resolvePreviousWeek(now, timeZone)

  // Faqat workspace administratorlari (barcha xodimlar emas)
  const admins = (await prisma.workspaceMember.findMany({
    where: { workspaceId, role: "admin" },
    select: { user: { select: { id: true, email: true, name: true } } },
  })) as WorkspaceAdminEmailRow[];

  const candidates = admins
    .filter((member: WorkspaceAdminEmailRow) => member.user?.email)
    .map((member: WorkspaceAdminEmailRow): EmailRecipient => ({
      email: member.user!.email!,
      name: member.user!.name,
      lockKey: weeklyReportLockKey(workspaceId, period.weekKey, member.user!.id),
    }));

  if (candidates.length === 0) return

  const locked = await Promise.all(candidates.map((recipient) => acquireWeeklyLock(recipient.lockKey)))
  const emailRecipients = candidates.filter((_, index) => locked[index])
  if (emailRecipients.length === 0) {
    logger.info({ workspaceId, weekKey: period.weekKey }, "[reports] weekly report already sent for this week")
    return
  }

  try {
    const summary = await collectWeeklySummary(workspace, period, currency)
    const pdf = buildWeeklyReportPdf(summary, timeZone)
    const periodLabel = formatPeriodLabel(summary, timeZone)
    const filename = `haftalik-hisobot-${period.weekKey}.pdf`

    const results = await Promise.all(
      emailRecipients.map((recipient) =>
        sendReportEmail({
          to: recipient.email,
          subject: `${workspace.name}: haftalik hisobot (${periodLabel})`,
          text: [
            `Assalomu alaykum, ${recipient.name || "hurmatli administrator"}!`,
            "",
            `${workspace.name} uchun ${periodLabel} davridagi haftalik hisobot ilova qilindi.`,
            `Yangi bitimlar: ${summary.newDeals}`,
            `Yutilgan bitimlar: ${summary.wonDeals}`,
            `Qayta ishlangan xabarlar: ${summary.newMessages}`,
          ].join("\n"),
          attachment: { filename, content: pdf },
        })
      )
    )

    const sentCount = results.filter(Boolean).length
    // Yetib bormaganlarga keyingi urinishda qayta yuborish mumkin bo'lsin
    const failed = emailRecipients.filter((_, index) => !results[index])
    await Promise.all(failed.map((recipient) => releaseWeeklyLock(recipient.lockKey)))

    logger.info({
      type: "business_event",
      event: "weekly_report_generated",
      workspaceId,
      weekKey: period.weekKey,
      recipientCount: emailRecipients.length,
      sentCount,
    });
  } catch (error) {
    await Promise.all(emailRecipients.map((recipient) => releaseWeeklyLock(recipient.lockKey)))
    throw error
  }
}

export async function generateBatchWeeklySummaries(workspaceIds: string[]) {
  const BATCH_SIZE = 5;
  const now = new Date()

  for (let i = 0; i < workspaceIds.length; i += BATCH_SIZE) {
    const batch = workspaceIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.allSettled(
      batch.map(workspaceId => generateWeeklySummary(workspaceId, now))
    );
    results.forEach((result, index) => {
      if (result.status === "rejected") {
        logger.error({ err: result.reason, workspaceId: batch[index] }, "[reports] weekly report failed")
      }
    })
  }
}
