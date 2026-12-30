import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server/db", () => ({ prisma: {} }))

import type { TransactionClient } from "@/lib/server/db/transaction-client"
import { restoreContactOnInbound } from "@/lib/server/services/contact/contact.repository"
import { Provider } from "@/lib/shared/prisma-enums"

const db = {
  contact: { findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  contactIdentity: { updateMany: vi.fn() },
  timelineEvent: { create: vi.fn() },
}
const restore = () =>
  restoreContactOnInbound(
    { workspaceId: "ws-1", contactId: "c-1", provider: Provider.instagram },
    db as unknown as TransactionClient
  )

describe("restoreContactOnInbound", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    db.contact.findUnique.mockResolvedValue({ phone: "+998901234567", email: null, deletedAt: new Date() })
    db.contact.findFirst.mockResolvedValue(null)
    db.contact.updateMany.mockResolvedValue({ count: 1 })
  })

  it("leaves a contact that is not in the trash alone", async () => {
    db.contact.findUnique.mockResolvedValue({ phone: null, email: null, deletedAt: null })

    expect(await restore()).toBe("c-1")
    expect(db.contact.updateMany).not.toHaveBeenCalled()
  })

  it("restores the contact and records why", async () => {
    expect(await restore()).toBe("c-1")

    expect(db.contact.updateMany).toHaveBeenCalledWith({
      where: { id: "c-1", workspaceId: "ws-1", deletedAt: { not: null } },
      data: { deletedAt: null },
    })
    expect(db.timelineEvent.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ entityId: "c-1", type: "contact.restored" }),
    })
  })

  it("moves the channel to the live contact that took the phone number", async () => {
    db.contact.findFirst.mockResolvedValue({ id: "c-2" })

    expect(await restore()).toBe("c-2")

    expect(db.contactIdentity.updateMany).toHaveBeenCalledWith({
      where: { workspaceId: "ws-1", contactId: "c-1", provider: "instagram" },
      data: { contactId: "c-2" },
    })
    expect(db.contact.updateMany).not.toHaveBeenCalled()
  })
})
