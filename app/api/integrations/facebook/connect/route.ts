import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAppUrlBase } from "@/lib/server/app-url"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@/lib/shared/prisma-enums"
import { hasRole } from "@/lib/server/tenant"
import {
  buildFacebookOAuthUrl,
  exchangeCodeForToken,
  exchangeForLongLivedToken,
  getFacebookPages,
} from "@/lib/server/meta-client"
import { encryptSecret } from "@/lib/server/crypto"
import { deleteRedisValue, getRedisValue, setRedisValue } from "@/lib/server/redis"
import * as crypto from "crypto"
import { logger } from "@/lib/server/logger"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { Role } from "@/lib/shared/workspace-role"

const initiateSchema = z.object({
  step: z.literal("initiate"),
})

const callbackSchema = z.object({
  step: z.literal("callback"),
  code: z.string(),
  state: z.string(),
})

const selectPageSchema = z.object({
  step: z.literal("select_page"),
  state: z.string(),
  pageId: z.string(),
  pageName: z.string().optional(),
  pageAccessToken: z.string().optional(),
})

const connectSchema = z.discriminatedUnion("step", [
  initiateSchema,
  callbackSchema,
  selectPageSchema,
])

const STATE_TTL_SECONDS = 10 * 60
const stateKey = (state: string) => `oauth:facebook:state:${state}`
const pagesKey = (state: string) => `oauth:facebook:pages:${state}`

