import { describe, expect, it, vi } from "vitest"

import { syncZernioMessage, type ZernioSyncChannelAccount } from "@/lib/server/zernio-inbox-persistence"
import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { Provider } from "@/lib/shared/prisma-enums"

const account: ZernioSyncChannelAccount = {
  id: "ca-1",
  workspaceId: "ws-1",
  userId: null,
  provider: Provider.instagram,
  externalId: "social-1",
  accessTokenEncrypted: "key",
  credentials: { zernioApiKey: true },
}

const message = {
  id: "msg-1",
  conversationId: "zc-1",
  accountId: "social-1",
  platform: "instagram",
  direction: "incoming",
  message: "salom",
  createdAt: "2026-01-01T00:00:00.000Z",
}

function txMock(params: { insertedCount: number }) {
  const saved = {
    id: "m-1",
    direction: "in",
    text: "salom",
    mediaUrl: null,
    mediaType: null,
    mediaGroupId: null,
    createdAt: new Date("2026-01-01T00:00:00.000Z"),
  }
  const tx = {
    message: {
      findUnique: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(saved),
      createMany: vi.fn().mockResolvedValue({ count: params.insertedCount }),
      create: vi.fn(),
      update: vi.fn(),
    },
  }
  return tx
}

describe("syncZernioMessage inside an interactive transaction", () => {
  it("inserts with ON CONFLICT DO NOTHING instead of catching P2002", async () => {
    const tx = txMock({ insertedCount: 1 })

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", message)

    expect(tx.message.create).not.toHaveBeenCalled()
    expect(tx.message.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true })
    )
    expect(outcome.createdIncoming).toBe(true)
    expect(outcome.newRealtimeMessage?.id).toBe("m-1")
  })

  it("treats a concurrently inserted duplicate as already synced", async () => {
    const tx = txMock({ insertedCount: 0 })

    const outcome = await syncZernioMessage(tx as unknown as TransactionClient, account, "conv-1", message)

    expect(outcome).toEqual({ createdIncoming: false })
    // existing-check + no read-back
    expect(tx.message.findUnique).toHaveBeenCalledTimes(1)
  })
})
