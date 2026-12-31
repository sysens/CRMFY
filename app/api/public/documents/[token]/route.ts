import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"

import { siteFileUrl } from "@/lib/client/file-url"
import { prisma } from "@/lib/server/db"
import { emitEvent, recordTimelineEvent } from "@/lib/server/events"
import { zonedDayKey } from "@/lib/server/services/analytics/time-zone"
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone"
import { canReadStorageKey } from "@/lib/server/storage"
import { storedFileResponse } from "@/lib/server/stored-file-response"

type RouteParams = {
  params: Promise<{ token: string }>
}

type SignatureRole = "sender" | "recipient"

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

async function findPublicDocument(token: string) {
  return prisma.crmDocument.findFirst({
    where: { publicToken: token },
    select: {
      id: true,
      workspaceId: true,
      dealId: true,
      title: true,
      status: true,
      fileUrl: true,
      publicUrl: true,
      valuesJson: true,
      templateId: true,
      createdByUserId: true,
      viewedAt: true,
      senderSignedAt: true,
      recipientSignedAt: true,
    },
  })
}

async function emitDocumentEvent(input: {
  name: string
  workspaceId: string
  dealId: string
  documentId: string
  templateId: string | null
  createdByUserId: string | null
}) {
  const payload = {
    dealId: input.dealId,
    documentId: input.documentId,
    templateId: input.templateId,
    createdByUserId: input.createdByUserId,
  }
  await recordTimelineEvent({
    workspaceId: input.workspaceId,
    entityType: "deal",
    entityId: input.dealId,
    type: input.name,
    payload,
  })
  await emitEvent({
    name: input.name,
    workspaceId: input.workspaceId,
    entityType: "deal",
    entityId: input.dealId,
    payload,
  })
}

/**
 * Mijoz CRM'ga kirmagan, uning tarmog'i esa fayl domenini uzishi mumkin: faylni shu havolaning o'zi beradi.
 * Boshqa joydagi faylga avvalgidek yo'naltiriladi.
 */
