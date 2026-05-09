import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@/lib/shared/prisma-enums"
import { encryptSecret, decryptSecret } from "@/lib/server/crypto"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import { getAppUrlBase } from "@/lib/server/app-url"
import {
  getConnectUrl,
  getOrCreateDefaultProfile,
  listAccounts,
  deleteAccount,
  validateApiKey,
  ZernioApiError,
  type ZernioPlatform,
} from "@/lib/server/zernio-client"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { createZernioConnectToken } from "@/lib/server/zernio-connect-token"
import { readZernioCredentials } from "@/lib/server/zernio-inbox-config"
import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"

const saveApiKeySchema = z.object({
  step: z.literal("save_api_key"),
  apiKey: z.string().min(10, "API kalit juda qisqa"),
  platform: z.enum(["instagram", "facebook", "tiktok"]),
})

const connectSchema = z.object({
  step: z.literal("connect"),
  platform: z.enum(["instagram", "facebook", "tiktok"]),
})

const callbackSchema = z.object({
  step: z.literal("callback"),
  platform: z.enum(["instagram", "facebook", "tiktok"]),
  callbackParams: z.record(z.string()),
})

const bodySchema = z.discriminatedUnion("step", [
  saveApiKeySchema,
  connectSchema,
  callbackSchema,
])

/**
 * Zernio API kalit va ulash boshqaruvi.
 *
 * Oqim:
 * 1. Foydalanuvchi Zernio API kalitini kiritadi → save_api_key
 * 2. Foydalanuvchi "Ulash" bosadi → connect → OAuth URL qaytaradi
 * 3. OAuth callback dan keyin → callback → akkauntni saqlaydi
 */
