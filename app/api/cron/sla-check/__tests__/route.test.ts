import { expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const mocks = vi.hoisted(() => ({ findMany: vi.fn(), createNotifications: vi.fn(async (rows: unknown[]) => rows) }))

vi.mock("@/lib/server/db", () => ({
  prisma: { conversation: { findMany: mocks.findMany, updateMany: vi.fn() } },
}))
vi.mock("@/lib/server/automations/timers", () => ({ enqueueDueChatTimeouts: vi.fn(async () => {}) }))
vi.mock("@/lib/server/events", () => ({ emitEvent: vi.fn() }))
vi.mock("@/lib/server/notifications", () => ({ createNotifications: mocks.createNotifications }))
vi.mock("@/lib/server/realtime", () => ({ broadcastRealtime: vi.fn() }))
vi.mock("@/lib/server/cron-auth", () => ({ verifyCronAuth: () => null }))
vi.mock("@/lib/server/workspace-automation-settings", () => ({
  listLeadSlaEnabledWorkspaceIds: async (ids: string[]) => ids,
}))

import { GET } from "@/app/api/cron/sla-check/route"

it("names the waiting customer: name, then phone, then the raw chat id", async () => {
  const chat = (id: string, contact: { name: string | null; phone: string | null } | null) => ({
    id,
    workspaceId: "ws-1",
    externalChatId: "998901234506",
    assignedUserId: "user-1",
    dealId: null,
    leadId: null,
    slaBreachAt: null,
    contact,
  })
  mocks.findMany.mockResolvedValue([
    chat("c1", { name: "Ali Valiyev", phone: "+998901112233" }),
    chat("c2", { name: " ", phone: "+998901112233" }),
    chat("c3", null),
  ])

  await GET(new NextRequest("http://localhost/api/cron/sla-check"))

  // Bloklangan va arxivlangan suhbatlar "breached" bo'lmaydi
  expect(mocks.findMany.mock.calls[0][0].where).toMatchObject({ blockedAt: null, archivedAt: null })
  expect(mocks.createNotifications.mock.calls[0][0]).toMatchObject([
    { body: "Ali Valiyev bilan suhbat belgilangan vaqtda qabul qilinmadi", link: "/inbox?id=c1" },
    { body: "+998901112233 bilan suhbat belgilangan vaqtda qabul qilinmadi" },
    { body: "998901234506 bilan suhbat belgilangan vaqtda qabul qilinmadi" },
  ])
})
