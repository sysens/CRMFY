import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Minimal in-memory Redis that mirrors the semantics of the Lua scripts used by
 * lib/server/queue.ts (dispatch is done by script content).
 */
const store = vi.hoisted(() => {
  const lists = new Map<string, string[]>()
  const zsets = new Map<string, Array<{ score: number; member: string }>>()
  const strings = new Map<string, string>()

  const list = (key: string) => {
    let value = lists.get(key)
    if (!value) {
      value = []
      lists.set(key, value)
    }
    return value
  }
  const lpush = (key: string, ...values: string[]) => {
    const l = list(key)
    for (const v of values) l.unshift(v)
    return l.length
  }
  const lrem = (key: string, count: number, value: string) => {
    const l = list(key)
    let removed = 0
    for (let i = 0; i < l.length && (count === 0 || removed < count); ) {
      if (l[i] === value) {
        l.splice(i, 1)
        removed += 1
      } else {
        i += 1
      }
    }
    return removed
  }
  const normalizeIndex = (length: number, index: number) => (index < 0 ? length + index : index)
  const lrange = (key: string, start: number, stop: number) => {
    const l = list(key)
    const s = Math.max(0, normalizeIndex(l.length, start))
    const e = Math.min(l.length - 1, normalizeIndex(l.length, stop))
    return e < s ? [] : l.slice(s, e + 1)
  }
  const ltrim = (key: string, start: number, stop: number) => {
    lists.set(key, lrange(key, start, stop))
    return "OK"
  }
  const zset = (key: string) => {
    let value = zsets.get(key)
    if (!value) {
      value = []
      zsets.set(key, value)
    }
    return value
  }
  const zadd = (key: string, score: number, member: string) => {
    const z = zset(key)
    const existing = z.find((entry) => entry.member === member)
    if (existing) {
      existing.score = score
      return 0
    }
    z.push({ score, member })
    z.sort((a, b) => a.score - b.score)
    return 1
  }

  const evalScript = (script: string, keys: string[], args: string[]): unknown => {
    if (script.includes("RPOP")) {
      const job = list(keys[0]).pop()
      if (!job) return null
      lpush(keys[1], job)
      return job
    }
    if (script.includes("'PX', ARGV[3]")) {
      if (lrem(keys[0], 1, args[0]) === 0) return 0
      lpush(keys[0], args[1])
      strings.set(keys[1], "1")
      return 1
    }
    if (script.includes("INCR")) {
      const removed = lrem(keys[0], 1, args[0])
      strings.delete(keys[1])
      strings.set(keys[2], String(Number(strings.get(keys[2]) ?? "0") + 1))
      return removed
    }
    if (script.includes("ZADD")) {
      const removed = lrem(keys[0], 1, args[0])
      strings.delete(keys[1])
      if (removed === 0) return 0
      zadd(keys[2], Number(args[2]), args[1])
      return 1
    }
    if (script.includes("EXISTS")) {
      if (strings.has(keys[2])) return 0
      if (lrem(keys[0], 1, args[0]) === 0) return 0
      lpush(keys[1], args[1])
      const maxLen = Number(args[2])
      if (maxLen > 0) ltrim(keys[1], 0, maxLen - 1)
      return 1
    }
    if (script.includes("ZRANGEBYSCORE")) {
      const now = Number(args[0])
      const limit = Number(args[1])
      const z = zset(keys[0])
      const due = z.filter((entry) => entry.score <= now).slice(0, limit)
      for (const entry of due) {
        z.splice(z.indexOf(entry), 1)
        lpush(keys[1], entry.member)
      }
      return due.length
    }
    if (script.includes("LTRIM")) {
      const removed = lrem(keys[0], 1, args[0])
      strings.delete(keys[1])
      if (removed === 0) return 0
      lpush(keys[2], args[1])
      const maxLen = Number(args[2])
      if (maxLen > 0) ltrim(keys[2], 0, maxLen - 1)
      return 1
    }
    throw new Error(`unexpected script: ${script}`)
  }

  return {
    lists,
    zsets,
    strings,
    reset() {
      lists.clear()
      zsets.clear()
      strings.clear()
    },
    redis: {
      eval: vi.fn(async (script: string, keys: string[], args: string[]) => evalScript(script, keys, args)),
      lrange: vi.fn(async (key: string, start: number, stop: number) => lrange(key, start, stop)),
      lrem: vi.fn(async (key: string, count: number, value: string) => lrem(key, count, value)),
      lpush: vi.fn(async (key: string, ...values: string[]) => lpush(key, ...values)),
      ltrim: vi.fn(async (key: string, start: number, stop: number) => ltrim(key, start, stop)),
      llen: vi.fn(async (key: string) => list(key).length),
      incr: vi.fn(async (key: string) => {
        const next = Number(strings.get(key) ?? "0") + 1
        strings.set(key, String(next))
        return next
      }),
      get: vi.fn(async (key: string) => strings.get(key) ?? null),
      set: vi.fn(async (key: string, value: string, options?: { nx?: boolean }) => {
        if (options?.nx && strings.has(key)) return null
        strings.set(key, value)
        return "OK"
      }),
      del: vi.fn(async (...keys: string[]) => {
        let removed = 0
        for (const key of keys) {
          if (strings.delete(key) || lists.delete(key) || zsets.delete(key)) removed += 1
        }
        return removed
      }),
      pexpire: vi.fn(async (key: string) => (strings.has(key) ? 1 : 0)),
      zadd: vi.fn(async (key: string, member: { score: number; member: string }) =>
        zadd(key, member.score, member.member)
      ),
      zcard: vi.fn(async (key: string) => zset(key).length),
    },
  }
})

