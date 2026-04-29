import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { emitEvent } from "@/lib/server/events"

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
  await emitEvent({
    name: input.name,
    workspaceId: input.workspaceId,
    entityType: "deal",
    entityId: input.dealId,
    payload: {
      dealId: input.dealId,
      documentId: input.documentId,
      templateId: input.templateId,
      createdByUserId: input.createdByUserId,
    },
  })
}

export async function GET(_request: NextRequest, { params }: RouteParams) {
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

  if (document.fileUrl) {
    return NextResponse.redirect(document.fileUrl)
  }

  const title = escapeHtml(document.title)
  return htmlResponse(`
    <!doctype html>
    <html lang="uz">
      <head><meta charset="utf-8"><title>${title}</title></head>
      <body>
        <main>
          <h1>${title}</h1>
          <p>Hujjat CRMFY’da yaratildi. PDF fayl hali biriktirilmagan.</p>
        </main>
      </body>
    </html>
  `)
}

async function readSignatureRole(request: NextRequest): Promise<SignatureRole | null> {
  const body = await request.json().catch(() => null) as { role?: string } | null
  if (body?.role === "sender" || body?.role === "recipient") return body.role
  return null
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const { token } = await params
  const role = await readSignatureRole(request)
  if (!role) {
    return NextResponse.json({ error: "role must be sender or recipient" }, { status: 400 })
  }

  const document = await findPublicDocument(token)
  if (!document) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 })
  }

  const signedAt = new Date()
  const senderSignedAt = role === "sender" ? document.senderSignedAt ?? signedAt : document.senderSignedAt
  const recipientSignedAt = role === "recipient" ? document.recipientSignedAt ?? signedAt : document.recipientSignedAt
  const allSigned = Boolean(senderSignedAt && recipientSignedAt)
  const nextStatus = allSigned
    ? "completed"
    : role === "sender"
      ? "sender_signed"
      : "recipient_signed"

  await prisma.crmDocument.update({
    where: { id: document.id, workspaceId: document.workspaceId },
    data: {
      status: nextStatus,
      senderSignedAt,
      recipientSignedAt,
    },
  })

  if (document.dealId) {
    await emitDocumentEvent({
      name: role === "sender" ? "document.sender_signed" : "document.recipient_signed",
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

  return NextResponse.json({ ok: true, status: nextStatus })
}
