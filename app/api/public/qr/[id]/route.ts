import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import QRCode from "qrcode"

import { publicQrCodeUrl, QR_ENTITY_TYPE } from "@/lib/server/automations/qr-code"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"

type RouteParams = {
  params: Promise<{ id: string }>
}

function htmlResponse(message: string, status = 200) {
  return new NextResponse(
    `<!doctype html>
<html lang="uz">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${message}</title>
  </head>
  <body><main><h1>${message}</h1></main></body>
</html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }
  )
}

/**
 * `?image=1` — xodim chop etadigan QR rasm; parametrsiz — mijoz skanerlagan manzil:
 * birinchi ochilishda `qr_code.used` hodisasi chiqadi.
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  const { id } = await params
  const row = await prisma.crmEntityDetails.findFirst({
    where: { id, entityType: QR_ENTITY_TYPE },
    select: { id: true, workspaceId: true, valuesJson: true, updatedAt: true },
  })
  const values = row?.valuesJson
  if (!row || !values || typeof values !== "object" || Array.isArray(values) || typeof values.dealId !== "string") {
    return htmlResponse("QR kod topilmadi", 404)
  }

  if (request.nextUrl.searchParams.has("image")) {
    const svg = await QRCode.toString(new URL(publicQrCodeUrl(row.id), request.url).toString(), {
      type: "svg",
      width: 512,
      margin: 2,
    })
    return new NextResponse(svg, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "no-store" } })
  }

  if (!values.usedAt) {
    // Bir vaqtda ikki marta ochilsa ham hodisa bitta: ikkinchi so'rov eski updatedAt bilan qator topmaydi.
    const { count } = await prisma.crmEntityDetails.updateMany({
      where: { id: row.id, workspaceId: row.workspaceId, updatedAt: row.updatedAt },
      data: { valuesJson: { ...values, usedAt: new Date().toISOString() } as Prisma.InputJsonObject },
    })
    if (count > 0) {
      const payload = { dealId: values.dealId, qrCodeId: values.qrCodeId ?? null, purpose: values.purpose ?? null }
      await recordTimelineEvent({
        workspaceId: row.workspaceId,
        entityType: "deal",
        entityId: values.dealId,
        type: "qr_code.used",
        payload,
      })
      await emitEvent({
        name: "qr_code.used",
        workspaceId: row.workspaceId,
        entityType: "deal",
        entityId: values.dealId,
        payload,
      })
    }
  }

  return htmlResponse("QR kod qabul qilindi. Rahmat!")
}
