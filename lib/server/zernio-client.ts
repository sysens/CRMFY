/**
 * Zernio API Client
 *
 * Har bir kompaniya (workspace) o'zining Zernio API kalitini ishlatadi.
 * Instagram, TikTok va Facebook platformalari uchun yagona Zernio API orqali integratsiya.
 *
 * Docs: https://docs.zernio.com/platforms/instagram
 *       https://docs.zernio.com/platforms/facebook
 *       https://docs.zernio.com/platforms/tiktok
 */

import { logger } from "@/lib/server/logger"
import type { JsonObject, JsonValue } from "@/lib/shared/json"

const ZERNIO_BASE_URL = "https://zernio.com/api/v1"
const ZERNIO_REQUEST_TIMEOUT_MS = 15_000

export type ZernioPlatform = "instagram" | "facebook" | "tiktok"

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ZernioProfile {
  _id: string
  name: string
  color?: string
  isDefault?: boolean
}

export class ZernioApiError extends Error {
  constructor(
    public status: number,
    public data: Record<string, any>,
    message: string
  ) {
    super(message)
    this.name = "ZernioApiError"
  }
}

/** Foydalanuvchiga ko'rsatiladigan matn: Zernio javobining o'zi faqat log'da qoladi. */
export function zernioUserErrorMessage(error: unknown): string {
  if (error instanceof ZernioApiError && error.status === 402 && error.data?.code === "PAYMENT_REQUIRED") {
    return "2 tadan ortiq akkaunt ulash uchun Zernio'da to'lov usulini qo'shishingiz kerak (bepul limit tugagan)."
  }
  return "Zernio'ga ulanib bo'lmadi. Birozdan keyin qayta urinib ko'ring, takrorlansa API kalitni tekshiring"
}

export interface ZernioAccount {
  _id: string
  platform: ZernioPlatform
  accountId?: string
  username?: string
  displayName?: string
  profilePicture?: string
  status?: string
  /** false — Zernio'da akkaunt bor, lekin platforma bilan ulanishi uzilgan */
  isActive?: boolean
  /** true — platforma tokeni o'lgan, akkauntni qayta ulash kerak (isActive hali true bo'lishi mumkin) */
  needsReconnection?: boolean
}

export interface ZernioConnectUrlResult {
  authUrl: string
  state?: string
}

export interface ZernioFacebookPage {
  id: string
  name: string
}

export interface ZernioAccountHealth {
  _id: string
  platform: string
  status: string
  lastChecked?: string
}

// ─── Client ──────────────────────────────────────────────────────────────────

