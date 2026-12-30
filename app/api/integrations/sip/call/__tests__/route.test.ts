import { NextRequest } from "next/server"
import { beforeEach, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  contact: vi.fn(),
  deal: vi.fn(),
  hasResourceAction: vi.fn(),
  canAccessEntity: vi.fn(),
  originate: vi.fn(async () => ({ success: true })),
}))

vi.mock("@/lib/server/auth", () => ({
  getAuth: vi.fn(async () => ({
    user: { id: "user-1" },
    workspace: { id: "ws-1" },
    membership: { role: "member" },
  })),
}))
vi.mock("@/lib/server/csrf", () => ({ validateCsrfToken: vi.fn(async () => ({ valid: true })) }))
vi.mock("@/lib/server/db", () => ({
  prisma: { contact: { findFirst: mocks.contact }, deal: { findFirst: mocks.deal } },
}))
vi.mock("@/lib/server/permissions", () => ({
  hasResourceActionForAuth: mocks.hasResourceAction,
  canAccessEntity: mocks.canAccessEntity,
}))
vi.mock("@/lib/server/telephony/sip.service", () => ({ originateSipCall: mocks.originate }))
vi.mock("@/lib/server/workspace-root-admin", () => ({ isWorkspaceRootAdmin: () => false }))

import { POST } from "@/app/api/integrations/sip/call/route"

const call = (body: object) =>
  POST(new NextRequest("http://localhost/api/integrations/sip/call", { method: "POST", body: JSON.stringify(body) }))

beforeEach(() => {
  vi.clearAllMocks()
  mocks.contact.mockResolvedValue({ ownerId: "user-1" })
  mocks.deal.mockResolvedValue({ ownerId: "user-1" })
  mocks.hasResourceAction.mockResolvedValue(true)
  mocks.canAccessEntity.mockResolvedValue(true)
})

it("calls a contact the employee may open", async () => {
  expect((await call({ contactId: "c-1" })).status).toBe(200)
  expect(mocks.contact).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: "c-1", workspaceId: "ws-1", deletedAt: null } })
  )
  expect(mocks.originate).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "ws-1", contactId: "c-1" }))
})

it.each([
  ["a colleague's contact", { contactId: "c-1" }, () => mocks.canAccessEntity.mockResolvedValue(false)],
  ["contacts without the view permission", { contactId: "c-1" }, () => mocks.hasResourceAction.mockResolvedValue(false)],
  ["a colleague's deal", { dealId: "d-1" }, () => mocks.canAccessEntity.mockResolvedValue(false)],
  ["a deleted or foreign contact", { contactId: "c-1" }, () => mocks.contact.mockResolvedValue(null)],
])("does not call %s", async (_name, body, deny) => {
  deny()

  expect((await call(body)).status).toBe(404)
  expect(mocks.originate).not.toHaveBeenCalled()
})
