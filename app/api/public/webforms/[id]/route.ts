import { NextRequest, NextResponse } from "next/server"

import { getAppUrlBase } from "@/lib/server/app-url"
import { prisma } from "@/lib/server/db"
import { createWebformSubmissionToken } from "@/lib/server/webforms/submission-token"

function getRequestOrigin(req: NextRequest): string | null {
  const directOrigin = req.headers.get("origin")
  if (directOrigin) return directOrigin

  const referer = req.headers.get("referer")
  if (!referer) return null

  try {
    return new URL(referer).origin
  } catch {
    return null
  }
}

const getAllowedOrigin = (req: NextRequest): { origin: string | null; allowlistConfigured: boolean } => {
  const raw = process.env.WEBFORM_ALLOWED_ORIGINS || process.env.PUBLIC_WEBFORM_ALLOWED_ORIGINS || ""
  const allowed = raw
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean)
  const appUrl = getAppUrlBase()
  const fallback = appUrl ? new URL(appUrl).origin : null
  const origin = getRequestOrigin(req)
  const allowlistConfigured = allowed.length > 0 || !!fallback

  if (!origin) {
    return { origin: null, allowlistConfigured }
  }

  if (allowed.length > 0) {
    if (!allowed.includes(origin)) {
      return { origin: null, allowlistConfigured }
    }
    return { origin, allowlistConfigured }
  }

  if (fallback && origin !== fallback) {
    return { origin: null, allowlistConfigured }
  }

  return { origin, allowlistConfigured }
}

export async function OPTIONS(req: NextRequest) {
  const { origin, allowlistConfigured } = getAllowedOrigin(req)
  if (!origin) {
    return NextResponse.json(
      { error: allowlistConfigured ? "Origin not allowed" : "CORS not configured" },
      { status: allowlistConfigured ? 403 : 500 }
    )
  }
  return new NextResponse(null, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Vary": "Origin",
    },
  })
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const { origin, allowlistConfigured } = getAllowedOrigin(_req)
  if (!origin) {
    return NextResponse.json(
      { error: allowlistConfigured ? "Origin not allowed" : "CORS not configured" },
      { status: allowlistConfigured ? 403 : 500 }
    )
  }

  const webform = await prisma.webform.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      fieldsJson: true,
      enabled: true,
      deletedAt: true,
    },
  })

  if (!webform || !webform.enabled || webform.deletedAt !== null) {
    return NextResponse.json(
      { error: "Webform not found or disabled" },
      { 
        status: 404,
        headers: { "Access-Control-Allow-Origin": origin, "Vary": "Origin" }
      }
    )
  }

  return NextResponse.json(
    {
      webform: {
        id: webform.id,
        name: webform.name,
        fieldsJson: webform.fieldsJson,
        enabled: webform.enabled,
      },
      submissionToken: createWebformSubmissionToken({
        webformId: webform.id,
        origin,
        userAgent: _req.headers.get("user-agent"),
      }),
    },
    {
      headers: { "Access-Control-Allow-Origin": origin, "Vary": "Origin" }
    }
  )
}