async function zernioFetch<T>(
  apiKey: string,
  path: string,
  options?: RequestInit
): Promise<T> {
  const url = `${ZERNIO_BASE_URL}${path}`
  const headers = new Headers(options?.headers)
  headers.set("Authorization", `Bearer ${apiKey}`)
  if (!(options?.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  const res = await fetch(url, {
    ...options,
    headers,
    // Zernio javob bermasa request handler/worker osilib qolmasligi uchun
    signal: options?.signal ?? AbortSignal.timeout(ZERNIO_REQUEST_TIMEOUT_MS),
  })

  const bodyText = await res.text().catch(() => "")
  if (!res.ok) {
    logger.error(
      { status: res.status, body: bodyText, path },
      "Zernio API error"
    )
    
    let errorData: Record<string, any> = {}
    try {
      if (bodyText) errorData = JSON.parse(bodyText)
    } catch {}

    throw new ZernioApiError(
      res.status,
      errorData,
      `Zernio API error (${res.status}): ${bodyText || res.statusText}`
    )
  }

  if (!bodyText) {
    return {} as T
  }

  return JSON.parse(bodyText) as T
}

// ─── Profiles ────────────────────────────────────────────────────────────────

export async function listProfiles(
  apiKey: string
): Promise<{ profiles: ZernioProfile[] }> {
  return zernioFetch<{ profiles: ZernioProfile[] }>(apiKey, "/profiles")
}

export async function getOrCreateDefaultProfile(
  apiKey: string
): Promise<ZernioProfile> {
  const { profiles } = await listProfiles(apiKey)
  const defaultProfile = profiles.find((p) => p.isDefault) || profiles[0]
  if (defaultProfile) return defaultProfile

  // Yangi profil yaratish
  const result = await zernioFetch<{ profile: ZernioProfile }>(
    apiKey,
    "/profiles",
    {
      method: "POST",
      body: JSON.stringify({ name: "CRMFY" }),
    }
  )
  return result.profile
}

// ─── Connect ─────────────────────────────────────────────────────────────────

export async function getConnectUrl(
  apiKey: string,
  platform: ZernioPlatform,
  profileId: string,
  redirectUrl: string,
  headless = true
): Promise<ZernioConnectUrlResult> {
  const params = new URLSearchParams({
    profileId,
    redirect_url: redirectUrl,
  })
  if (headless) {
    params.set("headless", "true")
  }
  return zernioFetch<ZernioConnectUrlResult>(
    apiKey,
    `/connect/${platform}?${params.toString()}`
  )
}

export async function getPendingOAuthData(
  apiKey: string,
  token: string
): Promise<JsonValue> {
  const params = new URLSearchParams({ token })
  return zernioFetch<JsonValue>(
    apiKey,
    `/connect/pending-data?${params.toString()}`
  )
}

// ─── Facebook Page Selection (Headless mode) ────────────────────────────────

export async function listFacebookPages(
  apiKey: string,
  profileId: string,
  tempToken: string
): Promise<{ pages: ZernioFacebookPage[] }> {
  const params = new URLSearchParams({ profileId, tempToken })
  return zernioFetch<{ pages: ZernioFacebookPage[] }>(
    apiKey,
    `/connect/facebook/select-page?${params.toString()}`
  )
}

export async function selectFacebookPage(
  apiKey: string,
  data: {
    profileId: string
    pageId: string
    tempToken: string
    userProfile: JsonObject
    redirectUrl: string
  }
): Promise<{
  redirect_url: string
  account: ZernioAccount
}> {
  return zernioFetch(apiKey, "/connect/facebook/select-page", {
    method: "POST",
    body: JSON.stringify({
      profileId: data.profileId,
      pageId: data.pageId,
      tempToken: data.tempToken,
      userProfile: data.userProfile,
      redirect_url: data.redirectUrl,
    }),
  })
}

// ─── Accounts ────────────────────────────────────────────────────────────────

export async function listAccounts(
  apiKey: string,
  platform?: ZernioPlatform
): Promise<{ accounts: ZernioAccount[] }> {
  const params = platform ? `?platform=${platform}` : ""
  return zernioFetch<{ accounts: ZernioAccount[] }>(
    apiKey,
    `/accounts${params}`
  )
}

export async function deleteAccount(
  apiKey: string,
  accountId: string
): Promise<void> {
  await zernioFetch<JsonObject>(apiKey, `/accounts/${accountId}`, {
    method: "DELETE",
  })
}

export async function getAccountsHealth(
  apiKey: string
): Promise<{ accounts: ZernioAccountHealth[] }> {
  return zernioFetch<{ accounts: ZernioAccountHealth[] }>(
    apiKey,
    "/accounts/health"
  )
}

// ─── Validate API Key ────────────────────────────────────────────────────────

/** false: Zernio kalitni rad etdi. Tarmoq xatosi, limit yoki Zernio'dagi uzilish esa xato bo'lib chiqadi. */
export async function validateApiKey(
  apiKey: string
): Promise<boolean> {
  try {
    await listProfiles(apiKey)
    return true
  } catch (error) {
    if (error instanceof ZernioApiError && (error.status === 401 || error.status === 403)) return false
    throw error
  }
}