export async function POST(req: NextRequest) {
  const auth = await getAuth(req)
  if (!auth || !auth.workspace) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (
    !auth.membership ||
    !(await hasIntegrationSettingsAccessForAuth(auth, "edit"))
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  const csrf = await validateCsrfToken(req)
  if (!csrf.valid) {
    return NextResponse.json({ error: "Invalid CSRF token" }, { status: 403 })
  }

  const body = await req.json().catch(() => ({}))
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid body", issues: parsed.error.flatten() },
      { status: 400 }
    )
  }

  const workspaceId = auth.workspace.id
  const userId = auth.session.userId

  // ─── 1. Save API Key ──────────────────────────────────────────────────────
  if (parsed.data.step === "save_api_key") {
    const { apiKey, platform } = parsed.data
    const provider = platform as ZernioPlatform

    try {
      // Validate the API key
      const isValid = await validateApiKey(apiKey)
      if (!isValid) {
        return NextResponse.json(
          { error: "Zernio API kalit noto'g'ri" },
          { status: 400 }
        )
      }

      // Get or create Zernio profile
      const profile = await getOrCreateDefaultProfile(apiKey)

      // Store or update ChannelAccount with Zernio credentials
      const existingAccount = await prisma.channelAccount.findFirst({
        where: {
          workspaceId,
          provider: Provider[provider],
        },
      })

      const providerMap: Record<ZernioPlatform, Provider> = {
        instagram: Provider.instagram,
        facebook: Provider.facebook,
        tiktok: Provider.tiktok,
      }

      const savedAccount = existingAccount
        ? await prisma.channelAccount.update({
          where: { id: existingAccount.id },
          data: {
            accessTokenEncrypted: encryptSecret(apiKey),
            credentials: {
              ...(typeof existingAccount.credentials === "object" &&
              existingAccount.credentials !== null
                ? existingAccount.credentials
                : {}),
              zernioApiKey: true,
              zernioProfileId: profile._id,
            },
          },
        })
        : await prisma.channelAccount.create({
          data: {
            workspaceId,
            userId,
            provider: providerMap[provider],
            name: `${platform.charAt(0).toUpperCase() + platform.slice(1)} (Zernio)`,
            accessTokenEncrypted: encryptSecret(apiKey),
            status: "api_key_saved",
            credentials: {
              zernioApiKey: true,
              zernioProfileId: profile._id,
            },
          },
        })

      await prisma.channelAccountMember.upsert({
        where: {
          workspaceId_channelAccountId_userId: {
            workspaceId,
            channelAccountId: savedAccount.id,
            userId,
          },
        },
        create: {
          workspaceId,
          channelAccountId: savedAccount.id,
          userId,
          linkedByUserId: userId,
        },
        update: {
          linkedByUserId: userId,
        },
      })

      return NextResponse.json({
        success: true,
        step: "api_key_saved",
        profileId: profile._id,
        profileName: profile.name,
      })
    } catch (error) {
      logger.error({ err: error }, `Zernio ${platform} API key save error`)
      const message =
        error instanceof Error ? error.message : "API kalit saqlashda xatolik"
      return NextResponse.json({ error: message }, { status: 400 })
    }
  }

  // ─── 2. Connect (start OAuth) ──────────────────────────────────────────────
  if (parsed.data.step === "connect") {
    const { platform } = parsed.data
    const provider = platform as ZernioPlatform

    try {
      // Get ChannelAccount with Zernio API key
      const providerMap: Record<ZernioPlatform, Provider> = {
        instagram: Provider.instagram,
        facebook: Provider.facebook,
        tiktok: Provider.tiktok,
      }
      const channelAccount = await prisma.channelAccount.findFirst({
        where: {
          workspaceId,
          provider: providerMap[provider],
        },
      })

      if (!channelAccount) {
        return NextResponse.json(
          { error: `Avval Zernio API kalitini saqlang` },
          { status: 400 }
        )
      }

      const apiKey = decryptSecret(channelAccount.accessTokenEncrypted)
      const credentials = readZernioCredentials(channelAccount.credentials)
      const profileId = credentials.zernioProfileId ?? undefined

      if (!profileId) {
        return NextResponse.json(
          { error: "Zernio profil topilmadi. API kalitini qayta saqlang." },
          { status: 400 }
        )
      }

      const appUrl = getAppUrlBase(
        process.env.NODE_ENV === "development"
          ? "http://localhost:3000"
          : ""
      )
      if (!appUrl) {
        return NextResponse.json(
          { error: "APP_URL not configured" },
          { status: 500 }
        )
      }

      const connectToken = await createZernioConnectToken({
        channelAccountId: channelAccount.id,
        platform: provider,
        userId,
        workspaceId,
      })
      const redirectUrl = `${appUrl}/api/integrations/zernio/callback?platform=${platform}&crmfy_connect_token=${connectToken}`

      const result = await getConnectUrl(
        apiKey,
        provider,
        profileId,
        redirectUrl,
        false // standard mode — Zernio handles the selection UI
      )

      return NextResponse.json({
        success: true,
        step: "redirect",
        oauthUrl: result.authUrl,
      })
    } catch (error) {
      logger.error({ err: error }, `Zernio ${platform} connect error`)
      let message = "Ulash boshlashda xatolik"
      if (error instanceof ZernioApiError) {
        if (error.status === 402 && error.data?.code === "PAYMENT_REQUIRED") {
          message = "2 tadan ortiq akkaunt ulash uchun Zernio'da to'lov usulini qo'shishingiz kerak (bepul limit tugagan)."
        } else if (error.data?.error) {
          message = typeof error.data.error === 'string' ? error.data.error : error.message
        } else {
          message = error.message
        }
      } else if (error instanceof Error) {
        message = error.message
      }
      return NextResponse.json({ error: message }, { status: 400 })
    }
  }

  // ─── 3. Callback (finalize connection) ─────────────────────────────────────
  if (parsed.data.step === "callback") {
    const { platform, callbackParams } = parsed.data
    const provider = platform as ZernioPlatform

    try {
      const providerMap: Record<ZernioPlatform, Provider> = {
        instagram: Provider.instagram,
        facebook: Provider.facebook,
        tiktok: Provider.tiktok,
      }
      const channelAccount = await prisma.channelAccount.findFirst({
        where: {
          workspaceId,
          provider: providerMap[provider],
        },
      })

      if (!channelAccount) {
        return NextResponse.json(
          { error: "Kanal topilmadi" },
          { status: 400 }
        )
      }

      const apiKey = decryptSecret(channelAccount.accessTokenEncrypted)

      // List accounts from Zernio to verify connection
      const { accounts } = await listAccounts(apiKey, provider)
      const accountIdFromCallback = callbackParams.accountId?.trim()
      const usernameFromCallback = callbackParams.username?.trim()
      const connectedAccount =
        accounts.find((account) => accountIdFromCallback && (account._id === accountIdFromCallback || account.accountId === accountIdFromCallback)) ??
        accounts.find((account) => usernameFromCallback && account.username === usernameFromCallback) ??
        accounts[0]

      if (!connectedAccount) {
        return NextResponse.json(
          { error: `${platform} akkaunt Zernio da topilmadi` },
          { status: 400 }
        )
      }

      // Update ChannelAccount with connected account info
      await prisma.channelAccount.update({
        where: { id: channelAccount.id },
        data: {
          status: "connected",
          externalId: connectedAccount.accountId || connectedAccount._id,
          name: `${platform.charAt(0).toUpperCase() + platform.slice(1)}: ${connectedAccount.username || connectedAccount.displayName || "Connected"}`,
          credentials: {
            ...(typeof channelAccount.credentials === "object" &&
            channelAccount.credentials !== null
              ? channelAccount.credentials
              : {}),
            zernioAccountId: connectedAccount._id,
            zernioSocialAccountId: connectedAccount.accountId ?? null,
            zernioUsername: connectedAccount.username,
            zernioDisplayName: connectedAccount.displayName,
          },
        },
      })

      await prisma.channelAccountMember.upsert({
        where: {
          workspaceId_channelAccountId_userId: {
            workspaceId,
            channelAccountId: channelAccount.id,
            userId,
          },
        },
        create: {
          workspaceId,
          channelAccountId: channelAccount.id,
          userId,
          linkedByUserId: userId,
        },
        update: {
          linkedByUserId: userId,
        },
      })

      void notifyIntegrationActivity({
        event: "connected",
        provider: platform,
        channelAccountId: channelAccount.id,
        workspaceId,
        actorUserId: userId,
        status: "connected",
        reason: `${platform}_zernio_connected`,
      }).catch((error) => {
        logger.warn(
          { err: error, channelAccountId: channelAccount.id },
          `[monitoring-bot] failed to report Zernio ${platform} connect`
        )
      })

      void syncConnectedZernioInboxes({
        workspaceId,
        limitAccounts: 20,
        conversationLimit: 100,
        messageLimit: 100,
      }).catch((error) => {
        logger.warn(
          { err: error, channelAccountId: channelAccount.id },
          `[zernio] failed to run initial ${platform} inbox sync`
        )
      })

      return NextResponse.json({
        success: true,
        step: "connected",
        account: {
          id: channelAccount.id,
          name: connectedAccount.username || connectedAccount.displayName,
          platform,
        },
      })
    } catch (error) {
      logger.error({ err: error }, `Zernio ${platform} callback error`)
      const message =
        error instanceof Error ? error.message : "Callback xatoligi"
      return NextResponse.json({ error: message }, { status: 400 })
    }
  }

  return NextResponse.json({ error: "Invalid step" }, { status: 400 })
}
