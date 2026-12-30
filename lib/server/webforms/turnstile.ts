import { logger } from "@/lib/server/logger"

interface TurnstileSiteConfig {
  required: boolean
  siteKey: string | null
}

interface TurnstileServerConfig extends TurnstileSiteConfig {
  secretKey: string | null
}

interface TurnstileVerifyResponse {
  success: boolean
  "error-codes"?: string[]
  challenge_ts?: string
  hostname?: string
  action?: string
  cdata?: string
}

interface VerifyTurnstileTokenOptions {
  expectedHostname?: string | null
  expectedAction?: string | null
  expectedCdata?: string | null
}

function parseBooleanEnv(value: string | undefined): boolean | null {
  if (!value) {
    return null
  }

  const normalized = value.trim().toLowerCase()
  if (normalized === "1" || normalized === "true" || normalized === "yes") {
    return true
  }

  if (normalized === "0" || normalized === "false" || normalized === "no") {
    return false
  }

  return null
}

export function getTurnstileSiteConfig(): TurnstileSiteConfig {
  const envOverride = parseBooleanEnv(process.env.WEBFORM_REQUIRE_TURNSTILE)
  const required = envOverride ?? process.env.NODE_ENV === "production"
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null

  return {
    required,
    siteKey,
  }
}

export function getTurnstileServerConfig(): TurnstileServerConfig {
  const siteConfig = getTurnstileSiteConfig()
  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim() || null

  return {
    ...siteConfig,
    secretKey,
  }
}

export function getTurnstileConfigError(): string | null {
  const config = getTurnstileServerConfig()

  if (!config.required) {
    return null
  }

  if (!config.siteKey || !config.secretKey) {
    return "TURNSTILE_SECRET_KEY va NEXT_PUBLIC_TURNSTILE_SITE_KEY sozlanmagan"
  }

  return null
}

export async function verifyTurnstileToken(
  token: string,
  remoteIp: string,
  options?: VerifyTurnstileTokenOptions
): Promise<{ success: true } | { success: false; errorCodes: string[] }> {
  const config = getTurnstileServerConfig()

  if (!config.required) {
    return { success: true }
  }

  if (!config.secretKey) {
    return { success: false, errorCodes: ["missing-turnstile-secret"] }
  }

  const formData = new URLSearchParams()
  formData.set("secret", config.secretKey)
  formData.set("response", token)
  if (remoteIp && remoteIp !== "unknown") {
    formData.set("remoteip", remoteIp)
  }

  let payload: TurnstileVerifyResponse
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: formData.toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    })

    if (!response.ok) {
      return { success: false, errorCodes: [`turnstile-http-${response.status}`] }
    }

    payload = (await response.json()) as TurnstileVerifyResponse
  } catch (error) {
    logger.warn({ err: error }, "[turnstile] verification request failed")
    return { success: false, errorCodes: ["turnstile-unavailable"] }
  }

  if (payload.success) {
    const expectedHostname = options?.expectedHostname?.trim().toLowerCase() || null
    const actualHostname = payload.hostname?.trim().toLowerCase() || null
    if (expectedHostname && actualHostname !== expectedHostname) {
      return { success: false, errorCodes: ["turnstile-hostname-mismatch"] }
    }

    const expectedAction = options?.expectedAction?.trim() || null
    const actualAction = payload.action?.trim() || null
    if (expectedAction && actualAction !== expectedAction) {
      return { success: false, errorCodes: ["turnstile-action-mismatch"] }
    }

    const expectedCdata = options?.expectedCdata?.trim() || null
    const actualCdata = payload.cdata?.trim() || null
    if (expectedCdata && actualCdata !== expectedCdata) {
      return { success: false, errorCodes: ["turnstile-cdata-mismatch"] }
    }

    return { success: true }
  }

  return {
    success: false,
    errorCodes: Array.isArray(payload["error-codes"]) ? payload["error-codes"] : ["turnstile-verification-failed"],
  }
}
