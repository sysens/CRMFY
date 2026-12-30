import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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

describe("webform lookup cache", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.findFirst.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it.each([
    ["a missing form", null, null],
    ["a form whose stage was removed", { ...webform, stage: null }, { ...webform, stage: null }],
  ])("returns %s as it is", async (_label, stored, expected) => {
    mocks.findFirst.mockResolvedValue(stored)

    await expect(findWebhookIngestionWebform("wf_any")).resolves.toEqual(expected)
  })

  it("always reads the database for normal traffic", async () => {
    mocks.findFirst.mockResolvedValue(webform)

    await findWebhookIngestionWebform("wf_normal")
    await findWebhookIngestionWebform("wf_normal")

    expect(mocks.findFirst).toHaveBeenCalledTimes(2)
  })

  it("reads the form again after one minute", async () => {
    mocks.findFirst.mockResolvedValue(webform)

    await findWebhookIngestionWebform("wf_ttl", { useLoadTestCache: true })
    vi.advanceTimersByTime(59_999)
    await findWebhookIngestionWebform("wf_ttl", { useLoadTestCache: true })
    expect(mocks.findFirst).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1)
    await findWebhookIngestionWebform("wf_ttl", { useLoadTestCache: true })
    expect(mocks.findFirst).toHaveBeenCalledTimes(2)
  })

  it("does not keep a failed lookup", async () => {
    mocks.findFirst.mockRejectedValueOnce(new Error("db down")).mockResolvedValueOnce(webform)

    await expect(findWebhookIngestionWebform("wf_retry", { useLoadTestCache: true })).rejects.toThrow("db down")
    await expect(findWebhookIngestionWebform("wf_retry", { useLoadTestCache: true })).resolves.toEqual(webform)
  })
})

describe("load-test submission batches", () => {
  const insert = (n: number) => insertAuthorizedLoadTestWebhookSubmission({ payloadJson: { n }, webform })
  /** Har bir INSERT'dagi yozuvlar raqami */
  const batches = () =>
    mocks.queryRaw.mock.calls.map(([, rowsJson]) =>
      (JSON.parse(rowsJson) as Array<{ payloadJson: { n: number } }>).map((row) => row.payloadJson.n)
    )

  beforeEach(() => {
    restoreEnv()
    vi.clearAllMocks()
    vi.useFakeTimers()
  })

  afterEach(async () => {
    // Modul navbati umumiy: keyingi testga yozuv qolmasin
    await vi.runAllTimersAsync()
    vi.useRealTimers()
    vi.unstubAllEnvs()
  })

  it.each([
    ["", 25],
    ["abc", 25],
    ["0", 25],
    ["-5", 25],
    ["40", 40],
    ["500000", 120_000],
  ])("collects submissions into one insert (delay env %j is %i ms)", async (env, delay) => {
    vi.stubEnv("LOAD_TEST_WEBFORM_SUBMISSION_BATCH_FLUSH_MS", env)

    const both = Promise.all([insert(1), insert(2)])
    await vi.advanceTimersByTimeAsync(delay - 1)
    expect(mocks.queryRaw).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    const [first, second] = await both
    expect(batches()).toEqual([[1, 2]])
    expect(first.submissionId).not.toBe(second.submissionId)
  })

  it("does not wait for the timer once the batch is full", async () => {
    vi.stubEnv("LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE", "2")

    const both = Promise.all([insert(1), insert(2)])
    expect(batches()).toEqual([[1, 2]])
    await both

    await vi.runAllTimersAsync()
    expect(mocks.queryRaw).toHaveBeenCalledTimes(1)
  })

  it.each([
    ["Error", new Error("db down"), "db down"],
    ["text", "connection lost", "connection lost"],
  ])("tells every durable sender about a failed insert (%s)", async (_label, failure, message) => {
    mocks.queryRaw.mockRejectedValueOnce(failure)

    const results = Promise.allSettled([insert(1), insert(2)])
    await vi.advanceTimersByTimeAsync(25)

    expect(await results).toEqual([
      { status: "rejected", reason: new Error(message) },
      { status: "rejected", reason: new Error(message) },
    ])
    expect(mocks.loggerError).not.toHaveBeenCalled()
  })

  it("never confirms a submission that the database did not return", async () => {
    mocks.queryRaw.mockResolvedValueOnce([])

    const result = expect(insert(1)).rejects.toThrow(
      "Load-test webform submission batch returned incomplete insert results"
    )
    await vi.advanceTimersByTimeAsync(25)
    await result
  })

  it("logs a failed insert of queued submissions, because nobody waits for it", async () => {
    vi.stubEnv("LOAD_TEST_WEBFORM_ACK_MODE", "queued")
    const failure = new Error("db down")
    mocks.queryRaw.mockRejectedValueOnce(failure)

    await insert(1)
    await insert(2)
    await vi.advanceTimersByTimeAsync(25)

    expect(mocks.loggerError).toHaveBeenCalledWith(
      { err: failure, rows: 2 },
      "Queued load-test webform submission batch failed"
    )
  })

  it("refuses new submissions while the queue is full", async () => {
    vi.stubEnv("LOAD_TEST_WEBFORM_ACK_MODE", "queued")
    vi.stubEnv("LOAD_TEST_WEBFORM_MAX_PENDING_SUBMISSIONS", "1")

    await insert(1)
    await expect(insert(2)).rejects.toThrow("Load-test webform submission queue is full")

    await vi.advanceTimersByTimeAsync(25)
    await expect(insert(3)).resolves.toMatchObject({ submissionId: expect.stringMatching(/^clt/) })
  })

  it.each([
    ["at once when they fill a batch", [2, 3], 0],
    ["after the delay when they do not", [2], 25],
  ])("saves submissions that arrive during an insert %s", async (_label, late, delay) => {
    vi.stubEnv("LOAD_TEST_WEBFORM_ACK_MODE", "queued")
    vi.stubEnv("LOAD_TEST_WEBFORM_SUBMISSION_BATCH_SIZE", "2")
    let finishInsert: (rows: InsertedSubmissionRow[]) => void = () => {}
    mocks.queryRaw.mockImplementationOnce(() => new Promise((resolve) => (finishInsert = resolve)))

    await insert(0)
    await insert(1)
    for (const n of late) await insert(n)
    // Birinchi INSERT tugamaguncha ikkinchisi boshlanmaydi
    await vi.advanceTimersByTimeAsync(100)
    expect(batches()).toEqual([[0, 1]])

    finishInsert([
      { ordinal: 0, submissionId: "s0" },
      { ordinal: 1, submissionId: "s1" },
    ])
    await vi.advanceTimersByTimeAsync(delay)
    expect(batches()).toEqual([[0, 1], late])
  })
})
