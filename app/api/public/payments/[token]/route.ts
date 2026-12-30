import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"

type RouteParams = {
  params: Promise<{ token: string }>
}

type PaymentBody = {
  provider?: string
  externalPaymentId?: string
}

function htmlResponse(body: string, status = 200) {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  })
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

async function findPublicPaymentLink(token: string) {
  return prisma.crmPaymentLink.findFirst({
    where: { publicToken: token },
    select: {
      id: true,
      workspaceId: true,
      dealId: true,
      contactId: true,
      title: true,
      description: true,
      amountCents: true,
      currency: true,
      sourceType: true,
      sourceId: true,
      status: true,
      publicUrl: true,
      openedAt: true,
      paidAt: true,
      expiresAt: true,
      createdByUserId: true,
    },
  })
}

/**
 * Ushbu public endpoint to'lov provayderi tomonidan tasdiqlanmagan holda to'lovni "paid"
 * deb belgilaydi, shuning uchun u faqat aniq yoqilgan test rejimida ishlaydi.
 * Haqiqiy to'lovlar provayder webhook'i (imzo tekshiruvi bilan) orqali tasdiqlanishi kerak.
 */
function isPublicPaymentTestModeEnabled(): boolean {
  return process.env.PUBLIC_PAYMENT_TEST_MODE === "true"
}

function formatAmount(amountCents: number, currency: string): string {
  return `${(amountCents / 100).toFixed(2)} ${currency}`
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  const paymentLink = await findPublicPaymentLink(token)
  if (!paymentLink) return htmlResponse("<h1>To‘lov havolasi topilmadi</h1>", 404)

  if (!paymentLink.openedAt) {
    await prisma.crmPaymentLink.update({
      where: { id: paymentLink.id, workspaceId: paymentLink.workspaceId },
      data: { openedAt: new Date(), status: paymentLink.status === "created" ? "opened" : paymentLink.status },
    })
  }

  const expired = paymentLink.expiresAt ? paymentLink.expiresAt.getTime() < Date.now() : false
  const cancelled = paymentLink.status === "cancelled"
  const disabled = paymentLink.status === "paid" || expired || cancelled
  const title = escapeHtml(paymentLink.title)
  const description = paymentLink.description ? `<p>${escapeHtml(paymentLink.description)}</p>` : ""
  const status = cancelled
    ? "Bekor qilingan"
    : expired ? "Muddati tugagan" : paymentLink.status === "paid" ? "To‘langan" : "To‘lov kutilmoqda"
  const buttonText = paymentLink.status === "paid" ? "To‘langan" : disabled ? "Havola yopilgan" : "Test to‘lovni yakunlash"
  const actionHtml = isPublicPaymentTestModeEnabled()
    ? `<form method="post">
            <button type="submit"${disabled ? " disabled" : ""}>${escapeHtml(buttonText)}</button>
          </form>`
    : disabled
      ? ""
      : "<p>Onlayn to‘lov hozircha ulanmagan. To‘lov bo‘yicha menejeringiz bilan bog‘laning.</p>"

  return htmlResponse(`
    <!doctype html>
    <html lang="uz">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${title}</title>
      </head>
      <body>
        <main>
          <h1>${title}</h1>
          ${description}
          <p><strong>Summa:</strong> ${escapeHtml(formatAmount(paymentLink.amountCents, paymentLink.currency))}</p>
          <p><strong>Status:</strong> ${escapeHtml(status)}</p>
          ${actionHtml}
        </main>
      </body>
    </html>
  `)
}

async function readPaymentBody(request: NextRequest): Promise<PaymentBody> {
  const body = await request.json().catch(() => null) as PaymentBody | null
  return body ?? {}
}

