import { createHmac } from "node:crypto"

import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import type { WebhookIngestionWebform } from "@/lib/server/webforms/webhook-ingestion"
import { encryptWebformWebhookSecret } from "@/lib/server/webforms/webhook-auth"

import { POST } from "../route"

const mocks = vi.hoisted(() => ({
  findWebhookIngestionWebform: vi.fn(),
  getIP: vi.fn(() => "127.0.0.1"),
  insertAuthorizedLoadTestWebhookSubmission: vi.fn(),
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
  rateLimit: vi.fn(),
  transaction: vi.fn(),
  customFieldDefinitionFindMany: vi.fn(),
  findContactByIdentifiers: vi.fn(),
  upsertCustomFieldValues: vi.fn(),
  ensureLeadSource: vi.fn(),
  enqueueWebformSideEffectsOutbox: vi.fn(),
  redisSet: vi.fn(),
  redisDel: vi.fn(),
  tx: {
    contact: { create: vi.fn(), update: vi.fn() },
    workspaceMember: { findFirst: vi.fn() },
    lead: { create: vi.fn() },
    deal: { create: vi.fn() },
    webformSubmission: { create: vi.fn() },
    timelineEvent: { create: vi.fn() },
  },
}))

vi.mock("@/lib/server/contacts", () => ({
  findContactByIdentifiers: mocks.findContactByIdentifiers,
  normalizeEmail: vi.fn((value: string | null) => value),
  normalizePhone: vi.fn((value: string | null) => value),
}))

vi.mock("@/lib/server/custom-fields", () => ({
  upsertCustomFieldValues: mocks.upsertCustomFieldValues,
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $transaction: mocks.transaction,
    customFieldDefinition: {
      findMany: mocks.customFieldDefinitionFindMany,
    },
  },
}))

vi.mock("@/lib/server/lead-sources", () => ({
  ensureLeadSource: mocks.ensureLeadSource,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    error: mocks.loggerError,
    warn: mocks.loggerWarn,
    info: vi.fn(),
  },
}))

vi.mock("@/lib/server/outbox-events", () => ({
  enqueueWebformSideEffectsOutbox: mocks.enqueueWebformSideEffectsOutbox,
}))

vi.mock("@/lib/server/rate-limit", () => ({
  getIP: mocks.getIP,
  rateLimit: mocks.rateLimit,
}))

vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: mocks.redisSet,
    del: mocks.redisDel,
  },
  withRedisOperationTimeout: <T,>(operation: Promise<T>) => operation,
}))

vi.mock("@/lib/server/scoring", () => ({
  calculateLeadPriority: vi.fn(() => "medium"),
}))

vi.mock("@/lib/server/webforms/lead-status", () => ({
  deriveLeadStatusFromStage: vi.fn(() => "new"),
}))

vi.mock("@/lib/server/webforms/webhook-ingestion", () => ({
  findWebhookIngestionWebform: mocks.findWebhookIngestionWebform,
  insertAuthorizedLoadTestWebhookSubmission: mocks.insertAuthorizedLoadTestWebhookSubmission,
}))

const webform: WebhookIngestionWebform = {
  id: "wf_1",
  name: "Load test form",
  pipelineId: "pipe_1",
  stage: {
    id: "stage_1",
    name: "Yangi",
    stageType: "open",
  },
  stageId: "stage_1",
  workspaceId: "ws_1",
  fieldsJson: [
    { key: "name", label: "Ism", type: "text", required: true },
    { key: "shahar", label: "Shahar", type: "text" },
  ],
  webhookEnabled: true,
  webhookSecret: null,
  successRedirectUrl: null,
}

const WEBHOOK_SECRET = "route-test-webhook-secret"

const envSnapshot = {
  LOAD_TEST_ENABLED: process.env.LOAD_TEST_ENABLED,
  LOAD_TEST_SECRET: process.env.LOAD_TEST_SECRET,
  LOAD_TEST_WEBFORM_PAYLOAD_MODE: process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE,
  LOAD_TEST_WORKSPACE_ID: process.env.LOAD_TEST_WORKSPACE_ID,
}

