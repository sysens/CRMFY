import { prisma } from "@/lib/server/db"
import { createQueue } from "@/lib/server/queue"

import type { UtelWebhookPayload } from "./types"
import { processUtelWebhook } from "./webhook-handler"

/** Saqlab bo'lmagan webhook'lar: Utel ularni qayta yuborishni va'da qilmaydi, shuning uchun o'zimiz qayta urinamiz. */
export const UTEL_WEBHOOK_RETRY_QUEUE = "utel-webhook-retry"

export type UtelWebhookRetryJob = { accountId: string; payload: UtelWebhookPayload }

const RETRY_DELAY_MS = 5_000
/** Navbat oraliqlari bilan ~10 daqiqa: baza qayta ishga tushishiga yetadi. */
const MAX_ATTEMPTS = 8

const retryQueue = createQueue<UtelWebhookRetryJob>(UTEL_WEBHOOK_RETRY_QUEUE)

export async function enqueueUtelWebhookRetry(job: UtelWebhookRetryJob): Promise<void> {
  await retryQueue.add("retry-utel-webhook", job, { delay: RETRY_DELAY_MS, maxAttempts: MAX_ATTEMPTS })
}

export async function processUtelWebhookRetryJob({ accountId, payload }: UtelWebhookRetryJob): Promise<void> {
  const account = await prisma.utelAccount.findFirst({ where: { id: accountId, status: { not: "disconnected" } } })
  if (account) await processUtelWebhook({ account, payload, isRetry: true })
}
