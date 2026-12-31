import crypto from "crypto"
import http from "http"
import type { AddressInfo } from "net"
import type { LookupAddress } from "dns"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn().mockResolvedValue(undefined),
  queueOptions: {} as { onAbandoned?: (delivery: unknown) => Promise<void> },
  webhookSubscriptionFindFirst: vi.fn(),
  webhookSubscriptionFindMany: vi.fn(),
  automationActionFindFirst: vi.fn(),
  automationActionFindMany: vi.fn(),
  workflowNodeFindFirst: vi.fn(),
  invalidateCache: vi.fn().mockResolvedValue(undefined),
  setCache: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("@/lib/server/cache", () => ({
  invalidateCache: mocks.invalidateCache,
  setCache: mocks.setCache,
}))

vi.mock("@/lib/server/queue", () => ({
  createQueue: (_name: string, options?: typeof mocks.queueOptions) => {
    Object.assign(mocks.queueOptions, options)
    return { add: mocks.queueAdd }
  },
}))

vi.mock("@/lib/server/db", () => ({
  prisma: {
    webhookSubscription: {
      findFirst: mocks.webhookSubscriptionFindFirst,
      findMany: mocks.webhookSubscriptionFindMany,
    },
    automationAction: {
      findFirst: mocks.automationActionFindFirst,
      findMany: mocks.automationActionFindMany,
    },
    workflowNode: {
      findFirst: mocks.workflowNodeFindFirst,
    },
  },
}))

vi.mock("@/lib/server/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock("@/lib/server/events", () => ({
  getQueuedAppEventNames: () => ["deal.created", "deal.stage_changed", "message.received", "message.sent"],
  isQueuedAppEventName: (name: string) =>
    ["deal.created", "deal.stage_changed", "message.received", "message.sent"].includes(name),
}))

import {
  __setWebhookTransportForTests,
  buildWebhookSignatureHeaders,
  createSafeWebhookLookup,
  deliverWebhook,
  dispatchWebhooksForEvent,
  getWebhookSubscriptionAvailableEvents,
  isBlockedIpAddress,
  isSupportedWebhookEventPattern,
  postWebhookRequest,
  resolveWebhookDeliverySecret,
  scheduleRetry,
  signPayload,
  validateWebhookTargetUrl,
  type WebhookDeliveryPayload,
  type WebhookHttpRequest,
} from "@/lib/server/webhooks"

function buildDelivery(overrides: Partial<WebhookDeliveryPayload> = {}): WebhookDeliveryPayload {
  return {
    subscriptionId: "sub-1",
    url: "https://hooks.example.com/crm",
    event: {
      name: "deal.created",
      workspaceId: "ws-1",
      entityId: "deal-1",
      payload: { foo: "bar" },
      timestamp: "2026-10-02T10:00:00.000Z",
    },
    attempt: 1,
    maxAttempts: 5,
    ...overrides,
  }
}

function lookupOnce(
  lookup: ReturnType<typeof createSafeWebhookLookup>,
  hostname: string,
  options: { all?: boolean; family?: number } = { all: true }
): Promise<{ err: NodeJS.ErrnoException | null; address: string | LookupAddress[]; family?: number }> {
  return new Promise((resolve) => {
    lookup(hostname, options, (err, address, family) => resolve({ err, address, family }))
  })
}

