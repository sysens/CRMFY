import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { Provider, Role } from "@prisma/client"
import { requireRole } from "@/lib/server/tenant"
import {
  buildFacebookOAuthUrl,
  exchangeCodeForToken,
  exchangeForLongLivedToken,
  getFacebookPages,
} from "@/lib/server/meta-client"
import { encryptSecret } from "@/lib/server/crypto"
import * as crypto from "crypto"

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
  pageId: z.string(),
  pageName: z.string(),
  pageAccessToken: z.string(),
})

const connectSchema = z.discriminatedUnion("step", [
  initiateSchema,
  callbackSchema,
  selectPageSchema,
])

const pendingStates = new Map<string, { workspaceId: string; userId: string; expiresAt: number }>()

export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  requireRole(auth, Role.admin)

  const body = await req.json().catch(() => ({}))
  const parsed = connectSchema.safeParse(body)

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  const clientId = process.env.FACEBOOK_APP_ID
  const clientSecret = process.env.FACEBOOK_APP_SECRET
  const appUrl = process.env.APP_URL || "http://localhost:3000"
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
    pendingStates.set(state, {
      workspaceId,
      userId,
      expiresAt: Date.now() + 10 * 60 * 1000,
    })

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

    const pending = pendingStates.get(state)
    if (!pending || pending.expiresAt < Date.now()) {
      pendingStates.delete(state)
      return NextResponse.json({ error: "Invalid or expired state" }, { status: 400 })
    }

    if (pending.workspaceId !== workspaceId || pending.userId !== userId) {
      return NextResponse.json({ error: "State mismatch" }, { status: 400 })
    }

    pendingStates.delete(state)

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

      const pages = await getFacebookPages(longLivedToken.access_token)

      if (pages.length === 0) {
        return NextResponse.json({
          success: false,
          step: "no_pages",
          error: "Facebook Page topilmadi. Avval Facebook Page yarating.",
        })
      }

      return NextResponse.json({
        success: true,
        step: "select_page",
        pages: pages.map(p => ({
          id: p.id,
          name: p.name,
          accessToken: p.access_token,
        })),
        userAccessToken: longLivedToken.access_token,
        expiresIn: longLivedToken.expires_in,
      })
      } catch (error) {
        console.error("Facebook OAuth error:", error)
        const message = error instanceof Error ? error.message : "OAuth xatosi"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  if (parsed.data.step === "select_page") {
    const { pageId, pageName, pageAccessToken } = parsed.data

    try {
      const existingAccount = await prisma.channelAccount.findFirst({
        where: {
          workspaceId,
          provider: Provider.facebook,
          externalId: pageId,
        },
      })

      if (existingAccount) {
        const updated = await prisma.channelAccount.update({
          where: { id: existingAccount.id },
          data: {
            userId,
            accessTokenEncrypted: pageAccessToken,
            status: "connected",
            credentials: {
              pageId,
              pageName,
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
            pageName,
          },
        })
      }

      const account = await prisma.channelAccount.create({
        data: {
          workspaceId,
          userId,
          provider: Provider.facebook,
          name: `Facebook: ${pageName}`,
          externalId: pageId,
          accessTokenEncrypted: pageAccessToken,
          status: "connected",
          credentials: {
            pageId,
            pageName,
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
          pageName,
        },
      })
      } catch (error) {
        console.error("Facebook page save error:", error)
        const message = error instanceof Error ? error.message : "Saqlashda xatolik"
        return NextResponse.json({ error: message }, { status: 400 })
      }
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}
