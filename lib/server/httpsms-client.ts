import { logger } from "./logger"

type HttpSmsSendParams = {
  apiKey: string
  from: string
  to: string
  content: string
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
    // Matn shifrlanmagan yuboriladi: true bo'lsa httpSMS uni tayyor shifr deb qabul qiladi va mijozga buzuq matn boradi.
    encrypted: false,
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
    throw Object.assign(new Error(message), { status: res.status })
  }

  const data = (body as { data?: { id?: string; request_id?: string } } | null)?.data
  if (!data?.id) {
    logger.error({ status: res.status }, "[httpsms] unexpected answer")
    throw Object.assign(new Error("httpSMS SMS'ni qabul qilganini tasdiqlamadi"), { status: res.status })
  }

  return {
    id: data.id,
    requestId: data.request_id ?? params.requestId,
  }
}

/** Saqlashdan oldingi tekshiruv: API key ishlaydimi va raqam shu httpSMS hisobida bormi. Xato matnini yoki null qaytaradi. */
export async function checkHttpsmsAccount(params: { apiKey: string; phoneNumber: string }): Promise<string | null> {
  try {
    const query = new URLSearchParams({ query: params.phoneNumber })
    const res = await fetch(`https://api.httpsms.com/v1/phones?${query}`, {
      headers: { "x-api-key": params.apiKey },
      signal: AbortSignal.timeout(10_000),
    })
    if (res.status === 401) {
      return "httpSMS API Key noto'g'ri. httpSMS panelidan Account API Key oling."
    }
    if (!res.ok) throw new Error(`httpsms responded ${res.status}`)

    const body = (await res.json()) as { data?: Array<{ phone_number?: string }> | null }
    const registered = body.data?.some((phone) => phone.phone_number === params.phoneNumber)
    return registered
      ? null
      : `${params.phoneNumber} raqami bu httpSMS hisobida topilmadi. Avval telefoningizda httpSMS ilovasiga kiring.`
  } catch (error) {
    logger.warn({ err: error }, "[httpsms] account check failed")
    return "httpSMS bilan bog'lanib bo'lmadi, keyinroq qayta urining"
  }
}
