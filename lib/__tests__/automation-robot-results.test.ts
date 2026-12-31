import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { JsonObject } from "@/lib/shared/json"
import type { AutomationContext } from "../server/automations/types"

type StoredKey = {
  workspaceId_entityType_entityId_detailsType: { entityType: string; entityId: string; detailsType: string }
}

const mocks = vi.hoisted(() => ({
  stored: [] as Array<{ entityType: string; entityId: string; detailsType: string; valuesJson: object }>,
  prisma: {
    task: { create: vi.fn() },
    deal: { update: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), findFirst: vi.fn() },
    contact: { findFirst: vi.fn(), update: vi.fn() },
    lead: { updateMany: vi.fn() },
    user: { findMany: vi.fn() },
    workspaceMember: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn() },
    pipeline: { findFirst: vi.fn(async () => null) },
    crmEntityDetails: { findMany: vi.fn(), findUnique: vi.fn(), upsert: vi.fn() },
    crmPaymentLink: {
      findMany: vi.fn(async () => []),
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }) => ({ ...data, id: "link-1" })),
    },
    $transaction: vi.fn(),
  },
  emitEvent: vi.fn(),
  broadcastRealtime: vi.fn(),
  recordTimelineEvent: vi.fn(),
  recordAuditLog: vi.fn(),
  sendWorkspaceEmail: vi.fn(),
  createNotifications: vi.fn(),
  resolveAutomationRecipients: vi.fn(),
  assertNoIdentifierConflicts: vi.fn(),
  notifyTaskAssignment: vi.fn(),
  fetch: vi.fn(),
}))