function restoreEnv(): void {
  for (const [key, value] of Object.entries(envSnapshot)) {
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
}

function loadTestRequest(headers: Record<string, string>, body?: Record<string, string | number | boolean | null>) {
  return new NextRequest("http://localhost:3000/api/public/webforms/wf_1/webhook", {
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      "content-type": "application/json",
      "x-load-test-secret": "secret_1",
      ...headers,
    },
    method: "POST",
  })
}

function sign(body: string, secret = WEBHOOK_SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`
}

function webhookRequest(body: string, headers: Record<string, string> = {}, contentType = "application/json") {
  return new NextRequest("http://localhost:3000/api/public/webforms/wf_1/webhook", {
    body,
    headers: {
      "content-type": contentType,
      ...headers,
    },
    method: "POST",
  })
}

const routeContext = { params: Promise.resolve({ id: "wf_1" }) }

describe("POST /api/public/webforms/[id]/webhook load-test path", () => {
  beforeEach(() => {
    restoreEnv()
    vi.clearAllMocks()
    process.env.LOAD_TEST_ENABLED = "true"
    process.env.LOAD_TEST_SECRET = "secret_1"
    process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE = "header"
    mocks.findWebhookIngestionWebform.mockResolvedValue(webform)
    mocks.insertAuthorizedLoadTestWebhookSubmission.mockResolvedValue({ submissionId: "sub_1" })
  })

  it("accepts authorized header payloads without applying public rate limits", async () => {
    const response = await POST(
      loadTestRequest({
        "x-k6-event-id": "event_1",
        "x-k6-run": "run_1",
      }),
      { params: Promise.resolve({ id: "wf_1" }) }
    )

    expect(response.status).toBe(202)
    expect(await response.text()).toBe("")
    expect(mocks.rateLimit).not.toHaveBeenCalled()
    expect(mocks.findWebhookIngestionWebform).toHaveBeenCalledWith("wf_1", {
      useLoadTestCache: true,
    })
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission).toHaveBeenCalledWith({
      payloadJson: {
        k6EventId: "event_1",
        k6RunId: "run_1",
        source: "k6_webform",
        transport: "header",
        webformId: "wf_1",
      },
      webform,
    })
  })

  it("rejects authorized header-mode load tests when the run id is missing", async () => {
    const response = await POST(loadTestRequest({}), { params: Promise.resolve({ id: "wf_1" }) })
    const body = await response.json()

    expect(response.status).toBe(400)
    expect(body).toEqual({ error: "Invalid payload. Send flat JSON values." })
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission).not.toHaveBeenCalled()
  })

  it("rejects authorized load tests for a different configured workspace", async () => {
    process.env.LOAD_TEST_WORKSPACE_ID = "ws_allowed"

    const response = await POST(
      loadTestRequest({
        "x-k6-event-id": "event_1",
        "x-k6-run": "run_1",
      }),
      { params: Promise.resolve({ id: "wf_1" }) }
    )
    const body = await response.json()

    expect(response.status).toBe(404)
    expect(body).toEqual({ error: "Webhook not found or disabled" })
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission).not.toHaveBeenCalled()
  })

  it("acknowledges authorized JSON honeypot spam without inserting a submission", async () => {
    process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE = "json"

    const response = await POST(
      loadTestRequest({}, { _hp_: "bot", email: "spam@example.com", k6RunId: "run_2" }),
      { params: Promise.resolve({ id: "wf_1" }) }
    )
    const body = await response.json()

    expect(response.status).toBe(200)
    expect(body).toEqual({ success: true })
    expect(mocks.loggerWarn).toHaveBeenCalledWith({ webformId: "wf_1" }, "Spam webhook submission detected")
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission).not.toHaveBeenCalled()
  })
})

describe("POST /api/public/webforms/[id]/webhook public path security", () => {
  beforeEach(() => {
    restoreEnv()
    vi.clearAllMocks()
    delete process.env.LOAD_TEST_ENABLED

    mocks.rateLimit.mockResolvedValue({ isAllowed: true })
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      webhookSecret: encryptWebformWebhookSecret(WEBHOOK_SECRET),
    })
    mocks.ensureLeadSource.mockResolvedValue({ id: "ls_webhook" })
    mocks.findContactByIdentifiers.mockResolvedValue(null)
    mocks.customFieldDefinitionFindMany.mockResolvedValue([])
    mocks.upsertCustomFieldValues.mockResolvedValue(undefined)
    mocks.redisSet.mockResolvedValue("OK")
    mocks.redisDel.mockResolvedValue(1)
    mocks.tx.contact.create.mockResolvedValue({ id: "contact_new" })
    mocks.tx.contact.update.mockResolvedValue({ id: "contact_existing" })
    mocks.tx.workspaceMember.findFirst.mockResolvedValue({ userId: "owner_1" })
    mocks.tx.lead.create.mockResolvedValue({ id: "lead_1" })
    mocks.tx.deal.create.mockResolvedValue({ id: "deal_1" })
    mocks.tx.webformSubmission.create.mockResolvedValue({ id: "sub_1" })
    mocks.tx.timelineEvent.create.mockResolvedValue({ id: "tl_1" })
    mocks.transaction.mockImplementation(async (fn: (tx: typeof mocks.tx) => Promise<unknown>) => fn(mocks.tx))
  })

  it("returns 404 and writes nothing when the webhook is disabled", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookEnabled: false })
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body), routeContext)

    expect(response.status).toBe(404)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("accepts a valid HMAC signature over the raw body", async () => {
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toMatchObject({ success: true, leadId: "lead_1", dealId: "deal_1", contactId: "contact_new" })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })

  it("accepts a valid Bearer secret", async () => {
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body, { authorization: `Bearer ${WEBHOOK_SECRET}` }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })

  it("rejects an invalid signature with 401", async () => {
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(
      webhookRequest(body, { "x-crmfy-signature": sign(body, "attacker-secret") }),
      routeContext
    )

    expect(response.status).toBe(401)
    expect(await response.json()).toEqual({ error: "Invalid webhook signature" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("rejects a request without signature when a secret is configured", async () => {
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body), routeContext)

    expect(response.status).toBe(401)
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("verifies signatures for form-urlencoded bodies over the raw bytes", async () => {
    const body = "name=Ali+Valiyev&phone=%2B998901234567"

    const response = await POST(
      webhookRequest(body, { "x-crmfy-signature": sign(body) }, "application/x-www-form-urlencoded"),
      routeContext
    )

    expect(response.status).toBe(200)
    expect(mocks.tx.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ name: "Ali Valiyev", phone: "+998901234567" }),
      })
    )
  })

  it("keeps accepting unsigned requests in legacy mode (no secret) and logs a warning", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookSecret: null })
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.rateLimit).toHaveBeenCalled()
    expect(mocks.loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ webformId: "wf_1" }),
      expect.stringContaining("legacy mode")
    )
  })

  it("ignores _redirect outside the configured success URL origin and returns JSON", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      webhookSecret: null,
      successRedirectUrl: "https://shop.example.uz/rahmat",
    })
    const body = new URLSearchParams({
      name: "Ali",
      phone: "+998901234567",
      _redirect: "https://evil.example.com/phish",
    }).toString()

    const response = await POST(webhookRequest(body, {}, "application/x-www-form-urlencoded"), routeContext)

    expect(response.status).toBe(200)
    expect(response.headers.get("location")).toBeNull()
    expect(await response.json()).toMatchObject({ success: true })
  })

  it("never redirects when no success URL is configured", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookSecret: null })
    const body = new URLSearchParams({ name: "Ali", _redirect: "https://shop.example.uz/rahmat" }).toString()

    const response = await POST(webhookRequest(body, {}, "application/x-www-form-urlencoded"), routeContext)

    expect(response.status).toBe(200)
    expect(response.headers.get("location")).toBeNull()
  })

  it("redirects to a same-origin _redirect when it matches the configured success URL", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      webhookSecret: null,
      successRedirectUrl: "https://shop.example.uz/rahmat",
    })
    const body = new URLSearchParams({ name: "Ali", _redirect: "https://shop.example.uz/rahmat?ok=1" }).toString()

    const response = await POST(webhookRequest(body, {}, "application/x-www-form-urlencoded"), routeContext)

    expect(response.status).toBe(303)
    expect(response.headers.get("location")).toBe("https://shop.example.uz/rahmat?ok=1")
  })

  it("returns duplicate=true without writes for a repeated X-CRMFY-Webhook-Id", async () => {
    mocks.redisSet.mockResolvedValue(null)
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(
      webhookRequest(body, { "x-crmfy-signature": sign(body), "x-crmfy-webhook-id": "delivery-1" }),
      routeContext
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true, duplicate: true })
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(mocks.redisSet).toHaveBeenCalledWith(
      expect.stringMatching(/^webform-webhook:delivery:wf_1:[0-9a-f]{64}$/),
      "1",
      { ex: 86_400, nx: true }
    )
  })

  it("claims a new delivery id and releases it when processing fails", async () => {
    mocks.transaction.mockRejectedValue(new Error("db down"))
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(
      webhookRequest(body, { "x-crmfy-signature": sign(body), "x-crmfy-webhook-id": "delivery-2" }),
      routeContext
    )

    expect(response.status).toBe(500)
    expect(mocks.redisSet).toHaveBeenCalledTimes(1)
    expect(mocks.redisDel).toHaveBeenCalledWith(mocks.redisSet.mock.calls[0]?.[0])
  })

  it("does not overwrite an existing contact's email/phone from webhook input", async () => {
    mocks.findContactByIdentifiers.mockResolvedValue({
      id: "contact_existing",
      name: "Mavjud mijoz",
      email: "owner@example.com",
      phone: "+998901234567",
      leadSourceId: "ls_other",
    })
    const body = JSON.stringify({ name: "Hacker", phone: "+998901234567", email: "attacker@example.com" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.tx.contact.update).not.toHaveBeenCalled()
    expect(mocks.tx.contact.create).not.toHaveBeenCalled()
    expect(mocks.tx.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ contactId: "contact_existing" }) })
    )
  })

  it("only fills empty contact fields and never writes identifiers", async () => {
    mocks.findContactByIdentifiers.mockResolvedValue({
      id: "contact_existing",
      name: null,
      email: null,
      phone: "+998901234567",
      leadSourceId: null,
    })
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567", email: "new@example.com" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.tx.contact.update).toHaveBeenCalledWith({
      where: { id: "contact_existing" },
      data: { name: "Ali", leadSourceId: "ls_webhook" },
      select: { id: true },
    })
  })

  it("restricts custom fields to configured form fields in legacy (unsigned) mode", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookSecret: null })
    const body = JSON.stringify({ name: "Ali", shahar: "Toshkent", maxfiy_ball: 100 })

    await POST(webhookRequest(body), routeContext)

    expect(mocks.customFieldDefinitionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ key: { in: ["shahar"] } }),
      })
    )
  })

  it("allows any lead custom field key for signed requests and writes them after commit", async () => {
    mocks.customFieldDefinitionFindMany.mockResolvedValue([
      { id: "cf_city", key: "shahar" },
      { id: "cf_school", key: "maktab" },
    ])
    const body = JSON.stringify({ name: "Ali", shahar: "Toshkent", maktab: "5-maktab" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.customFieldDefinitionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ key: { in: ["shahar", "maktab"] } }),
      })
    )
    expect(mocks.upsertCustomFieldValues).toHaveBeenCalledWith({
      workspaceId: "ws_1",
      entityType: "lead",
      entityId: "lead_1",
      values: [
        { fieldId: "cf_city", value: "Toshkent" },
        { fieldId: "cf_school", value: "5-maktab" },
      ],
    })
    // custom field yozuvi transaction tashqarisida (db: tx emas)
    expect(mocks.upsertCustomFieldValues.mock.calls[0]?.[0]).not.toHaveProperty("db")
  })

  it("still succeeds when the post-commit custom field write fails", async () => {
    mocks.customFieldDefinitionFindMany.mockResolvedValue([{ id: "cf_city", key: "shahar" }])
    mocks.upsertCustomFieldValues.mockRejectedValue(new Error("numeric field overflow"))
    const body = JSON.stringify({ name: "Ali", shahar: "Toshkent" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ leadId: "lead_1" }),
      "Webform custom field mapping failed"
    )
  })

  it("retries the transaction once after a unique constraint race", async () => {
    mocks.transaction
      .mockRejectedValueOnce(Object.assign(new Error("Unique constraint failed"), { code: "P2002" }))
      .mockImplementationOnce(async (fn: (tx: typeof mocks.tx) => Promise<unknown>) => fn(mocks.tx))
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.transaction).toHaveBeenCalledTimes(2)
  })
})
