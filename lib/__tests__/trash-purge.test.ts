import { beforeEach, describe, expect, it, vi } from "vitest"

type Fn = ReturnType<typeof vi.fn>

function delegate() {
  return {
    findMany: vi.fn().mockResolvedValue([]),
    updateMany: vi.fn().mockResolvedValue({ count: 0 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
  }
}

const tx = vi.hoisted(() => ({}) as Record<string, Record<string, Fn>>)
const prismaMock = vi.hoisted(() => ({}) as Record<string, unknown>)

vi.mock("@/lib/server/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))
const recordAuditLog = vi.hoisted(() => vi.fn())
vi.mock("@/lib/server/audit-logger", () => ({
  AuditAction: { PURGE: "PURGE", DELETE: "DELETE", RESTORE: "RESTORE" },
  recordAuditLog,
}))

import {
  permanentlyDeleteTrashItems,
  purgeOldTrash,
  restoreTrashItems,
  TrashRestoreBlockedError,
} from "@/lib/server/trash"
import type { TransactionClient } from "@/lib/server/db/transaction-client"

function resetTx() {
  for (const model of ["contact", "deal", "task", "pipeline", "stage", "webform", "note", "lead", "automationRule"]) {
    tx[model] = delegate()
  }
  Object.assign(prismaMock, tx, {
    $transaction: vi.fn(async (fn: (client: unknown) => Promise<unknown>) => fn(tx)),
  })
}

const asTx = () => tx as unknown as TransactionClient

describe("permanentlyDeleteTrashItems", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetTx()
  })

  it("skips stages still referenced by any deal (incl. soft-deleted) and deletes the rest", async () => {
    tx.stage.findMany.mockResolvedValueOnce([
      { id: "stage-used", workspaceId: "ws-1" },
      { id: "stage-free", workspaceId: "ws-1" },
    ])
    tx.deal.findMany.mockResolvedValueOnce([{ stageId: "stage-used" }])
    tx.stage.deleteMany.mockResolvedValueOnce({ count: 1 })

    const result = await permanentlyDeleteTrashItems(asTx(), "stage", ["stage-used", "stage-free"], "ws-1")

    // Deal reference check must NOT filter out soft-deleted deals.
    const dealWhere = tx.deal.findMany.mock.calls[0][0].where
    expect(dealWhere).toEqual({ workspaceId: "ws-1", stageId: { in: ["stage-used", "stage-free"] } })
    expect(result.skipped).toEqual([{ id: "stage-used", referencedBy: ["deal"] }])
    expect(result.count).toBe(1)
    expect(tx.stage.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["stage-free"] }, workspaceId: "ws-1", deletedAt: { not: null } },
    })
  })

  it("skips pipelines whose stages are referenced by webforms and does not delete anything", async () => {
    tx.pipeline.findMany.mockResolvedValueOnce([{ id: "pipe-1", workspaceId: "ws-1" }])
    // stage list of the pipeline
    tx.stage.findMany.mockResolvedValueOnce([{ id: "stage-a", pipelineId: "pipe-1" }])
    // webform.findMany: 1st call → pipeline refs (none), 2nd call → stage refs
    tx.webform.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ stageId: "stage-a" }])

    const result = await permanentlyDeleteTrashItems(asTx(), "pipeline", ["pipe-1"], "ws-1")

    expect(result.count).toBe(0)
    expect(result.skipped).toEqual([{ id: "pipe-1", referencedBy: ["webform"] }])
    expect(tx.pipeline.deleteMany).not.toHaveBeenCalled()
  })

  it("deletes non-structural types directly, scoped to workspace and trash state", async () => {
    tx.note.deleteMany.mockResolvedValueOnce({ count: 2 })
    const result = await permanentlyDeleteTrashItems(asTx(), "note", ["n1", "n2"], "ws-1")
    expect(result).toEqual({ count: 2, skipped: [] })
    expect(tx.note.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["n1", "n2"] }, workspaceId: "ws-1", deletedAt: { not: null } },
    })
  })
})

describe("restoreTrashItems", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetTx()
  })

  it("refuses to restore a deal whose stage is still deleted", async () => {
    tx.deal.findMany.mockResolvedValueOnce([{ id: "deal-1", pipelineId: "pipe-1", stageId: "stage-1" }])
    tx.pipeline.findMany.mockResolvedValueOnce([{ id: "pipe-1" }])
    tx.stage.findMany.mockResolvedValueOnce([]) // stage-1 deleted

    await expect(restoreTrashItems(asTx(), "deal", ["deal-1"], "ws-1")).rejects.toBeInstanceOf(
      TrashRestoreBlockedError
    )
    expect(tx.deal.updateMany).not.toHaveBeenCalled()
  })

  it("restores a stage when its pipeline is live", async () => {
    tx.stage.findMany
      .mockResolvedValueOnce([{ id: "stage-1", pipelineId: "pipe-1" }])
    tx.pipeline.findMany.mockResolvedValueOnce([{ id: "pipe-1" }])
    tx.stage.updateMany.mockResolvedValueOnce({ count: 1 })

    const result = await restoreTrashItems(asTx(), "stage", ["stage-1"], "ws-1")
    expect(result.count).toBe(1)
  })

  it("restores contacts without parent checks", async () => {
    tx.contact.updateMany.mockResolvedValueOnce({ count: 1 })
    const result = await restoreTrashItems(asTx(), "contact", ["c1"], "ws-1")
    expect(result.count).toBe(1)
    expect(tx.contact.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["c1"] }, workspaceId: "ws-1", deletedAt: { not: null } },
      data: { deletedAt: null },
    })
  })
})

describe("purgeOldTrash", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resetTx()
  })

  it("purges children before parents and falls back to item-by-item on FK failures", async () => {
    const order: string[] = []
    for (const model of ["note", "task", "deal", "webform", "lead", "contact", "stage", "pipeline"]) {
      tx[model].findMany.mockImplementation(async (args: { select?: { workspaceId?: boolean } }) => {
        if (args?.select?.workspaceId) order.push(model)
        return []
      })
    }
    tx.contact.findMany.mockImplementation(async (args: { select?: { workspaceId?: boolean }; where?: { id?: unknown } }) => {
      if (args?.select?.workspaceId && !args.where?.id) {
        order.push("contact")
        return [
          { id: "c1", workspaceId: "ws-1" },
          { id: "c2", workspaceId: "ws-1" },
        ]
      }
      return []
    })
    tx.contact.deleteMany
      .mockRejectedValueOnce(new Error("FK restrict")) // batch
      .mockResolvedValueOnce({ count: 1 }) // c1
      .mockRejectedValueOnce(new Error("FK restrict")) // c2 still referenced

    const count = await purgeOldTrash(new Date("2026-10-02T00:00:00.000Z"))

    expect(order).toEqual(["note", "task", "deal", "webform", "lead", "contact", "stage", "pipeline"])
    expect(count).toBe(1)
    expect(tx.contact.deleteMany).toHaveBeenCalledTimes(3)
    // Automatic purge is audited as PURGE inside the same transaction.
    expect(recordAuditLog).toHaveBeenCalledTimes(1)
    expect(recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "PURGE",
        entityType: "contact",
        workspaceId: "ws-1",
        payload: expect.objectContaining({ candidateIds: ["c1"], count: 1 }),
      }),
      expect.objectContaining({ strict: true })
    )
  })
})
