import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { getAppUrlBase } from "@/lib/server/app-url"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@prisma/client"
import {
  buildInstagramOAuthUrl,
  exchangeCodeForToken,
  exchangeForLongLivedToken,
  getInstagramBusinessAccounts,
} from "@/lib/server/meta-client"
import { encryptSecret } from "@/lib/server/crypto"
import { deleteRedisValue, getRedisValue, setRedisValue } from "@/lib/server/redis"
import * as crypto from "crypto"
import { logger } from "@/lib/server/logger"

const initiateSchema = z.object({
  step: z.literal("initiate"),
})

const callbackSchema = z.object({
  step: z.literal("callback"),
  code: z.string(),
  state: z.string(),
})

const selectAccountSchema = z.object({
  step: z.literal("select_account"),
  instagramAccountId: z.string(),
  pageId: z.string(),
  pageAccessToken: z.string(),
  username: z.string(),
})

const connectSchema = z.discriminatedUnion("step", [
  initiateSchema,
  callbackSchema,
  selectAccountSchema,
])

const STATE_TTL_SECONDS = 10 * 60
const stateKey = (state: string) => `oauth:instagram:state:${state}`

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  const clientId = process.env.INSTAGRAM_APP_ID
  const clientSecret = process.env.INSTAGRAM_APP_SECRET
  // fallback: dev da localhost, prod da "" — getAppUrlBase avval process.env.APP_URL ni oladi
  const appUrl = getAppUrlBase(process.env.NODE_ENV === "development" ? "http://localhost:3000" : "")
  if (!appUrl) {
    return NextResponse.json({ error: "APP_URL not configured" }, { status: 500 })
  }
  const redirectUri = `${appUrl}/api/integrations/instagram/callback`

  if (parsed.data.step === "initiate") {
    if (!clientId || !clientSecret) {
      return NextResponse.json(
        { 
          error: "Instagram API sozlanmagan",
          needsSetup: true,
          message: "Admin INSTAGRAM_APP_ID va INSTAGRAM_APP_SECRET ni .env faylga qo'shishi kerak"
        },
        { status: 400 }
      )
    }

    const state = crypto.randomBytes(32).toString("hex")
    await setRedisValue(stateKey(state), {
      workspaceId,
      userId,
      expiresAt: Date.now() + STATE_TTL_SECONDS * 1000,
    }, STATE_TTL_SECONDS)

    const oauthUrl = buildInstagramOAuthUrl(clientId, redirectUri, state)

    return NextResponse.json({
      success: true,
      step: "redirect",
      oauthUrl,
      state,
    })
  }

  if (parsed.data.step === "callback") {
    const { code, state } = parsed.data

    const pending = await getRedisValue<{ workspaceId: string; userId: string; expiresAt: number }>(stateKey(state))
    if (!pending || pending.expiresAt < Date.now()) {
      await deleteRedisValue(stateKey(state))
      return NextResponse.json({ error: "Invalid or expired state" }, { status: 400 })
    }

    if (pending.workspaceId !== workspaceId || pending.userId !== userId) {
      return NextResponse.json({ error: "State mismatch" }, { status: 400 })
    }

    await deleteRedisValue(stateKey(state))

    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: "Instagram API sozlanmagan" }, { status: 400 })
    }

    try {
      const tokenResponse = await exchangeCodeForToken(
        code,
        redirectUri,
        clientId,
        clientSecret,
        "instagram"
      )

      const longLivedToken = await exchangeForLongLivedToken(
        tokenResponse.access_token,
        clientSecret,
        "instagram"
      )

      const { pages, instagramAccounts } = await getInstagramBusinessAccounts(longLivedToken.access_token)

      if (instagramAccounts.length === 0) {
        return NextResponse.json({
          success: false,
          step: "no_accounts",
          error: "Instagram Business akkaunt topilmadi. Facebook Page ga Instagram Business akkaunt ulang.",
          pages: pages.map(p => ({ id: p.id, name: p.name })),
        })
      }

      return NextResponse.json({
        success: true,
        step: "select_account",
        instagramAccounts,
        userAccessToken: longLivedToken.access_token,
        expiresIn: longLivedToken.expires_in,
      })
      } catch (error) {
        logger.error({ err: error }, "Instagram OAuth error")
        const message = error instanceof Error ? error.message : "OAuth xatosi"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  if (parsed.data.step === "select_account") {
    const { instagramAccountId, pageId, pageAccessToken, username } = parsed.data

    try {
      const existingAccount = await prisma.channelAccount.findFirst({
        where: {
          workspaceId,
          provider: Provider.instagram,
          externalId: instagramAccountId,
        },
      })

      if (existingAccount) {
        const updated = await prisma.channelAccount.update({
          where: { id: existingAccount.id },
          data: {
            userId,
            accessTokenEncrypted: encryptSecret(pageAccessToken),
            status: "connected",
            credentials: {
              igUserId: instagramAccountId,
              instagramAccountId,
              pageId,
              username,
            },
          },
        })

        return NextResponse.json({
          success: true,
          step: "connected",
          account: {
            id: updated.id,
            name: updated.name,
            status: updated.status,
            username,
          },
        })
      }

      const account = await prisma.channelAccount.create({
        data: {
          workspaceId,
          userId,
          provider: Provider.instagram,
          name: `Instagram @${username}`,
          externalId: instagramAccountId,
          accessTokenEncrypted: encryptSecret(pageAccessToken),
          status: "connected",
          credentials: {
            igUserId: instagramAccountId,
            instagramAccountId,
            pageId,
            username,
          },
        },
      })

      return NextResponse.json({
        success: true,
        step: "connected",
        account: {
          id: account.id,
          name: account.name,
          status: account.status,
          username,
        },
      })
      } catch (error) {
        logger.error({ err: error }, "Instagram account save error")
        const message = error instanceof Error ? error.message : "Saqlashda xatolik"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}
