import { NextRequest, NextResponse } from "next/server"
import { prisma } from "@/lib/server/db"
import { Provider } from "@/lib/shared/prisma-enums"
import { decryptSecret } from "@/lib/server/crypto"
import { logger } from "@/lib/server/logger"
import { getAppUrlBase } from "@/lib/server/app-url"
import {
  listAccounts,
  type ZernioPlatform,
} from "@/lib/server/zernio-client"
import { notifyIntegrationActivity } from "@/lib/server/monitoring/activity-alerts"
import { consumeZernioConnectToken } from "@/lib/server/zernio-connect-token"
import { syncConnectedZernioInboxes } from "@/lib/server/zernio-inbox-sync"
import {
  finalizeZernioConnection,
  findZernioConnectedAccount,
  zernioConnectErrorMessage,
} from "../../_lib/zernio-account"

const PLATFORM_MAP: Record<string, Provider> = {
  instagram: Provider.instagram,
  facebook: Provider.facebook,
  tiktok: Provider.tiktok,
}

/**
 * Zernio OAuth callback.
 * Zernio OAuth jarayoni tugagandan keyin foydalanuvchini shu yerga redirect qiladi.
 * Biz akkaunt holatini tekshiramiz va settings sahifasiga qaytaramiz.
 */
export async function GET(req: NextRequest) {
  const appUrl = getAppUrlBase(
    process.env.NODE_ENV === "development" ? "http://localhost:3000" : ""
  )
  const settingsUrl = `${appUrl || ""}/settings?tab=integrations`

  const platform = req.nextUrl.searchParams.get("platform") as ZernioPlatform | null
  if (!platform || !PLATFORM_MAP[platform]) {
    return NextResponse.redirect(
      `${settingsUrl}&zernio=error&message=${encodeURIComponent("Platform noto'g'ri")}`
    )
  }

  const connectToken = await consumeZernioConnectToken(
    req.nextUrl.searchParams.get("crmfy_connect_token") ??
      req.nextUrl.searchParams.get("state")
  )
  if (!connectToken || connectToken.platform !== platform) {
    return NextResponse.redirect(
      `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent("Ulash sessiyasi eskirgan yoki noto'g'ri")}`
    )
  }

  const workspaceId = connectToken.workspaceId
  const userId = connectToken.userId

  const connectError = req.nextUrl.searchParams.get("error")
  if (connectError) {
    logger.warn(
      { workspaceId, platform, error: connectError, reason: req.nextUrl.searchParams.get("error_reason") },
      "[zernio] account connection was not completed"
    )
    return NextResponse.redirect(
      `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent(zernioConnectErrorMessage(connectError))}`
    )
  }

  try {
    const channelAccount = await prisma.channelAccount.findFirst({
      where: {
        id: connectToken.channelAccountId,
        workspaceId,
        provider: PLATFORM_MAP[platform],
      },
    })

    if (!channelAccount || !channelAccount.accessTokenEncrypted) {
      return NextResponse.redirect(
        `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent("Kanal topilmadi")}`
      )
    }

    const apiKey = decryptSecret(channelAccount.accessTokenEncrypted)

    // Zernio dan ulangan akkauntlarni tekshirish
    const { accounts } = await listAccounts(apiKey, platform)
    const connectedAccount = findZernioConnectedAccount(accounts, {
      accountId: req.nextUrl.searchParams.get("accountId"),
      username: req.nextUrl.searchParams.get("username"),
    })

    if (!connectedAccount) {
      return NextResponse.redirect(
        `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent(`${platform} akkaunt Zernio da topilmadi`)}`
      )
    }

    // ChannelAccount ni yangilash (uzilgan qatorni qayta ishlatadi — tarix saqlanadi)
    const finalized = await finalizeZernioConnection({
      workspaceId,
      provider: PLATFORM_MAP[platform],
      platform,
      setupAccount: channelAccount,
      connected: connectedAccount,
    })
    if (!finalized.ok) {
      return NextResponse.redirect(
        `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent(finalized.error)}`
      )
    }
    const connectedChannelAccount = finalized.account

    await prisma.channelAccountMember.upsert({
      where: {
        workspaceId_channelAccountId_userId: {
          workspaceId,
          channelAccountId: connectedChannelAccount.id,
          userId,
        },
      },
      create: {
        workspaceId,
        channelAccountId: connectedChannelAccount.id,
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
      channelAccountId: connectedChannelAccount.id,
      workspaceId,
      actorUserId: userId,
      status: "connected",
      reason: `${platform}_zernio_connected`,
    }).catch((error) => {
      logger.warn(
        { err: error, channelAccountId: connectedChannelAccount.id },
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
        { err: error, channelAccountId: connectedChannelAccount.id },
        `[zernio] failed to run initial ${platform} inbox sync`
      )
    })

    return NextResponse.redirect(
      `${settingsUrl}&zernio=success&platform=${platform}`
    )
  } catch (error) {
    logger.error({ err: error }, `Zernio ${platform} callback error`)
    const message =
      error instanceof Error ? error.message : "Callback xatoligi"
    return NextResponse.redirect(
      `${settingsUrl}&zernio=error&platform=${platform}&message=${encodeURIComponent(message)}`
    )
  }
}
