import { beforeEach, describe, expect, it, vi } from "vitest"

const { hash, redisEval, publish, createResponseWait, findAccount } = vi.hoisted(() => {
  const hash = new Map<string, number>()
  return {
    hash,
    // Runs the two scripts of telegram-metrics the way Redis does.
    redisEval: vi.fn(async (script: string, _keys: string[], args: string[]) => {
      if (script.includes("hgetall")) return [...hash].flatMap(([field, value]) => [field, String(value)])
      for (let i = 0; i < args.length; i += 2) hash.set(args[i], (hash.get(args[i]) ?? 0) + Number(args[i + 1]))
      return null
    }),
    publish: vi.fn(async (_channel: string, _message: string) => 1),
    createResponseWait: vi.fn(),
    findAccount: vi.fn(),
  }
})

vi.mock("@/lib/server/redis", () => ({ redis: { eval: redisEval } }))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))
vi.mock("@/lib/server/db", () => ({ prisma: { channelAccount: { findUnique: findAccount } } }))
vi.mock("@/lib/server/telegram/redis/publisher", () => ({ getReadyPublisher: async () => ({ publish }) }))
vi.mock("@/lib/server/telegram/redis/subscriber", () => ({ createResponseWait }))

import { getMetricsHandler, getMetricsJSONHandler } from "@/lib/server/telegram-metrics"
import { sendTelegramMessage } from "@/lib/server/telegram/messaging/sender"

const send = (response: Record<string, unknown>) => {
  createResponseWait.mockResolvedValue({ result: Promise.resolve({ ok: true, response }), cancel: vi.fn() })
  return sendTelegramMessage("acc-1", "42", "salom", "m-1")
}

describe("telegram metrics", () => {
  beforeEach(() => {
    hash.clear()
    vi.clearAllMocks()
    findAccount.mockResolvedValue({ workspaceId: "ws-1", status: "active" })
  })

  it("publishes the send at once and counts one failure per failed send", async () => {
    await send({ success: true, externalMessageId: 9 })
    await expect(send({ success: false, error: "CHAT_WRITE_FORBIDDEN" })).rejects.toThrow("CHAT_WRITE_FORBIDDEN")

    expect(publish.mock.calls.map(([channel]) => channel)).toEqual(["telegram:send", "telegram:send"])
    await vi.waitFor(async () => {
      expect((await getMetricsJSONHandler()).counters).toEqual({
        telegram_messages_sent_total: {
          '{status="success",workspace_id="ws-1"}': 1,
          '{status="failed",workspace_id="ws-1"}': 1,
        },
      })
    })
  })

  it("renders the shared numbers for Prometheus, buckets in rising order", async () => {
    hash.set('10|telegram_op_seconds|{operation="send"}', 2)
    hash.set('0.5|telegram_op_seconds|{operation="send"}', 1)
    hash.set('Infinity|telegram_op_seconds|{operation="send"}', 2)
    hash.set('sum|telegram_op_seconds|{operation="send"}', 3.25)
    hash.set('count|telegram_op_seconds|{operation="send"}', 2)

    const lines = (await getMetricsHandler()).split("\n")

    expect(lines).toContain('telegram_op_seconds_sum{operation="send"} 3.25')
    expect(lines).toContain('telegram_op_seconds_count{operation="send"} 2')
    expect(lines.filter((line) => line.startsWith("telegram_op_seconds_bucket")).map((line) => line.split("} ")[1])).toEqual(
      ["0", "0", "0", "0", "0", "0", "1", "0", "0", "0", "2", "2"]
    )
  })
})
