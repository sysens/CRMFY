import { logger } from "./logger"

type HttpSmsSendParams = {
  apiKey: string
  from: string
  to: string
  content: string
  encrypted?: boolean
  requestId?: string
  sendAt?: string
}

type HttpSmsSendResponse = {
  id?: string
  requestId?: string
}

export async function sendHttpsmsMessage(params: HttpSmsSendParams): Promise<HttpSmsSendResponse> {
  const payload = {
    from: params.from,
    to: params.to,
    content: params.content,
    encrypted: params.encrypted ?? false,
    request_id: params.requestId,
    send_at: params.sendAt,
  }

  const res = await fetch("https://api.httpsms.com/v1/messages/send", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  })

  const body = await res.json().catch(() => ({}))

  if (!res.ok) {
    const message =
      (body as { message?: string }).message ||
      (body as { error?: string }).error ||
      "httpsms_send_failed"
    logger.error({ status: res.status, message }, "[httpsms] send failed")
    throw new Error(message)
  }

  const data = (body as { data?: { id?: string; request_id?: string } }).data

  return {
    id: data?.id,
    requestId: data?.request_id ?? params.requestId,
  }
}