async function emitPaymentPaidEvents(input: {
  workspaceId: string
  dealId: string
  paymentId: string
  paymentLinkId: string
  sourceType: string
  sourceId: string | null
  amountCents: number
  currency: string
  provider: string | null
}) {
  const payload = {
    dealId: input.dealId,
    paymentId: input.paymentId,
    paymentLinkId: input.paymentLinkId,
    sourceType: input.sourceType,
    sourceId: input.sourceId ?? undefined,
    amountCents: input.amountCents,
    currency: input.currency,
    provider: input.provider ?? undefined,
  }

  const sourceEventName =
    input.sourceType === "invoice" ? "payment.invoice_paid" : input.sourceType === "order" ? "payment.order_paid" : null

  // Bitta to'lov tarixda bitta qator: robotlarga esa ikkala hodisa ham yuboriladi.
  await recordTimelineEvent({
    workspaceId: input.workspaceId,
    entityType: "deal",
    entityId: input.dealId,
    type: sourceEventName ?? "payment.link_paid",
    payload,
  })

  await emitEvent({
    name: "payment.link_paid",
    workspaceId: input.workspaceId,
    entityType: "deal",
    entityId: input.dealId,
    payload,
  })

  if (sourceEventName) {
    await emitEvent({
      name: sourceEventName,
      workspaceId: input.workspaceId,
      entityType: "deal",
      entityId: input.dealId,
      payload,
    })
  }
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  if (!isPublicPaymentTestModeEnabled()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  const { token } = await params
  const paymentLink = await findPublicPaymentLink(token)
  if (!paymentLink) return NextResponse.json({ error: "Payment link not found" }, { status: 404 })
  if (!paymentLink.dealId) return NextResponse.json({ error: "Payment link is not linked to a deal" }, { status: 409 })
  if (paymentLink.expiresAt && paymentLink.expiresAt.getTime() < Date.now()) {
    return NextResponse.json({ error: "Payment link expired" }, { status: 410 })
  }
  if (paymentLink.status === "cancelled") {
    return NextResponse.json({ error: "Payment link cancelled" }, { status: 410 })
  }
  if (paymentLink.status === "paid") return NextResponse.json({ ok: true, status: "paid" })

  const body = await readPaymentBody(request)
  const paidAt = new Date()
  const provider = body.provider || "manual_public_link"
  const externalPaymentId = body.externalPaymentId || `manual-${paymentLink.id}`

  const payment = await prisma.$transaction(async (tx) => {
    // Tugma bir necha marta bosilsa ham to'lov bitta: havolani faqat birinchi so'rov band qiladi.
    const { count } = await tx.crmPaymentLink.updateMany({
      where: { id: paymentLink.id, workspaceId: paymentLink.workspaceId, status: { not: "paid" } },
      data: { status: "paid", paidAt },
    })
    if (count === 0) return null

    const existingPayment = await tx.crmPayment.findFirst({
      where: {
        workspaceId: paymentLink.workspaceId,
        paymentLinkId: paymentLink.id,
        status: "paid",
      },
      orderBy: { createdAt: "desc" },
    })
    return existingPayment ?? await tx.crmPayment.create({
      data: {
        workspaceId: paymentLink.workspaceId,
        dealId: paymentLink.dealId,
        contactId: paymentLink.contactId ?? undefined,
        paymentLinkId: paymentLink.id,
        sourceType: paymentLink.sourceType,
        sourceId: paymentLink.sourceId ?? undefined,
        status: "paid",
        amountCents: paymentLink.amountCents,
        currency: paymentLink.currency,
        provider,
        externalPaymentId,
        paidAt,
        createdByUserId: paymentLink.createdByUserId ?? undefined,
      },
    })
  })
  if (!payment) return NextResponse.json({ ok: true, status: "paid" })

  await emitPaymentPaidEvents({
    workspaceId: paymentLink.workspaceId,
    dealId: paymentLink.dealId,
    paymentId: payment.id,
    paymentLinkId: paymentLink.id,
    sourceType: paymentLink.sourceType,
    sourceId: paymentLink.sourceId,
    amountCents: paymentLink.amountCents,
    currency: paymentLink.currency,
    provider,
  })

  return NextResponse.json({ ok: true, status: "paid", paymentId: payment.id })
}