interface FacebookPageSelectionRow {
  id: string
  name: string
  access_token: string
}

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }
  if (!hasRole(auth, Role.admin)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  const clientId = process.env.FACEBOOK_APP_ID
  const clientSecret = process.env.FACEBOOK_APP_SECRET
  // fallback: dev da localhost, prod da "" — getAppUrlBase avval process.env.APP_URL ni oladi
  const appUrl = getAppUrlBase(process.env.NODE_ENV === "development" ? "http://localhost:3000" : "")
  if (!appUrl) {
    return NextResponse.json({ error: "APP_URL not configured" }, { status: 500 })
  }
  const redirectUri = `${appUrl}/api/integrations/facebook/callback`

  if (parsed.data.step === "initiate") {
    if (!clientId || !clientSecret) {
      return NextResponse.json(
        { 
          error: "Facebook API sozlanmagan",
          needsSetup: true,
          message: "Admin FACEBOOK_APP_ID va FACEBOOK_APP_SECRET ni .env faylga qo'shishi kerak"
        },
        { status: 400 }
      )
    }

    const state = crypto.randomBytes(32).toString("hex")
    await setRedisValue(
      stateKey(state),
      { workspaceId, userId, expiresAt: Date.now() + STATE_TTL_SECONDS * 1000 },
      STATE_TTL_SECONDS
    )

    const oauthUrl = buildFacebookOAuthUrl(clientId, redirectUri, state)

    return NextResponse.json({
      success: true,
      step: "redirect",
      oauthUrl,
      state,
    })
  }

  if (parsed.data.step === "callback") {
    const { code, state } = parsed.data

      const pending = await getRedisValue<{ workspaceId: string; userId: string; expiresAt: number }>(
        stateKey(state)
      )
      if (!pending || pending.expiresAt < Date.now()) {
      await deleteRedisValue(stateKey(state))
      return NextResponse.json({ error: "Invalid or expired state" }, { status: 400 })
    }

    if (pending.workspaceId !== workspaceId || pending.userId !== userId) {
      return NextResponse.json({ error: "State mismatch" }, { status: 400 })
    }

    await deleteRedisValue(stateKey(state))

    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: "Facebook API sozlanmagan" }, { status: 400 })
    }

    try {
      const tokenResponse = await exchangeCodeForToken(
        code,
        redirectUri,
        clientId,
        clientSecret,
        "facebook"
      )

      const longLivedToken = await exchangeForLongLivedToken(
        tokenResponse.access_token,
        clientSecret,
        "facebook"
      )

      const pages = (await getFacebookPages(longLivedToken.access_token)) as FacebookPageSelectionRow[]

      if (pages.length === 0) {
        return NextResponse.json({
          success: false,
          step: "no_pages",
          error: "Facebook Page topilmadi. Avval Facebook Page yarating.",
        })
      }

      await setRedisValue(
        pagesKey(state),
        {
          workspaceId,
          userId,
          userAccessToken: longLivedToken.access_token,
          pages: pages.map((page: FacebookPageSelectionRow) => ({
            id: page.id,
            name: page.name,
            accessToken: page.access_token,
          })),
          expiresAt: Date.now() + STATE_TTL_SECONDS * 1000,
        },
        STATE_TTL_SECONDS
      )

      return NextResponse.json({
        success: true,
        step: "select_page",
        pages: pages.map((page: FacebookPageSelectionRow) => ({
          id: page.id,
          name: page.name,
        })),
        state,
      })
      } catch (error) {
        logger.error({ err: error }, "Facebook OAuth error")
        const message = error instanceof Error ? error.message : "OAuth xatosi"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  if (parsed.data.step === "select_page") {
    const { pageId, pageName, pageAccessToken, state } = parsed.data

    try {
      const stored = await getRedisValue<{
        workspaceId: string
        userId: string
        pages: Array<{ id: string; name: string; accessToken: string }>
        expiresAt: number
      }>(pagesKey(state))

      if (!stored || stored.expiresAt < Date.now()) {
        await deleteRedisValue(pagesKey(state))
        return NextResponse.json({ error: "Invalid or expired state" }, { status: 400 })
      }
      if (stored.workspaceId !== workspaceId || stored.userId !== userId) {
        await deleteRedisValue(pagesKey(state))
        return NextResponse.json({ error: "State mismatch" }, { status: 400 })
      }

      const page = stored.pages.find((p) => p.id === pageId)
      if (!page) {
        return NextResponse.json({ error: "Page not found for state" }, { status: 400 })
      }

      const resolvedPageName = pageName || page.name
      const resolvedPageToken = page.accessToken || pageAccessToken
      if (!resolvedPageToken) {
        return NextResponse.json({ error: "Page access token not available" }, { status: 400 })
      }

      await deleteRedisValue(pagesKey(state))

      const account = await prisma.channelAccount.upsert({
        where: {
          workspaceId_provider_externalId: {
            workspaceId,
            provider: Provider.facebook,
            externalId: pageId,
          },
        },
        update: {
          userId,
          name: `Facebook: ${resolvedPageName}`,
          accessTokenEncrypted: encryptSecret(resolvedPageToken),
          status: "connected",
          disconnectedAt: null,
          credentials: {
            pageId,
            pageName: resolvedPageName,
          },
        },
        create: {
          workspaceId,
          userId,
          provider: Provider.facebook,
          name: `Facebook: ${resolvedPageName}`,
          externalId: pageId,
          accessTokenEncrypted: encryptSecret(resolvedPageToken),
          status: "connected",
          credentials: {
            pageId,
            pageName: resolvedPageName,
          },
        },
      })

      void notifyIntegrationActivity({
        event: "connected",
        provider: "facebook",
        channelAccountId: account.id,
        workspaceId,
        actorUserId: userId,
        status: account.status,
        reason: "facebook_connected",
      }).catch((error: unknown) => {
        logger.warn({ err: error, channelAccountId: account.id }, "[monitoring-bot] failed to report Facebook connect")
      })

      return NextResponse.json({
        success: true,
        step: "connected",
        account: {
          id: account.id,
          name: account.name,
          status: account.status,
            pageName: resolvedPageName,
        },
      })
      } catch (error) {
        logger.error({ err: error }, "Facebook page save error")
        const message = error instanceof Error ? error.message : "Saqlashda xatolik"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}