vi.mock("@/lib/server/redis", () => ({
  redis: store.redis,
}))

vi.mock("@/lib/server/logger", () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock("@sentry/nextjs", () => ({
  captureException: vi.fn(),
}))

function buildJob(overrides: Record<string, unknown> = {}) {
  const now = Date.now()
  return JSON.stringify({
    id: "job-1",
    data: { value: "x" },
    createdAt: now - 120_000,
    attempts: 1,
    maxAttempts: 3,
    status: "processing",
    processingStartedAt: now - 60_000,
    ...overrides,
  })
}

describe("queue stale processing recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.reset()
  })

  it("requeues timed out processing jobs back to pending", async () => {
    const staleJob = buildJob()
    store.lists.set("queue:email:processing", [staleJob])

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")
    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(1)
    expect(store.lists.get("queue:email:processing")).toEqual([])
    const pending = store.lists.get("queue:email") ?? []
    expect(pending).toHaveLength(1)
    expect(pending[0]).toContain("\"status\":\"pending\"")
  })

  it("ignores fresh processing jobs", async () => {
    const freshJob = buildJob({ processingStartedAt: Date.now() - 5_000 })
    store.lists.set("queue:email:processing", [freshJob])

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")
    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(0)
    expect(store.redis.eval).not.toHaveBeenCalled()
    expect(store.lists.get("queue:email:processing")).toEqual([freshJob])
  })

  it("does not requeue a job whose lease is still alive (still running elsewhere)", async () => {
    const staleJob = buildJob()
    store.lists.set("queue:email:processing", [staleJob])
    store.strings.set("queue:email:lease:job-1", "1")

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")
    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(0)
    expect(store.lists.get("queue:email:processing")).toEqual([staleJob])
  })

  it("moves abandoned jobs that exhausted their attempts to failed + DLQ", async () => {
    const staleJob = buildJob({ attempts: 3, maxAttempts: 3 })
    store.lists.set("queue:email:processing", [staleJob])

    const { requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")
    const recoveredCount = await requeueTimedOutProcessingJobs("email", 30_000)

    expect(recoveredCount).toBe(0)
    expect(store.lists.get("queue:email") ?? []).toHaveLength(0)
    expect(store.lists.get("queue:email:failed")).toHaveLength(1)
    expect(store.lists.get("dlq:email")).toHaveLength(1)
  })

  it("tells the queue owner about an abandoned job, but not about a recovered one", async () => {
    const { createQueue, requeueTimedOutProcessingJobs } = await import("@/lib/server/queue")
    const onAbandoned = vi.fn(async () => {})
    createQueue("owned", { onAbandoned })
    store.lists.set("queue:owned:processing", [
      buildJob({ data: { value: "dead" }, attempts: 3 }),
      buildJob({ id: "job-2" }),
    ])

    await requeueTimedOutProcessingJobs("owned", 30_000)

    expect(onAbandoned.mock.calls).toEqual([[{ value: "dead" }]])
  })
})

