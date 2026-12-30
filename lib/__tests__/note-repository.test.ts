import { expect, it, vi } from "vitest"

const note = vi.hoisted(() => ({ findMany: vi.fn(async () => []), findFirst: vi.fn(async () => null) }))
vi.mock("@/lib/server/db", () => ({ prisma: { note } }))

import { findNoteById, findNotes } from "@/lib/server/services/note/note.repository"

it("savatchadagi eslatmalarni qaytarmaydi", async () => {
  await findNotes({ workspaceId: "ws-1", contactId: "c-1" })
  await findNoteById("n-1", "ws-1")

  expect(note.findMany).toHaveBeenCalledWith(
    expect.objectContaining({ where: { workspaceId: "ws-1", contactId: "c-1", deletedAt: null } })
  )
  expect(note.findFirst).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "n-1", workspaceId: "ws-1", deletedAt: null } })
  )
})