async function openDocumentFile(request: NextRequest, fileUrl: string, workspaceId: string) {
  const target = new URL(siteFileUrl(fileUrl), request.url)
  const key = target.pathname === "/api/media/storage" ? target.searchParams.get("key") : null
  if (!key || !canReadStorageKey(key, workspaceId)) return NextResponse.redirect(fileUrl)

  const response = await storedFileResponse(key, request.headers.get("range"))
  if (response.status === 404) return htmlResponse("<h1>Hujjat fayli topilmadi</h1>", 404)
  // Shu manzil keyin imzolash sahifasini ko'rsatishi mumkin: brauzer eski faylni saqlab qolmasin
  response.headers.set("Cache-Control", "no-store")
  return response
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  const document = await findPublicDocument(token)
  if (!document) {
    return htmlResponse("<h1>Hujjat topilmadi</h1>", 404)
  }

  if (!document.viewedAt) {
    await prisma.crmDocument.update({
      where: { id: document.id, workspaceId: document.workspaceId },
      data: { viewedAt: new Date(), status: document.status === "created" ? "viewed" : document.status },
    })
    if (document.dealId) {
      await emitDocumentEvent({
        name: "document.viewed",
        workspaceId: document.workspaceId,
        dealId: document.dealId,
        documentId: document.id,
        templateId: document.templateId,
        createdByUserId: document.createdByUserId,
      })
    }
  }

  const awaitingSignature = document.status === "sent_for_signature" && !document.recipientSignedAt
  const wantsFile = request.nextUrl.searchParams.has("file") || (!awaitingSignature && !document.recipientSignedAt)
  if (document.fileUrl && wantsFile) {
    return openDocumentFile(request, document.fileUrl, document.workspaceId)
  }

  const title = escapeHtml(document.title)
  const content = readDocumentContent(document.valuesJson)
  const contentHtml = content ? `<div style="white-space: pre-wrap">${escapeHtml(content)}</div>` : ""
  const fileHtml = document.fileUrl ? `<p><a href="?file=1">Hujjat faylini ochish</a></p>` : ""
  const signatureHtml = document.recipientSignedAt
    ? `<p><strong>Hujjat imzolangan:</strong> ${zonedDayKey(document.recipientSignedAt, await getWorkspaceTimeZone(document.workspaceId))}</p>`
    : awaitingSignature
      ? `<form method="post">
            <input type="hidden" name="role" value="recipient">
            <p>Tugmani bosish orqali hujjat bilan tanishganingizni va uni imzolashingizni tasdiqlaysiz.</p>
            <button type="submit">Hujjatni imzolash</button>
          </form>`
      : ""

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
          ${contentHtml || fileHtml ? "" : "<p>Hujjat CRMFY’da yaratildi. PDF fayl hali biriktirilmagan.</p>"}
          ${contentHtml}
          ${fileHtml}
          ${signatureHtml}
        </main>
      </body>
    </html>
  `)
}

/** Robot yaratgan hujjat matni (createDocumentRecord uni valuesJson.content ga yozadi). */
function readDocumentContent(values: Prisma.JsonValue): string {
  if (!values || typeof values !== "object" || Array.isArray(values)) return ""
  return typeof values.content === "string" ? values.content.trim() : ""
}

function isFormRequest(request: NextRequest): boolean {
  return (request.headers.get("content-type") ?? "").startsWith("application/x-www-form-urlencoded")
}

async function readSignatureRole(request: NextRequest): Promise<SignatureRole | null> {
  const role = isFormRequest(request)
    ? (await request.formData().catch(() => null))?.get("role")
    : (await request.json().catch(() => null) as { role?: string } | null)?.role
  return role === "sender" || role === "recipient" ? role : null
}

/** Sahifadagi formadan kelgan mijoz JSON emas, imzolangan hujjat sahifasini ko'radi. */
function signedResponse(request: NextRequest, token: string, status: string) {
  if (!isFormRequest(request)) return NextResponse.json({ ok: true, status })
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/api/public/documents/${encodeURIComponent(token)}` },
  })
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  const role = await readSignatureRole(request)
  if (!role) {
    return NextResponse.json({ error: "role must be sender or recipient" }, { status: 400 })
  }

  // Public token hujjat qabul qiluvchisiga yuboriladi — u faqat "recipient" sifatida imzolay oladi.
  // Yuboruvchi (sender) imzosi faqat autentifikatsiyalangan CRM route orqali qo'yilishi kerak.
  if (role !== "recipient") {
    return NextResponse.json(
      { error: "Sender signature is not allowed via the public link" },
      { status: 403 }
    )
  }

  const document = await findPublicDocument(token)
  if (!document) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 })
  }

  if (document.recipientSignedAt) {
    // Takroriy so'rovlar avtomatizatsiya hodisalarini qayta ishga tushirmasin.
    const currentStatus = document.senderSignedAt ? "completed" : "recipient_signed"
    return signedResponse(request, token, currentStatus)
  }

  const signedAt = new Date()
  const senderSignedAt = document.senderSignedAt
  const recipientSignedAt = signedAt
  const allSigned = Boolean(senderSignedAt)
  const nextStatus = allSigned ? "completed" : "recipient_signed"

  // Tugma ikki marta bosilsa ham imzo va robot hodisalari faqat bir marta bo'lsin.
  const { count } = await prisma.crmDocument.updateMany({
    where: { id: document.id, workspaceId: document.workspaceId, recipientSignedAt: null },
    data: {
      status: nextStatus,
      senderSignedAt,
      recipientSignedAt,
    },
  })

  if (count > 0 && document.dealId) {
    await emitDocumentEvent({
      name: "document.recipient_signed",
      workspaceId: document.workspaceId,
      dealId: document.dealId,
      documentId: document.id,
      templateId: document.templateId,
      createdByUserId: document.createdByUserId,
    })
    if (allSigned) {
      await emitDocumentEvent({
        name: "document.all_signed",
        workspaceId: document.workspaceId,
        dealId: document.dealId,
        documentId: document.id,
        templateId: document.templateId,
        createdByUserId: document.createdByUserId,
      })
    }
  }

  return signedResponse(request, token, nextStatus)
}
