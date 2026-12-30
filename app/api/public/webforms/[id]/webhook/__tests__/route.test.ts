import { createHmac } from "node:crypto"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import type { WebhookIngestionWebform } from "@/lib/server/webforms/webhook-ingestion"
import { encryptWebformWebhookSecret } from "@/lib/server/webforms/webhook-auth"

import { OPTIONS, POST } from "../route"

const mocks = vi.hoisted(() => ({
  workspaceFindUnique: vi.fn(async () => ({ inboxRoutingMode: "per_user" })),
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
  getWorkspacePhoneCountry: vi.fn(async () => "UZ"),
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
    workspace: { findUnique: mocks.workspaceFindUnique },
    stage: {
      findMany: vi.fn(async () => [{ id: "stage_1", name: "Yangi", color: "#111", order: 1, stageType: "normal" }]),
      findFirst: vi.fn(async () => ({ id: "stage_live" })),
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

vi.mock("@/lib/server/services/analytics/workspace-time-zone", () => ({
  getWorkspaceDefaultCurrency: vi.fn(async () => "UZS"),
}))

vi.mock("@/lib/server/webforms/lead-status", () => ({
  deriveLeadStatusFromStage: vi.fn(() => "new"),
  isClosedWebformStage: vi.fn(() => false),
}))

vi.mock("@/lib/server/webforms/webhook-ingestion", () => ({
  findWebhookIngestionWebform: mocks.findWebhookIngestionWebform,
  insertAuthorizedLoadTestWebhookSubmission: mocks.insertAuthorizedLoadTestWebhookSubmission,
}))

const webform: WebhookIngestionWebform = {
  id: "wf_1",
  name: "Load test form",
  pipelineId: "pipe_1",
  pipeline: { entityType: "deals", deletedAt: null },
  stage: {
    id: "stage_1",
    name: "Yangi",
    stageType: "open",
    deletedAt: null,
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

  it("leaves the event id out when the header is missing", async () => {
    const response = await POST(loadTestRequest({ "x-k6-run": " run_1 ", "x-k6-event-id": " " }), routeContext)

    expect(response.status).toBe(202)
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission.mock.calls[0]?.[0].payloadJson).toEqual({
      k6RunId: "run_1",
      source: "k6_webform",
      transport: "header",
      webformId: "wf_1",
    })
  })

  it("stores flat JSON values as they are", async () => {
    process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE = "json"
    const payload = { name: "Ali", age: 20, agreed: true, note: null, _hp_: " " }

    const response = await POST(loadTestRequest({}, payload), routeContext)

    expect(response.status).toBe(202)
    expect(mocks.insertAuthorizedLoadTestWebhookSubmission).toHaveBeenCalledWith({ payloadJson: payload, webform })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each(["{", "null", "[1]", '"text"', '{"nested":{"a":1}}', '{"list":["a"]}', '{"huge":1e999}'])(
    "rejects the load-test body %s",
    async (body) => {
      process.env.LOAD_TEST_WEBFORM_PAYLOAD_MODE = "json"

      const response = await POST(webhookRequest(body, { "x-load-test-secret": "secret_1" }), routeContext)

      expect(response.status).toBe(400)
      expect(mocks.insertAuthorizedLoadTestWebhookSubmission).not.toHaveBeenCalled()
    }
  )

  it("reports a full load-test queue", async () => {
    mocks.insertAuthorizedLoadTestWebhookSubmission.mockRejectedValue(new Error("queue is full"))

    const response = await POST(loadTestRequest({ "x-k6-run": "run_1" }), routeContext)

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Submission failed" })
  })
})

describe("OPTIONS /api/public/webforms/[id]/webhook", () => {
  it("never allows credentials or secret headers from a browser", () => {
    const response = OPTIONS()

    expect(response.status).toBe(204)
    expect(response.headers.get("access-control-allow-origin")).toBe("*")
    expect(response.headers.get("access-control-allow-headers")).toBe("Content-Type, X-CRMFY-Webhook-Id")
    expect(response.headers.get("access-control-allow-credentials")).toBeNull()
  })
})

describe("POST /api/public/webforms/[id]/webhook public path security", () => {
  beforeEach(() => {
    restoreEnv()
    vi.clearAllMocks()
    delete process.env.LOAD_TEST_ENABLED

    mocks.workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "per_user" })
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

  afterEach(() => {
    vi.unstubAllEnvs()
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

  it("creates the deal in the first live stage when the configured stage was deleted", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      stage: { ...webform.stage, deletedAt: new Date() },
      webhookSecret: encryptWebformWebhookSecret(WEBHOOK_SECRET),
    })
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(mocks.tx.deal.create.mock.calls[0]?.[0].data).toMatchObject({ pipelineId: "pipe_1", stageId: "stage_live" })
    expect(mocks.enqueueWebformSideEffectsOutbox).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({ stageId: "stage_live" })
    )
  })

  it("creates no deal for a form connected to a leads pipeline", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      pipeline: { entityType: "leads", deletedAt: null },
      webhookSecret: encryptWebformWebhookSecret(WEBHOOK_SECRET),
    })
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567", email: "yo'q" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(await response.json()).toMatchObject({ success: true, leadId: "lead_1", dealId: null })
    expect(mocks.tx.deal.create).not.toHaveBeenCalled()
    expect(mocks.tx.lead.create).toHaveBeenCalledWith(
      // Yaroqsiz email lidga yozilmaydi
      expect.objectContaining({ data: expect.objectContaining({ status: "stage_1", ownerId: "owner_1", email: null }) })
    )
  })

  it("keeps the lead but not an incomplete phone number", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      webhookSecret: encryptWebformWebhookSecret(WEBHOOK_SECRET),
    })
    const body = JSON.stringify({ name: "Ali", phone: "12" })

    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.tx.lead.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ name: "Ali", phone: null }) })
    )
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

  it.each([
    { name: "JSON", body: JSON.stringify({ name: "A\u0000li", "sha\u0000har": "Buxoro" }), type: "application/json" },
    { name: "a form", body: "name=A%00li&sha%00har=Buxoro", type: "application/x-www-form-urlencoded" },
  ])("saves the lead from $name without the characters the database cannot store", async ({ body, type }) => {
    const response = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }, type), routeContext)

    expect(response.status).toBe(200)
    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data.name).toBe("Ali")
    expect(mocks.tx.webformSubmission.create.mock.calls[0]?.[0].data.payloadJson).toEqual({ name: "Ali", shahar: "Buxoro" })
  })

  it("applies the strict anti-spam limit only to unsigned requests", async () => {
    mocks.rateLimit.mockImplementation(async ({ limit }: { limit: number }) =>
      limit > 30 ? { isAllowed: true } : { isAllowed: false, retryAfter: 120 }
    )
    const body = JSON.stringify({ name: "Ali", phone: "+998901234567" })

    const signed = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)
    expect(signed.status).toBe(200)

    // Soxta imzo header'i imzosiz rejimdagi limitni chetlab o'tmaydi
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookSecret: null })
    const unsigned = await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)
    expect(unsigned.status).toBe(429)
    expect(unsigned.headers.get("retry-after")).toBe("120")
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })

  it("stops any flood before the database lookup", async () => {
    mocks.rateLimit.mockResolvedValue({ isAllowed: false })

    const response = await POST(webhookRequest("{}"), routeContext)

    expect(response.status).toBe(429)
    expect(mocks.findWebhookIngestionWebform).not.toHaveBeenCalled()
  })

  it.each([
    [{ ism: "Ali", familya: "Valiyev" }, "Ali Valiyev"],
    [{ ism: "Ali" }, "Ali"],
    [{ fio: "Ali Valiyev", ism: "Ali", familya: "Valiyev" }, "Ali Valiyev"],
  ])("derives the lead name from %o", async (payload, expected) => {
    const body = JSON.stringify(payload)

    await POST(webhookRequest(body, { "x-crmfy-signature": sign(body) }), routeContext)

    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ name: expected })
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

  const signedPost = (body: string, headers: Record<string, string> = {}, contentType?: string) =>
    POST(webhookRequest(body, { "x-crmfy-signature": sign(body), ...headers }, contentType), routeContext)

  it("returns 404 for a form that is missing or disabled", async () => {
    mocks.findWebhookIngestionWebform.mockResolvedValue(null)

    const response = await signedPost("{}")

    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: "Webhook not found or disabled" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("tells a blocked sender to wait a minute when the limiter does not know the wait", async () => {
    mocks.rateLimit.mockResolvedValue({ isAllowed: false })

    const response = await signedPost("{}")

    expect(response.headers.get("retry-after")).toBe("60")
    expect(mocks.rateLimit).toHaveBeenCalledWith({
      key: "webform-webhook:wf_1:127.0.0.1",
      limit: 600,
      windowSeconds: 600,
      onError: "deny",
    })
  })

  it("rejects a body over 256 KB before it checks the signature", async () => {
    const response = await signedPost(JSON.stringify({ name: "a".repeat(256 * 1024) }))

    expect(response.status).toBe(413)
    expect(await response.json()).toEqual({ error: "Payload too large" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  // Kalit almashsa secret ochilmaydi: imzosiz rejimga tushib qolmasligi shart
  it("accepts nothing when the stored secret cannot be decrypted", async () => {
    const stored = encryptWebformWebhookSecret(WEBHOOK_SECRET)
    vi.stubEnv("SESSION_SECRET", "another-test-session-secret")
    vi.stubEnv("CHANNEL_ENCRYPTION_KEY", "")
    mocks.findWebhookIngestionWebform.mockResolvedValue({ ...webform, webhookSecret: stored })

    const response = await signedPost(JSON.stringify({ name: "Ali" }))

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: "Submission failed" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each([
    ["broken JSON", "{", "application/json"],
    ["a JSON array", "[]", "application/json"],
    ["nested values", '{"client":{"name":"Ali"}}', "application/json"],
    ["a broken multipart body", "not multipart", "multipart/form-data; boundary=x"],
  ])("rejects %s", async (_label, body, contentType) => {
    const response = await signedPost(body, {}, contentType)

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid payload. Send flat JSON or form-data values." })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("reads multipart text values and ignores files", async () => {
    const form = new FormData()
    form.set("name", "Ali")
    form.set("telefon", "+998901234567")
    form.set("cv", new File(["data"], "cv.txt", { type: "text/plain" }))
    const encoded = new Response(form)
    const body = await encoded.text()

    const response = await signedPost(body, {}, encoded.headers.get("content-type") ?? "")

    expect(response.status).toBe(200)
    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ name: "Ali", phone: "+998901234567" })
    expect(mocks.tx.webformSubmission.create.mock.calls[0]?.[0].data.payloadJson).toEqual({
      name: "Ali",
      telefon: "+998901234567",
    })
  })

  it("reads a body without a content type as JSON", async () => {
    const body = JSON.stringify({ name: "Ali" })
    const request = webhookRequest(body, { "x-crmfy-signature": sign(body) })
    request.headers.delete("content-type")

    expect((await POST(request, routeContext)).status).toBe(200)
  })

  it("answers a honeypot bot with success but stores nothing", async () => {
    const response = await signedPost(JSON.stringify({ name: "Bot", _hp_: "x" }), { "x-crmfy-webhook-id": "delivery-3" })

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ success: true })
    expect(mocks.redisSet).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it.each(["a b", "a".repeat(201)])("rejects the delivery id %j", async (deliveryId) => {
    const response = await signedPost(JSON.stringify({ name: "Ali" }), { "x-crmfy-webhook-id": deliveryId })

    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: "Invalid X-CRMFY-Webhook-Id header" })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it("keeps the delivery id after the lead is saved", async () => {
    const response = await signedPost(JSON.stringify({ name: "Ali" }), { "x-crmfy-webhook-id": "delivery-4" })

    expect(response.status).toBe(200)
    expect(mocks.redisSet).toHaveBeenCalledTimes(1)
    expect(mocks.redisDel).not.toHaveBeenCalled()
  })

  it("still saves the lead when Redis is down, and frees nothing it did not claim", async () => {
    mocks.redisSet.mockRejectedValue(new Error("redis down"))
    const headers = { "x-crmfy-webhook-id": "delivery-5" }

    expect((await signedPost(JSON.stringify({ name: "Ali" }), headers)).status).toBe(200)

    mocks.transaction.mockRejectedValue(new Error("db down"))
    expect((await signedPost(JSON.stringify({ name: "Ali" }), headers)).status).toBe(500)
    expect(mocks.redisDel).not.toHaveBeenCalled()
  })

  it.each([
    [{ telefon: 998901234567 }, { name: "Webhook lid", phone: "+998901234567" }],
    [{ name: " ", first_name: "Ali", tel: "" }, { name: "Ali", phone: null }],
    [{ last_name: "Valiyev", mail: " Ali@Example.com " }, { name: "Valiyev", email: "ali@example.com" }],
    [{ name: true, email: null }, { name: "Webhook lid", email: null }],
  ])("maps %o to lead fields", async (payload, expected) => {
    await signedPost(JSON.stringify(payload))

    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data).toMatchObject(expected)
  })

  it("creates the lead without an owner when the workspace has no admin", async () => {
    mocks.tx.workspaceMember.findFirst.mockResolvedValue(null)

    expect((await signedPost(JSON.stringify({ name: "Ali" }))).status).toBe(200)
    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data).not.toHaveProperty("ownerId")
  })

  it("leaves a first-column lead to the round-robin in centralized mode", async () => {
    mocks.workspaceFindUnique.mockResolvedValue({ inboxRoutingMode: "centralized" })
    mocks.findWebhookIngestionWebform.mockResolvedValue({
      ...webform,
      pipeline: { entityType: "leads", deletedAt: null },
      stage: null,
      webhookSecret: encryptWebformWebhookSecret(WEBHOOK_SECRET),
    })

    await signedPost(JSON.stringify({ name: "Ali" }))

    expect(mocks.tx.workspaceMember.findFirst).not.toHaveBeenCalled()
    expect(mocks.tx.lead.create.mock.calls[0]?.[0].data).toMatchObject({ status: "UNASSIGNED" })
    expect(mocks.enqueueWebformSideEffectsOutbox).toHaveBeenCalledWith(
      mocks.tx,
      expect.objectContaining({ leadStatus: "UNASSIGNED", dealId: null, source: "webhook" })
    )
  })
})
