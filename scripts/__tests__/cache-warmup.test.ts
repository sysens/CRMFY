import { beforeEach, describe, expect, it, vi } from "vitest"

import { maybeDeserialize, serializeRedisValue } from "@/lib/server/redis/serialization"

const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(),
  listWithDefault: vi.fn(),
  findAdmin: vi.fn(),
}))

// Haqiqiy adapter kabi: yozishda JSON, o'qishda obyekt
vi.mock("@/lib/server/redis", () => ({
  redis: {
    set: async (key: string, value: unknown) => mocks.store.set(key, serializeRedisValue(value)),
    get: async (key: string) => {
      const raw = mocks.store.get(key)
      return raw === undefined ? null : maybeDeserialize(raw)
    },
  },
}))
vi.mock("@/lib/server/db", () => ({ prisma: { workspaceMember: { findFirst: mocks.findAdmin } } }))
vi.mock("@/lib/server/logger", () => ({ logger: { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() } }))
vi.mock("@/lib/server/services/pipeline", () => ({ pipelineService: { listWithDefault: mocks.listWithDefault } }))

import { getWarmupStatus, runCacheWarmup } from "../cache-warmup"

describe("cache warmup", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.store.clear()
  })

  it("warms the pipeline list the application reads and can report its last run", async () => {
    mocks.findAdmin
      .mockResolvedValueOnce({ user: { id: "user-1", name: "Ali" }, workspace: { name: "Kompaniya" } })
      .mockResolvedValueOnce(null)
    mocks.listWithDefault.mockResolvedValue([{ stages: [{}, {}] }, { stages: [{}] }])

    expect(await getWarmupStatus()).toEqual({ lastRun: null, stats: null })
    const stats = await runCacheWarmup({ workspaceIds: ["ws-1", "ws-without-admin"] })

    expect(mocks.listWithDefault.mock.calls).toEqual([["ws-1", "user-1", "Ali", "Kompaniya"]])
    expect(stats).toMatchObject({ workspacesProcessed: 2, pipelinesCached: 2, stagesCached: 3, errors: 0 })
    expect(await getWarmupStatus()).toEqual({ lastRun: expect.any(String), stats })
  })
})