describe("queue processing", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    store.reset()
  })

  it("promotes due delayed jobs and processes them in processQueueOnce", async () => {
    const { createQueue, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("delayed-test")
    await queue.add("job", { value: "later" }, { delay: 60_000 })

    const delayed = store.zsets.get("queue:delayed-test:delayed") ?? []
    expect(delayed).toHaveLength(1)
    // Make it due.
    delayed[0].score = Date.now() - 1

    const processor = vi.fn(async () => {})
    const processed = await processQueueOnce("delayed-test", processor, 5)

    expect(processed).toBe(1)
    expect(processor).toHaveBeenCalledWith(
      { value: "later" },
      expect.objectContaining({ attempt: 1, maxAttempts: 3, isFinalAttempt: false })
    )
    expect(store.lists.get("queue:delayed-test:processing")).toEqual([])
    expect(store.strings.get("queue:delayed-test:completed:count")).toBe("1")
  })

  it("does not run delayed jobs before they are due", async () => {
    const { createQueue, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("future-test")
    await queue.add("job", { value: "later" }, { delay: 60_000 })

    const processor = vi.fn(async () => {})
    const processed = await processQueueOnce("future-test", processor, 5)

    expect(processed).toBe(0)
    expect(processor).not.toHaveBeenCalled()
  })

  it("schedules failed jobs for a delayed retry with backoff and keeps completed steps", async () => {
    const { createQueue, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("retry-test")
    await queue.add("job", { value: "boom" })

    const before = Date.now()
    const processed = await processQueueOnce("retry-test", async (_data, ctx) => {
      await ctx.markStepCompleted("automations")
      throw new Error("webhook failed")
    })

    expect(processed).toBe(0)
    expect(store.lists.get("queue:retry-test") ?? []).toHaveLength(0)
    expect(store.lists.get("queue:retry-test:processing")).toEqual([])
    const delayed = store.zsets.get("queue:retry-test:delayed") ?? []
    expect(delayed).toHaveLength(1)
    expect(delayed[0].score).toBeGreaterThanOrEqual(before + 5_000)
    const retried = JSON.parse(delayed[0].member)
    expect(retried.status).toBe("pending")
    expect(retried.attempts).toBe(1)
    expect(retried.completedSteps).toEqual(["automations"])

    // Next attempt sees the completed step.
    delayed[0].score = Date.now() - 1
    const seen: boolean[] = []
    await processQueueOnce("retry-test", async (_data, ctx) => {
      seen.push(ctx.isStepCompleted("automations"))
      expect(ctx.attempt).toBe(2)
    })
    expect(seen).toEqual([true])
  })

  it("re-queues a deferred job without using an attempt, even on the last one", async () => {
    const { createQueue, JobDeferredError, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("defer-test")
    await queue.add("job", { value: "wait" }, { maxAttempts: 1 })

    const before = Date.now()
    await processQueueOnce("defer-test", async () => {
      throw new JobDeferredError("not yet", 1_000)
    })

    expect(store.lists.get("queue:defer-test:failed") ?? []).toHaveLength(0)
    const delayed = store.zsets.get("queue:defer-test:delayed") ?? []
    expect(delayed).toHaveLength(1)
    expect(delayed[0].score).toBeGreaterThanOrEqual(before + 1_000)
    expect(JSON.parse(delayed[0].member)).toMatchObject({ status: "pending", attempts: 0 })
  })

  it("moves jobs to failed + DLQ after the final attempt", async () => {
    const { createQueue, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("final-test")
    await queue.add("job", { value: "boom" }, { maxAttempts: 1 })

    const contexts: Array<{ isFinalAttempt: boolean }> = []
    await processQueueOnce("final-test", async (_data, ctx) => {
      contexts.push({ isFinalAttempt: ctx.isFinalAttempt })
      throw new Error("permanent")
    })

    expect(contexts).toEqual([{ isFinalAttempt: true }])
    expect(store.lists.get("queue:final-test:processing")).toEqual([])
    expect(store.lists.get("queue:final-test:failed")).toHaveLength(1)
    expect(store.lists.get("dlq:final-test")).toHaveLength(1)
  })

  it("blocking workers promote delayed jobs before claiming", async () => {
    const { createQueue, createWorker } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("blocking-test")
    await queue.add("job", { value: "wait-node" }, { delay: 60_000 })
    const delayed = store.zsets.get("queue:blocking-test:delayed") ?? []
    delayed[0].score = Date.now() - 1

    const processed: string[] = []
    const worker = createWorker<{ value: string }>("blocking-test", async (data) => {
      processed.push(data.value)
    })

    worker.start()
    for (let i = 0; i < 50 && processed.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    worker.stop()

    expect(processed).toEqual(["wait-node"])
  })

  it.each([true, false])("close() waits for the running job and claims nothing after it (blocking: %s)", async (useBlocking) => {
    const { createQueue, createWorker } = await import("@/lib/server/queue")
    const name = `close-test-${useBlocking}`
    const queue = createQueue<{ value: string }>(name)
    await queue.add("job", { value: "first" })
    await queue.add("job", { value: "second" })

    let finishJob = () => {}
    const jobGate = new Promise<void>((resolve) => { finishJob = resolve })
    const started: string[] = []
    const worker = createWorker<{ value: string }>(name, async (data) => {
      started.push(data.value)
      await jobGate
    }, { useBlocking })
    worker.start()
    await vi.waitFor(() => expect(started).toEqual(["first"]))

    let closed = false
    const closing = worker.close().then(() => { closed = true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(closed).toBe(false)

    finishJob()
    await closing
    expect(store.lists.get(`queue:${name}:processing`)).toEqual([])
    expect(started).toEqual(["first"])
    expect(store.lists.get(`queue:${name}`)).toHaveLength(1)
  })

  it("persists completed steps while the job runs, so a killed worker does not repeat them", async () => {
    const { createQueue, processQueueOnce } = await import("@/lib/server/queue")
    const queue = createQueue<{ value: string }>("step-test")
    await queue.add("job", { value: "event" })

    let stored: string[] = []
    await processQueueOnce("step-test", async (_data, ctx) => {
      await ctx.markStepCompleted("timeline")
      await ctx.markStepCompleted("automations")
      stored = [...(store.lists.get("queue:step-test:processing") ?? [])]
    })

    expect(stored).toHaveLength(1)
    expect(JSON.parse(stored[0])).toMatchObject({
      status: "processing",
      completedSteps: ["timeline", "automations"],
    })
    // The rewritten entry is the one that gets completed.
    expect(store.lists.get("queue:step-test:processing")).toEqual([])
  })
})
