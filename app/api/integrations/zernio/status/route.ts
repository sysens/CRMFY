import { NextRequest, NextResponse } from "next/server"

import { prisma } from "@/lib/server/db"
import { getAuth } from "@/lib/server/auth"
import { validateCsrfToken } from "@/lib/server/csrf"
import { Provider } from "@/lib/shared/prisma-enums"
import { decryptSecret } from "@/lib/server/crypto"
import { logger } from "@/lib/server/logger"
import { hasIntegrationSettingsAccessForAuth } from "@/lib/server/permissions"
import {
  listAccounts,
  deleteAccount,
  ZernioApiError,
  type ZernioAccount,
  type ZernioPlatform,
} from "@/lib/server/zernio-client"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { readZernioCredentials } from "@/lib/server/zernio-inbox-config"
import { softDisconnectChannelAccount } from "../../_lib/channel-account-lifecycle"

const PLATFORM_MAP: Record<string, Provider> = {
  instagram: Provider.instagram,
  facebook: Provider.facebook,
  tiktok: Provider.tiktok,
}

/**
 * Zernio orqali ulangan platformalar statusi.
 * ?platform=instagram|facebook|tiktok parametri bilan chaqiriladi.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await getAuth(req)
    if (!auth || !auth.workspace) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    if (
      !auth.membership ||
      !(await hasIntegrationSettingsAccessForAuth(auth, "view"))
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 })
    }

    const platform = req.nextUrl.searchParams.get("platform") as ZernioPlatform | null
    if (!platform || !PLATFORM_MAP[platform]) {
      return NextResponse.json(
        { error: "Platform parametri kerak (instagram|facebook|tiktok)" },
        { status: 400 }
      )
    }

    // Ulash va uzish shu huquqni talab qiladi: karta usiz tugma ko'rsatmaydi
    const canManage = await hasIntegrationSettingsAccessForAuth(auth, "edit")

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        provider: PLATFORM_MAP[platform],
        // Soft-disconnected rows only keep history; they are not an active integration.
        status: { not: "disconnected" },
      },
      orderBy: { createdAt: "desc" },
    })

    if (!account) {
      return NextResponse.json({ account: null, hasApiKey: false, canManage })
    }

    const credentials = readZernioCredentials(account.credentials)
    let hasApiKey = credentials.zernioApiKey
    // Uzilish faqat javobda ko'rsatiladi: qator va tashqi ID o'zgarmaydi, qayta ulansa suhbatlar tarixi davom etadi.
    let status = account.status

    let zernioAccount: ZernioAccount | null = null
    if (account.status === "connected" && hasApiKey) {
      try {
        const apiKey = decryptSecret(account.accessTokenEncrypted)
        const { accounts } = await listAccounts(apiKey, platform)
        const matchByStored =
          typeof credentials.zernioAccountId === "string" ||
          typeof credentials.zernioSocialAccountId === "string" ||
          Boolean(account.externalId?.trim())

        zernioAccount =
          accounts.find(
            (item) =>
              Boolean(credentials.zernioAccountId && item._id === credentials.zernioAccountId) ||
              Boolean(
                credentials.zernioSocialAccountId &&
                  item.accountId === credentials.zernioSocialAccountId
              ) ||
              Boolean(
                account.externalId?.trim() &&
                  (item.accountId === account.externalId || item._id === account.externalId)
              )
          ) ?? null

        if (
          matchByStored &&
          (!zernioAccount || zernioAccount.isActive === false || zernioAccount.needsReconnection)
        ) {
          status = "error"
        }
      } catch (error) {
        if (error instanceof ZernioApiError && error.status === 401) {
          // API kalit bekor qilingan: kartochka yangi kalit so'rashi kerak.
          status = "error"
          hasApiKey = false
        } else {
          logger.warn({ err: error, channelAccountId: account.id }, "[zernio] live status check failed")
        }
      }
    }

    return NextResponse.json({
      account: {
        id: account.id,
        name: account.name,
        status,
        externalId: account.externalId,
        username: credentials.zernioUsername,
        displayName: credentials.zernioDisplayName,
        createdAt: account.createdAt.toISOString(),
        zernioAccountId: credentials.zernioAccountId,
      },
      hasApiKey,
      canManage,
      zernioAccount,
    })
  } catch (err) {
    logger.error({ err }, "Zernio status error")
    return NextResponse.json(
      { error: "Serverda xatolik" },
      { status: 500 }
    )
  }
}

/**
 * Zernio orqali ulangan platformani uzish.
 * ?platform=instagram|facebook|tiktok parametri bilan chaqiriladi.
 */
export async function DELETE(req: NextRequest) {
  try {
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
      return NextResponse.json(
        { error: "Invalid CSRF token" },
        { status: 403 }
      )
    }

    const platform = req.nextUrl.searchParams.get("platform") as ZernioPlatform | null
    if (!platform || !PLATFORM_MAP[platform]) {
      return NextResponse.json(
        { error: "Platform parametri kerak" },
        { status: 400 }
      )
    }

    const account = await prisma.channelAccount.findFirst({
      where: {
        workspaceId: auth.workspace.id,
        provider: PLATFORM_MAP[platform],
        status: { not: "disconnected" },
      },
      orderBy: { createdAt: "desc" },
    })

    if (!account) {
      return NextResponse.json(
        { error: `${platform} akkaunt topilmadi` },
        { status: 404 }
      )
    }

    // Zernio dan ham uzish
    const credentials = readZernioCredentials(account.credentials)
    if (credentials.zernioApiKey && credentials.zernioAccountId) {
      try {
        // Boshqa workspace ham shu Zernio akkauntini ishlatayotgan bo'lsa, uning kanali o'chib ketmasin.
        const usedElsewhere = await prisma.channelAccount.findFirst({
          where: {
            provider: account.provider,
            workspaceId: { not: auth.workspace.id },
            status: { not: "disconnected" },
            credentials: { path: ["zernioAccountId"], equals: credentials.zernioAccountId },
          },
          select: { id: true },
        })
        if (!usedElsewhere) {
          await deleteAccount(decryptSecret(account.accessTokenEncrypted), credentials.zernioAccountId)
        }
      } catch (error) {
        logger.warn(
          { err: error },
          `Zernio ${platform} account delete warning`
        )
        // Davom etamiz — lokal uzishni bajaramiz
      }
    }

    // Soft disconnect: keep the row so conversations/messages survive; tokens are wiped.
    await softDisconnectChannelAccount({
      workspaceId: auth.workspace.id,
      channelAccountId: account.id,
    })

    void notifyIntegrationActivity({
      event: "disconnected",
      provider: platform,
      channelAccountId: account.id,
      workspaceId: auth.workspace.id,
      actorUserId: auth.user.id,
      status: "disconnected",
      reason: `${platform}_zernio_disconnected`,
    }).catch((error) => {
      logger.warn(
        { err: error, channelAccountId: account.id },
        `[monitoring-bot] failed to report Zernio ${platform} disconnect`
      )
    })

    return NextResponse.json({ success: true })
  } catch (err) {
    logger.error({ err }, "Zernio disconnect error")
    return NextResponse.json(
      { error: "Serverda xatolik" },
      { status: 500 }
    )
  }
}
