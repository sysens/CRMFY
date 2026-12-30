import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  findWebhookIngestionWebform,
  insertAuthorizedLoadTestWebhookSubmission,
  type WebhookIngestionWebform,
} from "@/lib/server/webforms/webhook-ingestion"

interface PreparedSubmissionJsonRow {
  ordinal: number
  payloadJson: Record<string, string>
  submissionId: string
  webformId: string
  workspaceId: string
}

interface InsertedSubmissionRow {
  ordinal: number
  submissionId: string
}

type QueryRawMock = (strings: TemplateStringsArray, rowsJson: string) => Promise<InsertedSubmissionRow[]>

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  loggerError: vi.fn(),
  queryRaw: vi.fn<QueryRawMock>(async (_strings, rowsJson) => {
    const rows = JSON.parse(rowsJson) as PreparedSubmissionJsonRow[]
    return rows.map((row) => ({
      ordinal: row.ordinal,
      submissionId: row.submissionId,
    }))
  }),
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    $queryRaw: mocks.queryRaw,
    webform: {
      findFirst: mocks.findFirst,
    },
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    error: mocks.loggerError,
  },
}))

const envSnapshot = {
  LOAD_TEST_WEBFORM_ACK_MODE: process.env.LOAD_TEST_WEBFORM_ACK_MODE,
  LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE: process.env.LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE,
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

const webform: WebhookIngestionWebform = {
  id: "wf_ingestion",
  name: "Ingestion form",
  pipelineId: "pipe_1",
  pipeline: { entityType: "leads", deletedAt: null },
  stage: {
    id: "stage_1",
    name: "Yangi",
    stageType: "open",
    deletedAt: null,
  },
  stageId: "stage_1",
  workspaceId: "ws_1",
  fieldsJson: [{ key: "name", label: "Ism", type: "text", required: true }],
  webhookEnabled: true,
  webhookSecret: "encrypted-secret",
  successRedirectUrl: "https://example.uz/rahmat",
}

describe("webform webhook ingestion helpers", () => {
  beforeEach(() => {
    restoreEnv()
    vi.clearAllMocks()
    process.env.LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE = "1"
    mocks.findFirst.mockResolvedValue({
      ...webform,
      stage: webform.stage,
    })
  })

  it("caches enabled webform lookups for authorized load-test traffic", async () => {
    const first = await findWebhookIngestionWebform("wf_cached", { useLoadTestCache: true })
    const second = await findWebhookIngestionWebform("wf_cached", { useLoadTestCache: true })

    expect(first).toEqual(webform)
    expect(second).toEqual(webform)
    expect(mocks.findFirst).toHaveBeenCalledTimes(1)
  })

  it("selects the webhook security fields needed by the public webhook route", async () => {
    mocks.findFirst.mockResolvedValue({
      ...webform,
      webhookEnabled: null,
      webhookSecret: undefined,
      successRedirectUrl: undefined,
    })

    const result = await findWebhookIngestionWebform("wf_security")

    expect(result).toMatchObject({
      webhookEnabled: false,
      webhookSecret: null,
      successRedirectUrl: null,
      fieldsJson: webform.fieldsJson,
    })
    expect(mocks.findFirst).toHaveBeenCalledWith({
      select: {
        id: true,
        name: true,
        pipelineId: true,
        pipeline: { select: { entityType: true, deletedAt: true } },
        fieldsJson: true,
        webhookEnabled: true,
        webhookSecret: true,
        successRedirectUrl: true,
        stage: {
          select: {
            id: true,
            name: true,
            stageType: true,
            deletedAt: true,
          },
        },
        stageId: true,
        workspaceId: true,
      },
      where: {
        deletedAt: null,
        enabled: true,
        id: "wf_security",
      },
    })
  })

  it("inserts authorized load-test submissions in durable batches", async () => {
    const result = await insertAuthorizedLoadTestWebhookSubmission({
      payloadJson: {
        k6RunId: "run_1",
        source: "k6_webform",
      },
      webform,
    })

    expect(result.submissionId).toMatch(/^clt/)
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1)

    const rowsJson = mocks.queryRaw.mock.calls[0]?.[1]
    expect(typeof rowsJson).toBe("string")

    const rows = JSON.parse(rowsJson ?? "[]") as PreparedSubmissionJsonRow[]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      ordinal: 0,
      payloadJson: {
        k6RunId: "run_1",
        source: "k6_webform",
      },
      submissionId: result.submissionId,
      webformId: "wf_ingestion",
      workspaceId: "ws_1",
    })
  })

  it("flushes queued load-test submissions when the configured batch size is reached", async () => {
    process.env.LOAD_TEST_WEBFORM_ACK_MODE = "queued"
    process.env.LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE = "1"

    const result = await insertAuthorizedLoadTestWebhookSubmission({
      payloadJson: {
        k6RunId: "run_queued",
        source: "k6_webform",
      },
      webform,
    })

    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(result.submissionId).toMatch(/^clt/)
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1)

    const rowsJson = mocks.queryRaw.mock.calls[0]?.[1]
    const rows = JSON.parse(rowsJson ?? "[]") as PreparedSubmissionJsonRow[]
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      ordinal: 0,
      payloadJson: {
        k6RunId: "run_queued",
        source: "k6_webform",
      },
      submissionId: result.submissionId,
      webformId: "wf_ingestion",
      workspaceId: "ws_1",
    })
  })
})
