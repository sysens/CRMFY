import { META_GRAPH_API, MetaErrorResponse } from "./meta.types"

export async function sendInstagramMessage(
  igUserId: string,
  recipientId: string,
  text: string,
  accessToken: string
): Promise<{ message_id: string }> {
  const url = `${META_GRAPH_API}/${igUserId}/messages`

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as MetaErrorResponse
    throw new Error(error.error?.message || "Xabar yuborishda xatolik")
  }

  return response.json()
}

export async function sendFacebookMessage(
  pageId: string,
  recipientId: string,
  text: string,
  accessToken: string
): Promise<{ message_id: string }> {
  const url = `${META_GRAPH_API}/${pageId}/messages`

  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      recipient: { id: recipientId },
      message: { text },
      messaging_type: "RESPONSE",
    }),
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as MetaErrorResponse
    throw new Error(error.error?.message || "Xabar yuborishda xatolik")
  }

  return response.json()
}
