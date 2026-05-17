import { beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

import type { WebhookIngestionWebform } from "@/lib/server/webforms/webhook-ingestion"

import { POST } from "../route"

const mocks = vi.hoisted(() => ({
  findWebhookIngestionWebform: vi.fn(),
  getIP: vi.fn(() => "127.0.0.1"),
  insertAuthorizedLoadTestWebhookSubmission: vi.fn(),
  loggerError: vi.fn(),
  loggerWarn: vi.fn(),
  rateLimit: vi.fn(),
}))

vi.mock("@/lib/server/contacts", () => ({
  findContactByIdentifiers: vi.fn(),
  normalizeEmail: vi.fn((value: string | null) => value),
  normalizePhone: vi.fn((value: string | null) => value),
}))

vi.mock("@/lib/server/custom-fields", () => ({
  upsertCustomFieldValues: vi.fn(),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $transaction: vi.fn(),
  },
}))

vi.mock("@/lib/server/lead-sources", () => ({
  ensureLeadSource: vi.fn(),
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    error: mocks.loggerError,
    warn: mocks.loggerWarn,
  },
}))

vi.mock("@/lib/server/outbox-events", () => ({
  enqueueWebformSideEffectsOutbox: vi.fn(),
}))

vi.mock("@/lib/server/rate-limit", () => ({
  getIP: mocks.getIP,
  rateLimit: mocks.rateLimit,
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
}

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
