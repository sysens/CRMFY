import { NextRequest, NextResponse } from "next/server"

import { shouldUseSecureCookies } from "@/lib/server/auth/cookies"
import { prisma } from "@/lib/server/db"
import { getIP } from "@/lib/server/rate-limit"
import { buildTrustedWebformCorsHeaders, getTrustedWebformOrigin } from "@/lib/server/webforms/public-origin"
import {
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
} from "@/lib/server/webforms/submission-token"
import { getTurnstileConfigError, getTurnstileSiteConfig } from "@/lib/server/webforms/turnstile"

export async function OPTIONS(req: NextRequest) {
  const trustedOrigin = getTrustedWebformOrigin(req)
  if (!trustedOrigin.appOrigin) {
    return NextResponse.json({ error: "APP_URL must be configured for public webforms" }, { status: 500 })
  }

  if (!trustedOrigin.isTrusted) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
  }

  return new NextResponse(null, {
    status: 200,
    headers: buildTrustedWebformCorsHeaders(trustedOrigin.appOrigin),
  })
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const trustedOrigin = getTrustedWebformOrigin(req)
  if (!trustedOrigin.appOrigin) {
    return NextResponse.json({ error: "APP_URL must be configured for public webforms" }, { status: 500 })
  }

  if (!trustedOrigin.isTrusted) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
  }

  const turnstileConfigError = getTurnstileConfigError()
  if (turnstileConfigError) {
    return NextResponse.json({ error: turnstileConfigError }, { status: 503 })
  }

  const corsHeaders = buildTrustedWebformCorsHeaders(trustedOrigin.appOrigin)
  const turnstileConfig = getTurnstileSiteConfig()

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
        headers: corsHeaders,
      }
    )
  }

  const cookieValue = createWebformSubmissionCookieValue()
  const response = NextResponse.json(
    {
      webform: {
        id: webform.id,
        name: webform.name,
        fieldsJson: webform.fieldsJson,
        enabled: webform.enabled,
      },
      verification: {
        turnstileRequired: turnstileConfig.required,
        turnstileSiteKey: turnstileConfig.siteKey,
      },
      submissionToken: await createWebformSubmissionToken({
        webformId: webform.id,
        origin: trustedOrigin.appOrigin,
        userAgent: req.headers.get("user-agent"),
        cookieValue,
        ipAddress: getIP(req),
      }),
    },
    {
      headers: {
        ...corsHeaders,
        "Cache-Control": "no-store",
      },
    }
  )

  const secureCookies = shouldUseSecureCookies(req)
  response.cookies.set({
    name: getWebformSubmissionCookieName(webform.id),
    value: cookieValue,
    httpOnly: true,
    secure: secureCookies,
    sameSite: "strict",
    path: `/api/public/webforms/${webform.id}`,
    maxAge: 15 * 60,
  })

  return response
}