vi.mock("../server/db", () => ({ prisma: mocks.prisma }))
vi.mock("../server/db/cache", () => ({ invalidateEntityCache: vi.fn() }))
vi.mock("../server/events", () => ({ emitEvent: mocks.emitEvent, recordTimelineEvent: mocks.recordTimelineEvent }))
vi.mock("../server/audit-logger", () => ({ recordAuditLog: mocks.recordAuditLog }))
vi.mock("../server/workspace-email", () => ({ sendWorkspaceEmail: mocks.sendWorkspaceEmail }))
vi.mock("../server/notifications", () => ({ createNotifications: mocks.createNotifications }))
vi.mock("../server/automations/employee-alerts", () => ({
  AUTOMATION_NOTIFICATION_TYPE: "AUTOMATION",
  resolveAutomationRecipients: mocks.resolveAutomationRecipients,
}))
vi.mock("../server/contacts", () => ({
  assertNoIdentifierConflicts: mocks.assertNoIdentifierConflicts,
  getWorkspacePhoneCountry: vi.fn(async () => "UZ"),
  normalizeEmail: (email: string) => email.trim().toLowerCase(),
  normalizePhone: (phone: string) => `+998${phone.replace(/\D/g, "").slice(-9)}`,
}))
vi.mock("../server/email-tracking", () => ({ buildTrackedEmailHtml: ({ html }: { html: string }) => html }))
vi.mock("../server/webhooks", () => ({ enqueueWebhookDelivery: vi.fn() }))
vi.mock("../server/outbound", () => ({ enqueueOutboundMessage: vi.fn() }))
vi.mock("../server/realtime", () => ({ broadcastToWorkspace: vi.fn(), broadcastRealtime: mocks.broadcastRealtime }))
vi.mock("../server/services/deal/deal.service", () => ({ invalidateDealCaches: vi.fn() }))
vi.mock("../server/services/task/task.service", () => ({ taskService: { notifyTaskAssignment: mocks.notifyTaskAssignment } }))
vi.mock("../server/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() } }))
vi.mock("../server/queue", () => ({ createQueue: vi.fn(() => ({ add: vi.fn() })) }))
vi.mock("../server/redis", () => ({ redis: { set: vi.fn(async () => "OK") } }))

import { runActionsSequentially } from "../server/automations/actions"

const context: AutomationContext = {
  ctx: {
    workspaceId: "ws-1",
    dealId: "deal-1",
    stageId: "stage-1",
    event: { name: "deal.stage_changed", workspaceId: "ws-1", entityType: "deal", entityId: "deal-1", payload: {} },
  },
  rule: {
    id: "rule-1",
    workspaceId: "ws-1",
    pipelineId: "pipe-1",
    stageId: "stage-1",
    triggerType: "stage_entry",
    triggerConfigJson: { stageId: "stage-1" },
    enabled: true,
  },
  deal: {
    id: "deal-1",
    workspaceId: "ws-1",
    stageId: "stage-1",
    pipelineId: "pipe-1",
    contactId: "contact-1",
    ownerId: "user-1",
    tags: [],
  },
}

async function run(...actions: Array<[type: string, configJson: JsonObject]>) {
  await runActionsSequentially(
    actions.map(([type, configJson], order) => ({
      id: `action-${order}`,
      workspaceId: "ws-1",
      ruleId: "rule-1",
      type,
      configJson,
      order,
    })),
    context
  )
}

const timeline = () => mocks.recordTimelineEvent.mock.calls.map(([event]) => event)
const timelineOf = (type: string) => timeline().find((event) => event.type === type)
const auditPayload = () => mocks.recordAuditLog.mock.calls.at(-1)?.[0].payload

describe("robot amallari natijasi", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.stored.length = 0
    vi.stubGlobal("fetch", mocks.fetch)
    vi.stubEnv("TELEGRAM_NOTIFY_BOT_TOKEN", "test-bot")
    mocks.prisma.$transaction.mockImplementation(
      async (work: Promise<unknown>[] | ((tx: typeof mocks.prisma) => Promise<unknown>)) =>
        typeof work === "function" ? work(mocks.prisma) : Promise.all(work)
    )
    mocks.prisma.deal.findFirst.mockResolvedValue({
      title: "IELTS_kurs",
      valueCents: 500000,
      currency: "UZS",
      stage: { name: "Yangi" },
      contact: { name: "Ali_Valiyev", phone: "+998901234567", email: "ali@example.com" },
      owner: { name: "Dilshod" },
    })
    mocks.prisma.contact.findFirst.mockResolvedValue({ email: "ali@example.com" })
    mocks.sendWorkspaceEmail.mockResolvedValue({ success: true, accountId: "mail-1" })
    mocks.prisma.crmEntityDetails.findMany.mockImplementation(async ({ where }) =>
      mocks.stored.filter((row) => where.entityType.in.includes(row.entityType) && row.entityId === where.entityId)
    )
    const findStored = (where: StoredKey) => {
      const key = where.workspaceId_entityType_entityId_detailsType
      return mocks.stored.find(
        (row) =>
          row.entityType === key.entityType && row.entityId === key.entityId && row.detailsType === key.detailsType
      )
    }
    mocks.prisma.crmEntityDetails.findUnique.mockImplementation(async ({ where }) => findStored(where) ?? null)
    mocks.prisma.crmEntityDetails.upsert.mockImplementation(async ({ where, create, update }) => {
      const existing = findStored(where)
      if (existing) existing.valuesJson = update.valuesJson
      else mocks.stored.push(create)
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  describe("send_email", () => {
    it("kontakt tokenini manzilga aylantiradi va satrlarni saqlaydi", async () => {
      await run(["send_email", { to: "{{contact.email}}", subject: "Salom", body: "Salom {{contact.name}}\nTo'lov kuni" }])

      expect(mocks.sendWorkspaceEmail).toHaveBeenCalledWith(
        expect.objectContaining({ to: "ali@example.com", html: "Salom Ali_Valiyev<br>\nTo'lov kuni" })
      )
      expect(auditPayload()).toMatchObject({ status: "success" })
    })

    it("yuborilmagan xatni bajarildi deb ko'rsatmaydi", async () => {
      mocks.sendWorkspaceEmail.mockResolvedValue({ success: false, error: "smtp_down" })

      await run(["send_email", { to: "ali@example.com", subject: "Salom", body: "Matn" }])

      // Bitta xato - tarixda bitta yozuv
      expect(timeline()).toEqual([
        expect.objectContaining({
          type: "automation.email_failed",
          payload: expect.objectContaining({ reason: "smtp_down" }),
        }),
      ])
      expect(auditPayload()).toMatchObject({ status: "failed" })
      expect(mocks.emitEvent).not.toHaveBeenCalled()
    })
  })

  describe("send_telegram_to_employee", () => {
    const config = { title: "Yangi bitim", message: "{{contact.name}} yozdi", recipientType: "responsible" }

    beforeEach(() => {
      mocks.resolveAutomationRecipients.mockResolvedValue([{ userId: "user-1" }, { userId: "user-2" }])
      mocks.prisma.user.findMany.mockResolvedValue([
        { id: "user-1", telegramChatId: "111111" },
        { id: "user-2", telegramChatId: null },
      ])
    })

    it("matnni Markdown'siz yuboradi va faqat yetib bormagan xodimga tizim ichida xabar beradi", async () => {
      mocks.fetch.mockResolvedValue({ ok: true })

      await run(["send_telegram_to_employee", config])

      expect(JSON.parse(mocks.fetch.mock.calls[0]?.[1].body)).toEqual({
        chat_id: "111111",
        text: "Yangi bitim\n\nAli_Valiyev yozdi",
      })
      expect(mocks.createNotifications.mock.calls[0]?.[0]).toEqual([
        expect.objectContaining({ userId: "user-2", body: "Ali_Valiyev yozdi" }),
      ])
      expect(timelineOf("automation.telegram_sent")?.payload).toMatchObject({ recipientCount: 1 })
    })

    it("hech kimga yetib bormasa xato deb belgilaydi", async () => {
      mocks.fetch.mockResolvedValue({ ok: false, status: 400 })

      await run(["send_telegram_to_employee", { ...config, fallbackInAppNotification: false }])

      expect(timelineOf("automation.telegram_sent")).toBeUndefined()
      expect(auditPayload()).toMatchObject({ status: "failed", error: "telegram_not_delivered" })
    })
  })

  it("reklama hodisasini yuborildi deb yozmaydi", async () => {
    await run(["send_ad_event", { platform: "facebook", eventName: "Purchase" }])

    expect(timeline().map((event) => event.type)).toEqual(["automation.ad_event_skipped"])
    expect(auditPayload()).toMatchObject({ status: "skipped", reason: "ad_provider_not_configured" })
  })

  it("kutilmagan xatoning xom matnini tarixga yozmaydi", async () => {
    mocks.prisma.workspaceMember.findUnique.mockResolvedValue({ userId: "user-1" })
    mocks.prisma.task.create.mockRejectedValueOnce(new Error("Invalid `prisma.task.create()` invocation in C:\\app\\actions.ts"))

    await run(["create_task", { type: "call", dueInMinutes: 5 }])

    expect(timelineOf("automation.failed")?.payload).toMatchObject({ error: "internal_error" })
    expect(auditPayload()).toMatchObject({ status: "failed", error: expect.stringContaining("prisma.task.create") })
  })

  it("qabul qiluvchisi yo'q robot tarixda sababi bilan ko'rinadi", async () => {
    mocks.resolveAutomationRecipients.mockResolvedValue([])

    await run(["send_notification", { title: "T", message: "M", recipientType: "responsible_manager" }])

    expect(timelineOf("automation.skipped")?.payload).toMatchObject({ reason: "no_recipients" })
    expect(auditPayload()).toMatchObject({ status: "skipped", reason: "no_recipients" })
  })

  it("robot bergan vazifa haqida mas'ulga xabar boradi", async () => {
    mocks.prisma.workspaceMember.findUnique.mockResolvedValue({ userId: "user-1" })
    mocks.prisma.task.create.mockResolvedValueOnce({ id: "task-1", title: null, type: "call" })

    await run(["create_task", { type: "call", dueInMinutes: 5 }])

    expect(mocks.notifyTaskAssignment).toHaveBeenCalledExactlyOnceWith({
      workspaceId: "ws-1",
      taskId: "task-1",
      title: "Yangi vazifa",
      userIds: ["user-1"],
    })
  })

  it("mas'ul topilmasa vazifa yaratilmagani tarixda ko'rinadi", async () => {
    mocks.prisma.workspaceMember.findUnique.mockResolvedValue(null)

    await run(["create_task", { type: "call", dueInMinutes: 5 }])

    expect(mocks.prisma.task.create).not.toHaveBeenCalled()
    expect(timelineOf("automation.task_skipped")?.payload).toMatchObject({ reason: "owner_not_found" })
    expect(auditPayload()).toMatchObject({ status: "skipped", reason: "owner_not_found" })
  })

  it("o'chirilgan lid haqida ochiq doskalarga xabar beradi, topilmagani haqida bermaydi", async () => {
    mocks.prisma.lead.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 })

    await run(["delete_generic_crm_item", { entityType: "lead", entityId: "lead-9" }])
    expect(mocks.broadcastRealtime).toHaveBeenCalledWith("ws-1", {
      type: "lead.updated",
      payload: { leadId: "lead-9", sourceTs: expect.any(Number) },
    })

    await run(["delete_generic_crm_item", { entityType: "lead", entityId: "lead-9" }])
    expect(mocks.broadcastRealtime).toHaveBeenCalledTimes(1)
    expect(timelineOf("automation.crm_item_missing")).toBeTruthy()
  })

  describe("navbat bilan biriktirish", () => {
    const action: [string, JsonObject] = ["assign_round_robin_online", { roleName: "Operator", requireOnline: false }]

    beforeEach(() => {
      mocks.prisma.workspaceMember.findMany.mockResolvedValue([
        { id: "m-2", userId: "user-2", lastAssignedAt: null, createdAt: new Date() },
      ])
    })

    it("egasiz bitimni biriktiradi va mas'ul o'zgargani haqida hodisa yuboradi", async () => {
      await run(action)

      expect(mocks.prisma.deal.updateMany).toHaveBeenCalledWith({
        where: { id: "deal-1", workspaceId: "ws-1", ownerId: null },
        data: { ownerId: "user-2" },
      })
      expect(mocks.emitEvent).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "deal.owner_changed",
          payload: expect.objectContaining({ fromUserId: null, toUserId: "user-2" }),
        })
      )
    })

    const expectSkipped = () => {
      expect(mocks.prisma.workspaceMember.update).not.toHaveBeenCalled()
      expect(mocks.emitEvent).not.toHaveBeenCalled()
      expect(timeline()).toEqual([
        expect.objectContaining({
          type: "automation.round_robin_skipped",
          payload: expect.objectContaining({ reason: "lead_not_eligible" }),
        }),
      ])
    }

    it("mas'uli bor bitimni egasidan olmaydi", async () => {
      mocks.prisma.deal.findFirst.mockResolvedValue({ id: "deal-1", workspaceId: "ws-1", ownerId: "user-9" })

      await run(action)

      expect(mocks.prisma.deal.updateMany).not.toHaveBeenCalled()
      expectSkipped()
    })

    it("shu orada boshqa robot biriktirgan bitimga tegmaydi", async () => {
      mocks.prisma.deal.updateMany.mockResolvedValueOnce({ count: 0 })

      await run(action)

      expectSkipped()
    })
  })

  describe("saqlangan qiymatlar", () => {
    it("hisob-kitob natijasini keyingi amal {{var.*}} orqali ishlatadi", async () => {
      await run(
        ["update_variable", { name: "chegirma foizi", value: "10" }],
        ["calculate_math_operation", { operation: "multiply", left: "{{deal.value}}", right: "{{var.chegirma foizi}}", resultKey: "jami" }],
        ["add_timeline_comment", { comment: "Jami: {{var.jami}}" }]
      )

      expect(timelineOf("automation.comment_added")?.payload).toMatchObject({ comment: "Jami: 50000" })
    })

    it("son bo'lmagan qiymatda hisoblamaydi", async () => {
      await run(["calculate_math_operation", { operation: "add", left: "{{contact.name}}", right: 1, resultKey: "jami" }])

      expect(auditPayload()).toMatchObject({ status: "failed", error: "math_operand_invalid" })
      expect(mocks.stored).toEqual([])
    })

    it("kasr natijada ortiqcha dum qoldirmaydi", async () => {
      await run(
        ["calculate_math_operation", { operation: "add", left: 0.1, right: 0.2, resultKey: "jami" }],
        ["add_timeline_comment", { comment: "{{var.jami}}" }]
      )

      expect(timelineOf("automation.comment_added")?.payload).toMatchObject({ comment: "0.3" })
    })

    it("qiymatlarni o'qib bo'lmasa faqat shu amal xato bo'ladi, qoida qayta ishga tushmaydi", async () => {
      mocks.prisma.crmEntityDetails.findMany.mockRejectedValueOnce(new Error("db_down"))

      await run(
        ["add_timeline_comment", { comment: "Kod: {{var.kod}}" }],
        ["add_timeline_comment", { comment: "Keyingi amal" }]
      )

      expect(timeline().map((event) => event.type)).toEqual(["automation.failed", "automation.comment_added"])
      expect(mocks.recordAuditLog.mock.calls.map(([entry]) => entry.payload.status)).toEqual(["failed", "success"])
    })

    it("kalitsiz ro'yxat elementini shu bitimning o'zi o'qiy oladi", async () => {
      await run(
        ["create_list_item", { listKey: "arizalar", valuesText: "holat=yangi" }],
        ["get_list_item_information", { listKey: "arizalar", fields: ["holat"] }],
        ["add_timeline_comment", { comment: "Holat: {{runtime.holat}}" }]
      )

      expect(timelineOf("automation.list_item_missing")).toBeUndefined()
      expect(timelineOf("automation.comment_added")?.payload).toMatchObject({ comment: "Holat: yangi" })
    })
  })

  describe("ketma-ket amallar", () => {
    // Bitim qatori: har bir amal o'zidan oldingisi yozgan holatni ko'rishi kerak
    beforeEach(() => {
      let row = { ...context.deal, title: "Kurs", valueCents: 90000, currency: "USD", owner: { name: "Dilshod" } }
      mocks.prisma.deal.findFirst.mockImplementation(async () => row)
      mocks.prisma.deal.update.mockImplementation(async ({ data }) => (row = { ...row, ...data }))
      mocks.prisma.workspaceMember.findUnique.mockImplementation(async ({ where }) => ({
        userId: where.workspaceId_userId.userId,
      }))
      mocks.prisma.task.create.mockImplementation(async ({ data }) => ({ ...data, id: "task-1" }))
    })

    it("ikkinchi teg birinchisini o'chirib yubormaydi", async () => {
      await run(["add_tag", { tag: "vip" }], ["add_tag", { tag: "ielts" }], ["remove_tag", { tag: "vip" }])

      expect(mocks.prisma.deal.update.mock.calls.map(([{ data }]) => data.tags)).toEqual([["vip"], ["vip", "ielts"], ["ielts"]])
    })

    it("mas'ul almashgandan keyingi vazifa yangi mas'ulga tushadi", async () => {
      await run(["assign_user", { userId: "user-2" }], ["create_task", { type: "call", dueInMinutes: 5 }])

      expect(mocks.prisma.task.create.mock.calls[0]?.[0].data.ownerId).toBe("user-2")
    })

    it("to'lov havolasini keyingi robot mijozga yubora oladi", async () => {
      await run(
        ["create_payment_link", { titleTemplate: "To'lov", amountCents: 0 }],
        ["add_timeline_comment", { comment: "Havola: {{runtime.paymentLink}}" }]
      )

      expect(timelineOf("automation.comment_added")?.payload.comment).toMatch(/^Havola: .*\/api\/public\/payments\/.+/)
    })
  })

  describe("mijoz ma'lumotlari", () => {
    it("bo'sh qator kontaktni o'chirmaydi, telefon matn bo'lib qoladi", async () => {
      await run(["update_contact", { valuesText: "name=\nemail=\nphone=0901234567" }])

      expect(mocks.prisma.contact.update.mock.calls[0]?.[0].data).toEqual({ phone: "+998901234567" })
    })

    it("noto'g'ri telefon va boshqa kontaktning raqamini yozmaydi", async () => {
      await run(["update_contact", { valuesText: "phone=abc" }])
      expect(auditPayload()).toMatchObject({ status: "failed", error: "contact_phone_invalid" })

      mocks.assertNoIdentifierConflicts.mockRejectedValueOnce(new Error("Bu telefon boshqa kontaktga tegishli"))
      await run(["update_contact", { valuesText: "phone=901234567" }])
      expect(auditPayload()).toMatchObject({ status: "failed", error: "Bu telefon boshqa kontaktga tegishli" })
      expect(mocks.prisma.contact.update).not.toHaveBeenCalled()
    })

    it("kompaniya rekvizitlarini qisman yangilaganda qolganini saqlaydi", async () => {
      await run(
        ["update_company", { valuesText: "inn=007123456\nmanzil=Toshkent" }],
        ["update_company", { valuesText: "manzil=Samarqand\ninn=" }]
      )

      expect(mocks.stored).toHaveLength(1)
      expect(mocks.stored[0]?.valuesJson).toEqual({ inn: "007123456", manzil: "Samarqand" })
    })

    it("tafsilotlarni tahrirlashda bo'sh qator saqlangan rekvizitni o'chirmaydi", async () => {
      await run(
        ["update_entity_details", { valuesText: "companyName=Alfa\ntaxId=007" }],
        ["update_entity_details", { valuesText: "companyName=\ntaxId=008" }]
      )

      expect(mocks.stored).toHaveLength(1)
      expect(mocks.stored[0]?.valuesJson).toEqual({ companyName: "Alfa", taxId: "008" })
    })
  })
})