describe("webhook SSRF protection", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::",
    "::1",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "ff02::1",
    "::ffff:127.0.0.1",
    "::ffff:169.254.169.254",
    "::ffff:7f00:1",
    "::ffff:a9fe:a9fe",
    "64:ff9b::a9fe:a9fe",
    "2002:7f00:1::",
    "[::1]",
  ])("blocks private/internal address %s", (address) => {
    expect(isBlockedIpAddress(address)).toBe(true)
  })

  it.each(["93.184.216.34", "8.8.8.8", "2606:2800:220:1:248:1893:25c8:1946", "::ffff:8.8.8.8"])(
    "allows public address %s",
    (address) => {
      expect(isBlockedIpAddress(address)).toBe(false)
    }
  )

  it("rejects hostnames resolving to a private IP at connect time", async () => {
    const lookup = createSafeWebhookLookup(async () => [{ address: "10.0.0.5", family: 4 }])
    const result = await lookupOnce(lookup, "rebind.example.com")
    expect(result.err).toBeTruthy()
    expect((result.err as { code?: string }).code).toBe("ERR_WEBHOOK_BLOCKED_ADDRESS")
  })

  it("rejects if ANY resolved address is private (mixed records)", async () => {
    const lookup = createSafeWebhookLookup(async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ])
    const result = await lookupOnce(lookup, "mixed.example.com")
    expect((result.err as { code?: string }).code).toBe("ERR_WEBHOOK_BLOCKED_ADDRESS")
  })

  it("rejects IPv4-mapped IPv6 answers pointing at internal hosts", async () => {
    const lookup = createSafeWebhookLookup(async () => [{ address: "::ffff:169.254.169.254", family: 6 }])
    const result = await lookupOnce(lookup, "mapped.example.com")
    expect((result.err as { code?: string }).code).toBe("ERR_WEBHOOK_BLOCKED_ADDRESS")
  })

  it("returns only validated addresses (all + single form)", async () => {
    const resolver = vi.fn(async () => [{ address: "93.184.216.34", family: 4 }])
    const lookup = createSafeWebhookLookup(resolver)

    const all = await lookupOnce(lookup, "ok.example.com", { all: true })
    expect(all.err).toBeNull()
    expect(all.address).toEqual([{ address: "93.184.216.34", family: 4 }])

    const single = await lookupOnce(lookup, "ok.example.com", {})
    expect(single.err).toBeNull()
    expect(single.address).toBe("93.184.216.34")
    expect(single.family).toBe(4)
  })

  it("rejects localhost / internal names and non-https URLs statically", () => {
    expect(validateWebhookTargetUrl("https://localhost/hook").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://api.localhost/hook").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://metadata.google.internal/").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://169.254.169.254/latest").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://[::ffff:127.0.0.1]/").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://user:pass@hooks.example.com/").ok).toBe(false)
    expect(validateWebhookTargetUrl("http://hooks.example.com/").ok).toBe(false)
    expect(validateWebhookTargetUrl("https://hooks.example.com/crm").ok).toBe(true)
  })

  describe("real HTTP transport", () => {
    let server: http.Server
    let port = 0
    let requests: Array<{ url?: string; headers: http.IncomingHttpHeaders }> = []

    beforeEach(async () => {
      requests = []
      server = http.createServer((req, res) => {
        requests.push({ url: req.url, headers: req.headers })
        req.resume()
        res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" })
        res.end()
      })
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()))
      port = (server.address() as AddressInfo).port
    })

    afterEach(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    })

    it("does not follow redirects (returns the 3xx to the caller)", async () => {
      // Test-only lookup: pins the test hostname to the local test server.
      const request: WebhookHttpRequest = {
        url: new URL(`http://webhook-target.test:${port}/hook?x=1`),
        body: "{}",
        headers: { "Content-Type": "application/json" },
        timeoutMs: 5000,
        lookup: (_hostname, options, callback) => {
          if (options?.all) callback(null, [{ address: "127.0.0.1", family: 4 }])
          else callback(null, "127.0.0.1", 4)
        },
      }

      const response = await postWebhookRequest(request)
      expect(response.status).toBe(302)
      expect(response.location).toBe("http://169.254.169.254/latest/meta-data/")
      expect(requests).toHaveLength(1)
      expect(requests[0].url).toBe("/hook?x=1")
      expect(requests[0].headers.host).toBe(`webhook-target.test:${port}`)
    })

    it("never connects when the safe lookup rejects the resolved address", async () => {
      const request: WebhookHttpRequest = {
        url: new URL(`http://internal-alias.test:${port}/hook`),
        body: "{}",
        headers: {},
        timeoutMs: 5000,
        lookup: createSafeWebhookLookup(async () => [{ address: "127.0.0.1", family: 4 }]),
      }

      await expect(postWebhookRequest(request)).rejects.toMatchObject({ code: "ERR_WEBHOOK_BLOCKED_ADDRESS" })
      expect(requests).toHaveLength(0)
    })
  })
})

describe("webhook signature", () => {
  it("signs `${timestamp}.${body}` with HMAC-SHA256 and sends sha256=<hex>", () => {
    const body = JSON.stringify({ name: "deal.created" })
    const headers = buildWebhookSignatureHeaders(body, "s3cret", 1_700_000_000)

    const expected = crypto.createHmac("sha256", "s3cret").update(`1700000000.${body}`).digest("hex")
    expect(headers["X-CRMFY-Timestamp"]).toBe("1700000000")
    expect(headers["X-CRMFY-Signature"]).toBe(`sha256=${expected}`)
    // Legacy header is still the body-only HMAC for backward compatibility.
    expect(headers["X-Webhook-Signature"]).toBe(signPayload(body, "s3cret"))
  })

  it("omits signature headers when there is no secret", () => {
    const headers = buildWebhookSignatureHeaders("{}", null, 1)
    expect(headers).toEqual({ "X-CRMFY-Timestamp": "1" })
  })
})

