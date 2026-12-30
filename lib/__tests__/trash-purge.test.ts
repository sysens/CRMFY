import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/client"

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
const queueAdd = vi.hoisted(() => vi.fn())
vi.mock("@/lib/server/queue", () => ({ createQueue: () => ({ add: queueAdd }) }))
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
import { LIVE_PARENT_TASK_WHERE } from "@/lib/server/services/task/task.repository"

function resetTx() {
  for (const model of ["contact", "deal", "task", "pipeline", "stage", "webform", "note", "lead", "automationRule", "application", "customFieldValue", "crmEntityDetails"]) {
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

  it("keeps a contact that still has applications, because deleting it would cascade to them", async () => {
    tx.contact.findMany.mockResolvedValueOnce([
      { id: "c-used", workspaceId: "ws-1" },
      { id: "c-free", workspaceId: "ws-1" },
    ])
    tx.application.findMany.mockResolvedValueOnce([{ contactId: "c-used" }])
    tx.contact.deleteMany.mockResolvedValueOnce({ count: 1 })

    const result = await permanentlyDeleteTrashItems(asTx(), "contact", ["c-used", "c-free"], "ws-1")

    expect(result).toEqual({ count: 1, skipped: [{ id: "c-used", referencedBy: ["application"] }] })
    expect(tx.contact.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["c-free"] }, workspaceId: "ws-1", deletedAt: { not: null } },
    })
  })

  it("deletes the trashed tasks and notes of a deal before the deal itself", async () => {
    tx.deal.deleteMany.mockResolvedValueOnce({ count: 1 })

    const result = await permanentlyDeleteTrashItems(asTx(), "deal", ["deal-1"], "ws-1")

    expect(result).toEqual({ count: 1, skipped: [] })
    const children = {
      where: {
        workspaceId: "ws-1",
        dealId: { in: ["deal-1"] },
        deal: { deletedAt: { not: null } },
        deletedAt: { not: null },
      },
    }
    expect(tx.task.deleteMany).toHaveBeenCalledWith(children)
    expect(tx.note.deleteMany).toHaveBeenCalledWith(children)
    const dealOrder = tx.deal.deleteMany.mock.invocationCallOrder[0]
    expect(tx.task.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(dealOrder)
    expect(tx.note.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(dealOrder)
  })

  it("deletes the tasks hidden together with a trashed lead or contact, but not those of a deal or another lead", async () => {
    await permanentlyDeleteTrashItems(asTx(), "lead", ["lead-1"], "ws-1")
    expect(tx.task.deleteMany).toHaveBeenLastCalledWith({
      where: {
        workspaceId: "ws-1",
        deletedAt: null,
        dealId: null,
        leadId: { in: ["lead-1"] },
        lead: { deletedAt: { not: null } },
      },
    })
    expect(tx.task.deleteMany.mock.invocationCallOrder[0]).toBeLessThan(tx.lead.deleteMany.mock.invocationCallOrder[0])

    tx.contact.findMany.mockResolvedValueOnce([{ id: "c-1", workspaceId: "ws-1" }])
    await permanentlyDeleteTrashItems(asTx(), "contact", ["c-1"], "ws-1")
    expect(tx.task.deleteMany).toHaveBeenLastCalledWith({
      where: {
        workspaceId: "ws-1",
        deletedAt: null,
        dealId: null,
        leadId: null,
        contactId: { in: ["c-1"] },
        contact: { deletedAt: { not: null } },
      },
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

  it("restores the tasks and notes that were trashed together with the deal", async () => {
    const deletedAt = new Date("2026-10-01T10:00:00.123Z")
    tx.deal.findMany
      .mockResolvedValueOnce([{ id: "deal-1", pipelineId: "pipe-1", stageId: "stage-1" }])
      .mockResolvedValueOnce([{ id: "deal-1", deletedAt }])
    tx.pipeline.findMany.mockResolvedValueOnce([{ id: "pipe-1" }])
    tx.stage.findMany.mockResolvedValueOnce([{ id: "stage-1" }])
    tx.deal.updateMany.mockResolvedValueOnce({ count: 1 })

    const result = await restoreTrashItems(asTx(), "deal", ["deal-1"], "ws-1")

    expect(result.count).toBe(1)
    const cascade = { where: { workspaceId: "ws-1", dealId: "deal-1", deletedAt }, data: { deletedAt: null } }
    expect(tx.task.updateMany).toHaveBeenCalledWith(cascade)
    expect(tx.note.updateMany).toHaveBeenCalledWith(cascade)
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

  it("blocks restoring a contact whose phone or email is used by another contact", async () => {
    tx.contact.updateMany.mockRejectedValueOnce(
      new PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" })
    )
    await expect(restoreTrashItems(asTx(), "contact", ["c1"], "ws-1")).rejects.toMatchObject({
      name: "TrashRestoreBlockedError",
      blockedIds: ["c1"],
    })
  })

  it("moves a restored lead out of a stage that was deleted meanwhile", async () => {
    tx.lead.findMany.mockResolvedValueOnce([{ status: "stage-old" }, { status: "stage-live" }, { status: "NEW" }])
    const pipeline = { deletedAt: null }
    tx.stage.findMany
      .mockResolvedValueOnce([
        { id: "stage-old", pipelineId: "pipe-1", stageType: "normal", deletedAt: new Date(), pipeline },
        { id: "stage-live", pipelineId: "pipe-1", stageType: "normal", deletedAt: null, pipeline },
      ])
      .mockResolvedValueOnce([
        { id: "stage-won", stageType: "won" },
        { id: "stage-live", stageType: "normal" },
      ])

    await restoreTrashItems(asTx(), "lead", ["lead-1", "lead-2"], "ws-1")

    const moves = tx.lead.updateMany.mock.calls.filter(([args]) => args.data.status)
    expect(moves).toHaveLength(1)
    expect(moves[0][0]).toMatchObject({ where: { status: "stage-old" }, data: { status: "stage-live" } })
    expect(tx.lead.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { deletedAt: null } }))
  })

  it("moves a restored lead to NEW when the whole pipeline of its stage is gone", async () => {
    tx.lead.findMany.mockResolvedValueOnce([{ status: "stage-old" }])
    tx.stage.findMany.mockResolvedValueOnce([
      { id: "stage-old", pipelineId: "pipe-1", stageType: "normal", deletedAt: null, pipeline: { deletedAt: new Date() } },
    ])

    await restoreTrashItems(asTx(), "lead", ["lead-1"], "ws-1")

    expect(tx.lead.updateMany.mock.calls[0][0].data.status).toBe("NEW")
  })

  it("refuses to restore a note whose every parent is in the trash", async () => {
    const trashed = { deletedAt: new Date() }
    const live = { deletedAt: null }
    tx.note.findMany.mockResolvedValueOnce([
      { id: "note-hidden", deal: trashed, lead: null, contact: null },
      { id: "note-visible", deal: trashed, lead: null, contact: live },
    ])

    await expect(restoreTrashItems(asTx(), "note", ["note-hidden", "note-visible"], "ws-1")).rejects.toMatchObject({
      name: "TrashRestoreBlockedError",
      blockedIds: ["note-hidden"],
    })
    expect(tx.note.updateMany).not.toHaveBeenCalled()
  })

  it("refuses to restore a task that would stay hidden because its deal, lead or contact is in the trash", async () => {
    tx.task.findMany.mockResolvedValueOnce([{ id: "task-1" }])

    await expect(restoreTrashItems(asTx(), "task", ["task-1"], "ws-1")).rejects.toMatchObject({ blockedIds: ["task-1"] })
    expect(tx.task.findMany.mock.calls[0][0].where.NOT).toBe(LIVE_PARENT_TASK_WHERE)
    expect(tx.task.updateMany).not.toHaveBeenCalled()
  })
})

describe("files of permanently deleted records", () => {
  const DOMAIN = "https://files.example.test"
  const deletedBefore = new Date("2026-10-02T00:00:00.000Z")

  /** Savatchadagi kontaktlar; `survivors` — o'chirish paytida tiklangani uchun bazada qoladiganlari */
  function trashedContacts(ids: string[], survivors: string[] = []) {
    let deleted = false
    tx.contact.findMany.mockImplementation(
      async (args: { select?: { avatarUrl?: boolean; workspaceId?: boolean }; where?: { id?: { in?: string[] } } }) => {
        if (args.select?.avatarUrl) return ids.map((id) => ({ avatarUrl: `${DOMAIN}/ws-1/whatsapp/avatars/${id}.jpg` }))
        if (!args.select?.workspaceId) return []
        const rows = deleted ? survivors : ids
        return rows
          .filter((id) => !args.where?.id?.in || args.where.id.in.includes(id))
          .map((id) => ({ id, workspaceId: "ws-1" }))
      }
    )
    tx.contact.deleteMany.mockImplementation(async () => {
      deleted = true
      return { count: ids.length - survivors.length }
    })
    tx.customFieldValue.findMany.mockImplementation(async (args: { where: { entityId: { in: string[] } } }) =>
      args.where.entityId.in.map((id) => ({
        valueString: "pasport.pdf",
        valueJson: { url: `${DOMAIN}/uploads/ws-1/${id}.pdf`, text: "pasport.pdf" },
      }))
    )
  }

  beforeEach(() => {
    vi.clearAllMocks()
    resetTx()
    vi.stubEnv("R2_PUBLIC_DOMAIN", DOMAIN)
  })
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("returns the uploads and the picture, and removes the field values and details", async () => {
    trashedContacts(["c1"])

    const result = await permanentlyDeleteTrashItems(asTx(), "contact", ["c1"], "ws-1")

    expect(result.fileKeys).toEqual(["uploads/ws-1/c1.pdf", "ws-1/whatsapp/avatars/c1.jpg"])
    const where = { workspaceId: "ws-1", entityType: "contact", entityId: { in: ["c1"] } }
    expect(tx.customFieldValue.deleteMany).toHaveBeenCalledWith({ where })
    expect(tx.crmEntityDetails.deleteMany).toHaveBeenCalledWith({ where })
  })

  it("does not touch the fields of a record that was restored meanwhile", async () => {
    trashedContacts(["c1", "c2"], ["c2"])

    const result = await permanentlyDeleteTrashItems(asTx(), "contact", ["c1", "c2"], "ws-1")

    expect(result.fileKeys).toContain("uploads/ws-1/c1.pdf")
    expect(result.fileKeys).not.toContain("uploads/ws-1/c2.pdf")
    expect(tx.customFieldValue.deleteMany.mock.calls[0][0].where.entityId).toEqual({ in: ["c1"] })
  })

  it.each(["deal", "lead"] as const)("returns the uploads of a %s", async (type) => {
    tx[type].findMany.mockResolvedValueOnce([{ id: "x1", workspaceId: "ws-1" }])
    tx[type].deleteMany.mockResolvedValueOnce({ count: 1 })
    tx.customFieldValue.findMany.mockResolvedValueOnce([{ valueString: `${DOMAIN}/uploads/ws-1/x1.pdf`, valueJson: null }])

    const result = await permanentlyDeleteTrashItems(asTx(), type, ["x1"], "ws-1")

    expect(result.fileKeys).toEqual(["uploads/ws-1/x1.pdf"])
    expect(tx.customFieldValue.findMany.mock.calls[0][0].where.entityType).toBe(type)
  })

  it("schedules the files after the automatic purge is committed", async () => {
    trashedContacts(["c1"])
    prismaMock.$transaction = vi.fn(async (fn: (client: unknown) => Promise<unknown>) => {
      const result = await fn(tx)
      expect(queueAdd).not.toHaveBeenCalled()
      return result
    })

    await purgeOldTrash(deletedBefore)

    expect(queueAdd).toHaveBeenCalledTimes(1)
    expect(queueAdd.mock.calls[0][1]).toEqual({
      workspaceId: "ws-1",
      keys: ["uploads/ws-1/c1.pdf", "ws-1/whatsapp/avatars/c1.jpg"],
    })
  })

  it("schedules nothing when the automatic purge is rolled back", async () => {
    trashedContacts(["c1"])
    recordAuditLog.mockRejectedValue(new Error("audit failed"))

    await purgeOldTrash(deletedBefore)
    recordAuditLog.mockReset()

    expect(queueAdd).not.toHaveBeenCalled()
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
    tx.contact.findMany.mockImplementation(async (args: { select?: { workspaceId?: boolean }; where?: { id?: { in?: string[] } } }) => {
      if (args.where?.id?.in) return args.where.id.in.map((id) => ({ id, workspaceId: "ws-1" }))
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
