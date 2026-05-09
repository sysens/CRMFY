import crypto from "crypto"

import { deleteRedisValue, getRedisValue, setRedisValue } from "@/lib/server/redis"
import type { ZernioPlatform } from "@/lib/server/zernio-client"

const TOKEN_BYTES = 32
const TOKEN_TTL_SECONDS = 15 * 60
const TOKEN_PREFIX = "oauth:zernio:connect:"

export interface ZernioConnectTokenPayload {
  channelAccountId: string
  expiresAt: number
  platform: ZernioPlatform
  userId: string
  workspaceId: string
}

function tokenKey(token: string): string {
  return `${TOKEN_PREFIX}${crypto.createHash("sha256").update(token).digest("hex")}`
}

export async function createZernioConnectToken(
  payload: Omit<ZernioConnectTokenPayload, "expiresAt">
): Promise<string> {
  const token = crypto.randomBytes(TOKEN_BYTES).toString("hex")
  await setRedisValue(
    tokenKey(token),
    {
      ...payload,
      expiresAt: Date.now() + TOKEN_TTL_SECONDS * 1000,
    } satisfies ZernioConnectTokenPayload,
    TOKEN_TTL_SECONDS
  )
  return token
}

export async function consumeZernioConnectToken(
  token: string | null | undefined
): Promise<ZernioConnectTokenPayload | null> {
  const normalizedToken = token?.trim()
  if (!normalizedToken) {
    return null
  }

  const key = tokenKey(normalizedToken)
  const payload = await getRedisValue<ZernioConnectTokenPayload>(key)
  await deleteRedisValue(key)

  if (!payload || payload.expiresAt < Date.now()) {
    return null
  }

  return payload
}
