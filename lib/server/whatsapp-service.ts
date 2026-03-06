import { logger } from "./logger"

const WHATSAPP_SERVICE_URL =
  process.env.WHATSAPP_SERVICE_URL ||
  (process.env.NODE_ENV !== "production" ? "http://localhost:3001" : "")
const INTERNAL_SECRET = process.env.INTERNAL_SECRET

async function callWhatsAppService<T>(
  endpoint: string,
  method: "GET" | "POST" = "POST",
  body?: Record<string, unknown>
): Promise<T> {
  if (!INTERNAL_SECRET) {
    throw new Error("INTERNAL_SECRET must be set for WhatsApp service")
  }
  const url = `${WHATSAPP_SERVICE_URL}${endpoint}`
  
  const response = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Internal-Secret": INTERNAL_SECRET,
    },
    body: body ? JSON.stringify(body) : undefined,
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`WhatsApp service error: ${response.status} - ${error}`)
  }

  return response.json()
}

export async function connectWhatsApp(channelAccountId: string, workspaceId: string) {
  return callWhatsAppService<{ success: boolean }>("/api/whatsapp/connect", "POST", {
    channelAccountId,
    workspaceId,
  })
}

export async function sendWhatsAppMessageViaService(
  channelAccountId: string,
  chatId: string,
  text: string,
  media?: {
    url: string
    mediaType: string
    fileName?: string
  }
) {
  return callWhatsAppService<{ success: boolean; messageId?: string }>("/api/whatsapp/send", "POST", {
    channelAccountId,
    chatId,
    text,
    media,
  })
}

export async function getWhatsAppStatus(channelAccountId: string) {
  return callWhatsAppService<{ connected: boolean; user?: unknown }>(
    `/api/whatsapp/status/${channelAccountId}`,
    "GET"
  )
}

export async function getWhatsAppQR(channelAccountId: string) {
  return callWhatsAppService<{ qrCode: string | null; status: string }>(
    `/api/whatsapp/qr/${channelAccountId}`,
    "GET"
  )
}

export async function disconnectWhatsApp(channelAccountId: string) {
  return callWhatsAppService<{ success: boolean }>("/api/whatsapp/disconnect", "POST", {
    channelAccountId,
  })
}

export function isWhatsAppServiceConfigured(): boolean {
  return !!process.env.WHATSAPP_SERVICE_URL
}

export async function checkWhatsAppServiceHealth(): Promise<boolean> {
  try {
    const response = await fetch(`${WHATSAPP_SERVICE_URL}/health`, {
      signal: AbortSignal.timeout(5000),
    })
    return response.ok
  } catch (error) {
    logger.warn({ err: error }, "WhatsApp service health check failed")
    return false
  }
}