describe("webhook secret resolution", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("loads WebhookSubscription.secret scoped by subscriptionId + workspaceId", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: true })
    const result = await resolveWebhookDeliverySecret(buildDelivery())
    expect(result).toEqual({ ok: true, secret: "db-secret" })
    expect(mocks.webhookSubscriptionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "sub-1", workspaceId: "ws-1" } })
    )
  })

  it("refuses disabled or missing subscriptions", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "x", enabled: false })
    expect((await resolveWebhookDeliverySecret(buildDelivery())).ok).toBe(false)
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce(null)
    expect((await resolveWebhookDeliverySecret(buildDelivery())).ok).toBe(false)
  })

  it("resolves automation:<ruleId>:<actionId> from AutomationAction.configJson.secret", async () => {
    mocks.automationActionFindFirst.mockResolvedValueOnce({ configJson: { url: "https://a.example.com", secret: "auto-secret" } })
    const result = await resolveWebhookDeliverySecret(
      buildDelivery({ subscriptionId: "automation:rule-1:action-1" })
    )
    expect(result).toEqual({ ok: true, secret: "auto-secret" })
    expect(mocks.automationActionFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "action-1", ruleId: "rule-1", workspaceId: "ws-1" } })
    )
  })

  it("treats a missing automation secret as unsigned (null)", async () => {
    mocks.automationActionFindFirst.mockResolvedValueOnce({ configJson: { url: "https://a.example.com" } })
    const result = await resolveWebhookDeliverySecret(
      buildDelivery({ subscriptionId: "automation:rule-1:action-1" })
    )
    expect(result).toEqual({ ok: true, secret: null })
  })

  it("uses a secret still carried by a legacy queued job without touching the DB", async () => {
    const result = await resolveWebhookDeliverySecret(buildDelivery({ secret: "legacy-secret" }))
    expect(result).toEqual({ ok: true, secret: "legacy-secret" })
    expect(mocks.webhookSubscriptionFindFirst).not.toHaveBeenCalled()
  })
})

describe("deliverWebhook / dispatch", () => {
  const transport = vi.fn<(request: WebhookHttpRequest) => Promise<{ status: number; location?: string }>>()

  beforeEach(() => {
    vi.clearAllMocks()
    __setWebhookTransportForTests(transport)
  })

  afterEach(() => {
    __setWebhookTransportForTests(null)
  })

  it("treats a 3xx response as a non-retryable failure (redirect not followed)", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: true })
    transport.mockResolvedValueOnce({ status: 302, location: "http://169.254.169.254/" })

    const delivery = buildDelivery()
    const result = await deliverWebhook(delivery)

    expect(result.success).toBe(false)
    expect(result.retryable).toBe(false)
    expect(result.status).toBe(302)

    await scheduleRetry(delivery)
    expect(mocks.queueAdd).not.toHaveBeenCalled()
  })

  it("sends signed headers computed with the secret loaded at delivery time", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: true })
    transport.mockResolvedValueOnce({ status: 200 })

    const delivery = buildDelivery()
    const result = await deliverWebhook(delivery)
    expect(result.success).toBe(true)

    const request = transport.mock.calls[0][0]
    const timestamp = request.headers["X-CRMFY-Timestamp"]
    const expected = crypto.createHmac("sha256", "db-secret").update(`${timestamp}.${request.body}`).digest("hex")
    expect(request.headers["X-CRMFY-Signature"]).toBe(`sha256=${expected}`)
    expect(request.body).toBe(JSON.stringify(delivery.event))
  })

  it("retries transient HTTP failures", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: true })
    transport.mockResolvedValueOnce({ status: 503 })

    const delivery = buildDelivery()
    const result = await deliverWebhook(delivery)
    expect(result.success).toBe(false)
    expect(result.retryable).toBe(true)

    await scheduleRetry(delivery)
    expect(mocks.queueAdd).toHaveBeenCalledTimes(1)
    const queued = mocks.queueAdd.mock.calls[0][1] as WebhookDeliveryPayload
    expect(queued.attempt).toBe(2)
    expect(queued.secret).toBeUndefined()
  })

  it("plans the next attempt of a delivery whose worker was killed", async () => {
    await mocks.queueOptions.onAbandoned?.(buildDelivery())

    expect(mocks.queueAdd).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ attempt: 2 }),
      expect.objectContaining({ delay: 60_000 })
    )
  })

  it("waits longer before every retry and remembers the failure from the first one", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValue({ secret: "db-secret", enabled: true })
    transport.mockResolvedValue({ status: 503 })

    for (const attempt of [1, 2, 3, 4, 5]) {
      const delivery = buildDelivery({ attempt })
      await deliverWebhook(delivery)
      await scheduleRetry(delivery)
      expect(mocks.setCache).toHaveBeenLastCalledWith(
        attempt < 5 ? "webhook:retrying-failure:sub-1" : "webhook:last-failure:sub-1",
        { at: expect.any(String), error: "HTTP 503", ...(attempt < 5 ? { willRetry: true } : {}) },
        expect.any(Number)
      )
      // Urinishlar tugagach "qayta uriniladi" yozuvi qolmaydi
      expect(mocks.invalidateCache).toHaveBeenCalledTimes(attempt < 5 ? 0 : 1)
    }

    expect(mocks.queueAdd.mock.calls.map(([, , options]) => options.delay / 60_000)).toEqual([1, 5, 30, 120])
  })

  it("forgets only the failure that was being retried once a delivery succeeds", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: true })
    transport.mockResolvedValueOnce({ status: 200 })

    await deliverWebhook(buildDelivery({ attempt: 2 }))

    // Butunlay yetkazilmagan xabar yozuvi (last-failure) o'chirilmaydi
    expect(mocks.invalidateCache.mock.calls).toEqual([["webhook:retrying-failure:sub-1"]])
  })

  it("names a network failure by its code because the message can be empty", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValue({ secret: "db-secret", enabled: true })
    transport.mockRejectedValueOnce(Object.assign(new Error(""), { code: "ECONNREFUSED" }))

    const result = await deliverWebhook(buildDelivery({ attempt: 5 }))

    expect(result.error).toBe("Serverga ulanib bo'lmadi (ECONNREFUSED)")
    expect(mocks.setCache).toHaveBeenCalledWith(
      "webhook:last-failure:sub-1",
      expect.objectContaining({ error: result.error }),
      expect.any(Number)
    )
  })

  it("does not deliver to a disabled subscription and keeps its last real failure", async () => {
    mocks.webhookSubscriptionFindFirst.mockResolvedValueOnce({ secret: "db-secret", enabled: false })
    const delivery = buildDelivery()
    const result = await deliverWebhook(delivery)
    expect(result.success).toBe(false)
    expect(transport).not.toHaveBeenCalled()
    expect(mocks.setCache).not.toHaveBeenCalled()

    await scheduleRetry(delivery)
    expect(mocks.queueAdd).not.toHaveBeenCalled()
  })

  it("never puts the subscription secret into the queued job", async () => {
    mocks.webhookSubscriptionFindMany.mockResolvedValueOnce([
      { id: "sub-1", url: "https://hooks.example.com/crm", eventsJson: ["deal.*"] },
      { id: "sub-2", url: "https://hooks.example.com/other", eventsJson: ["message.received"] },
    ])

    await dispatchWebhooksForEvent({
      name: "deal.created",
      workspaceId: "ws-1",
      entityType: "deal" as never,
      entityId: "deal-1",
      payload: {},
    })

    expect(mocks.webhookSubscriptionFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: { id: true, url: true, eventsJson: true } })
    )
    expect(mocks.queueAdd).toHaveBeenCalledTimes(1)
    const job = mocks.queueAdd.mock.calls[0][1] as WebhookDeliveryPayload
    expect(job.subscriptionId).toBe("sub-1")
    expect("secret" in job).toBe(false)
  })
})

describe("supported webhook events", () => {
  it("offers only queued events plus * and prefix wildcards", () => {
    expect(getWebhookSubscriptionAvailableEvents()).toEqual([
      "*",
      "deal.*",
      "message.*",
      "deal.created",
      "deal.stage_changed",
      "message.received",
      "message.sent",
    ])
  })

  it("validates event patterns against the queued set", () => {
    expect(isSupportedWebhookEventPattern("*")).toBe(true)
    expect(isSupportedWebhookEventPattern("deal.*")).toBe(true)
    expect(isSupportedWebhookEventPattern("deal.created")).toBe(true)
    expect(isSupportedWebhookEventPattern("contact.created")).toBe(false)
    expect(isSupportedWebhookEventPattern("contact.*")).toBe(false)
    expect(isSupportedWebhookEventPattern(".*")).toBe(false)
  })
})
