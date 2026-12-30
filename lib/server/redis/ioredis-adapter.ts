import { Redis as IORedis } from "ioredis"

import { maybeDeserialize, serializeRedisValue, toScoredEntries } from "./serialization"
import type {
  RedisClientLike,
  RedisPipelineLike,
  RedisZRangeOptions,
  RedisZRangeWithScoresOptions,
  RedisZRangeWithoutScoresOptions,
  SetOptions,
  ZAddMember,
  ZRangeScoredEntry,
} from "./types"

type IORedisPipeline = ReturnType<IORedis["pipeline"]>

function readPositiveIntegerEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim()
  if (!raw) return fallback
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function applySetOnIORedisPipeline(
  pipelineClient: IORedisPipeline,
  key: string,
  payload: string,
  options?: SetOptions
): void {
  if (!options) {
    pipelineClient.set(key, payload)
    return
  }

  if (typeof options.ex === "number") {
    if (options.nx) {
      pipelineClient.set(key, payload, "EX", options.ex, "NX")
      return
    }
    if (options.xx) {
      pipelineClient.set(key, payload, "EX", options.ex, "XX")
      return
    }
    pipelineClient.set(key, payload, "EX", options.ex)
    return
  }

  if (typeof options.px === "number") {
    if (options.nx) {
      pipelineClient.set(key, payload, "PX", options.px, "NX")
      return
    }
    if (options.xx) {
      pipelineClient.set(key, payload, "PX", options.px, "XX")
      return
    }
    pipelineClient.set(key, payload, "PX", options.px)
    return
  }

  if (options.nx) {
    pipelineClient.set(key, payload, "NX")
    return
  }

  if (options.xx) {
    pipelineClient.set(key, payload, "XX")
    return
  }

  pipelineClient.set(key, payload)
}

function applySetOnIORedisClient(
  client: IORedis,
  key: string,
  payload: string,
  options?: SetOptions
): Promise<unknown> {
  if (!options) {
    return client.set(key, payload)
  }

  if (typeof options.ex === "number") {
    if (options.nx) {
      return client.set(key, payload, "EX", options.ex, "NX")
    }
    if (options.xx) {
      return client.set(key, payload, "EX", options.ex, "XX")
    }
    return client.set(key, payload, "EX", options.ex)
  }

  if (typeof options.px === "number") {
    if (options.nx) {
      return client.set(key, payload, "PX", options.px, "NX")
    }
    if (options.xx) {
      return client.set(key, payload, "PX", options.px, "XX")
    }
    return client.set(key, payload, "PX", options.px)
  }

  if (options.nx) {
    return client.set(key, payload, "NX")
  }

  if (options.xx) {
    return client.set(key, payload, "XX")
  }

  return client.set(key, payload)
}

class IORedisPipelineAdapter implements RedisPipelineLike {
  constructor(
    private readonly pipelineClient: IORedisPipeline,
    private readonly ensureReady: () => Promise<void>
  ) {}

  set(key: string, value: unknown, options?: SetOptions): RedisPipelineLike {
    const payload = serializeRedisValue(value)
    applySetOnIORedisPipeline(this.pipelineClient, key, payload, options)
    return this
  }

  del(...keys: string[]): RedisPipelineLike {
    if (keys.length > 0) {
      this.pipelineClient.del(...keys)
    }
    return this
  }

  get(key: string): RedisPipelineLike {
    this.pipelineClient.get(key)
    return this
  }

  sadd(key: string, ...members: string[]): RedisPipelineLike {
    if (members.length > 0) {
      this.pipelineClient.sadd(key, ...members)
    }
    return this
  }

  srem(key: string, ...members: string[]): RedisPipelineLike {
    if (members.length > 0) {
      this.pipelineClient.srem(key, ...members)
    }
    return this
  }

  async exec(): Promise<unknown> {
    await this.ensureReady()
    return this.pipelineClient.exec()
  }
}

export class IORedisAdapter implements RedisClientLike {
  private readonly readyTimeoutMs = readPositiveIntegerEnv("REDIS_READY_TIMEOUT_MS", 1500)
  private readyPromise: Promise<void> | null = null

  constructor(private readonly client: IORedis) {}

  private async ensureReady(): Promise<void> {
    if (
      this.client.status === "ready" ||
      typeof this.client.once !== "function" ||
      typeof this.client.off !== "function"
    ) {
      return
    }

    if (this.readyPromise) return this.readyPromise

    this.readyPromise = new Promise<void>((resolve, reject) => {
      let timeout: NodeJS.Timeout | null = null

      const cleanup = () => {
        if (timeout) clearTimeout(timeout)
        this.client.off("ready", onReady)
        this.client.off("end", onEnd)
      }

      const onReady = () => {
        cleanup()
        resolve()
      }

      const onEnd = () => {
        cleanup()
        reject(new Error("redis_connection_closed_before_ready"))
      }

      timeout = setTimeout(() => {
        cleanup()
        reject(new Error(`redis_ready_timeout:${this.client.status}`))
      }, this.readyTimeoutMs)

      this.client.once("ready", onReady)
      this.client.once("end", onEnd)

      if (this.client.status === "wait") {
        this.client.connect().catch(() => {
          // Connection errors are surfaced through the timeout above and the shared
          // Redis error listener. Keeping one bounded wait avoids startup command spam.
        })
      }
    }).finally(() => {
      this.readyPromise = null
    })

    return this.readyPromise
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    await this.ensureReady()
    return operation()
  }

  async get<T = unknown>(key: string): Promise<T | null> {
    const value = await this.run(() => this.client.get(key))
    if (value === null) return null
    return maybeDeserialize<T>(value) as T
  }

  async set(key: string, value: unknown, options?: SetOptions): Promise<unknown> {
    const payload = serializeRedisValue(value)
    return this.run(() => applySetOnIORedisClient(this.client, key, payload, options))
  }

  async setex(key: string, seconds: number, value: unknown): Promise<unknown> {
    return this.run(() => this.client.setex(key, seconds, serializeRedisValue(value)))
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0
    return this.run(() => this.client.del(...keys))
  }

  async exists(key: string): Promise<number> {
    return this.run(() => this.client.exists(key))
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.run(() => this.client.expire(key, seconds))
  }

  async pexpire(key: string, ms: number): Promise<number> {
    return this.run(() => this.client.pexpire(key, ms))
  }

  async pttl(key: string): Promise<number> {
    return this.run(() => this.client.pttl(key))
  }

  async incr(key: string): Promise<number> {
    return this.run(() => this.client.incr(key))
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.run(() => this.client.sadd(key, ...members))
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.run(() => this.client.srem(key, ...members))
  }

  async smembers(key: string): Promise<string[]> {
    return this.run(() => this.client.smembers(key))
  }

  pipeline(): RedisPipelineLike {
    return new IORedisPipelineAdapter(this.client.pipeline(), () => this.ensureReady())
  }

  async mget<T = unknown>(...keys: string[]): Promise<Array<T | null>> {
    if (keys.length === 0) return []

    const values = await this.run(() => this.client.mget(...keys))
    return values.map((value) => {
      if (value === null) return null
      return maybeDeserialize<T>(value) as T
    })
  }

  async scan(cursor: string, options?: { match?: string; count?: number }): Promise<[string, string[]]> {
    const match = options?.match
    const count = options?.count

    if (match && typeof count === "number") {
      return this.run(() => this.client.scan(cursor, "MATCH", match, "COUNT", count))
    }
    if (match) {
      return this.run(() => this.client.scan(cursor, "MATCH", match))
    }
    if (typeof count === "number") {
      return this.run(() => this.client.scan(cursor, "COUNT", count))
    }
    return this.run(() => this.client.scan(cursor))
  }

  async zremrangebyscore(key: string, min: number, max: number): Promise<number> {
    return this.run(() => this.client.zremrangebyscore(key, min, max))
  }

  async zcard(key: string): Promise<number> {
    return this.run(() => this.client.zcard(key))
  }

  async zrange(
    key: string,
    start: number,
    stop: number,
    options: RedisZRangeWithScoresOptions
  ): Promise<ZRangeScoredEntry[]>
  async zrange(
    key: string,
    start: number,
    stop: number,
    options?: RedisZRangeWithoutScoresOptions
  ): Promise<string[]>
  async zrange(
    key: string,
    start: number,
    stop: number,
    options?: RedisZRangeOptions
  ): Promise<string[] | ZRangeScoredEntry[]> {
    const byScore = options?.byScore === true
    const rev = options?.rev === true
    const withScores = options?.withScores === true
    const hasLimit = typeof options?.offset === "number" && typeof options?.count === "number"

    if (byScore) {
      if (withScores) {
        if (rev) {
          const raw = await this.run(() =>
            hasLimit
              ? this.client.zrevrangebyscore(
                key,
                stop,
                start,
                "WITHSCORES",
                "LIMIT",
                options.offset!,
                options.count!
              )
              : this.client.zrevrangebyscore(key, stop, start, "WITHSCORES")
          )
          return toScoredEntries(raw)
        }

        const raw = await this.run(() =>
          hasLimit
            ? this.client.zrangebyscore(
              key,
              start,
              stop,
              "WITHSCORES",
              "LIMIT",
              options.offset!,
              options.count!
            )
            : this.client.zrangebyscore(key, start, stop, "WITHSCORES")
        )
        return toScoredEntries(raw)
      }

      if (rev) {
        return this.run(() =>
          hasLimit
            ? this.client.zrevrangebyscore(key, stop, start, "LIMIT", options.offset!, options.count!)
            : this.client.zrevrangebyscore(key, stop, start)
        )
      }

      return this.run(() =>
        hasLimit
          ? this.client.zrangebyscore(key, start, stop, "LIMIT", options.offset!, options.count!)
          : this.client.zrangebyscore(key, start, stop)
      )
    }

    if (withScores) {
      const raw = await this.run(() =>
        rev
          ? this.client.zrevrange(key, start, stop, "WITHSCORES")
          : this.client.zrange(key, start, stop, "WITHSCORES")
      )
      return toScoredEntries(raw)
    }

    return this.run(() =>
      rev
        ? this.client.zrevrange(key, start, stop)
        : this.client.zrange(key, start, stop)
    )
  }

  async zadd(key: string, members: ZAddMember | ZAddMember[]): Promise<number> {
    const list = Array.isArray(members) ? members : [members]
    if (list.length === 0) return 0

    await this.ensureReady()
    let total = 0
    for (const entry of list) {
      const added = await this.client.zadd(key, String(entry.score), entry.member)
      total += added
    }
    return total
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.run(() => this.client.zrem(key, ...members))
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.run(() => this.client.publish(channel, message))
  }

  async lpush(key: string, ...values: string[]): Promise<number> {
    if (values.length === 0) {
      return this.run(() => this.client.llen(key))
    }
    return this.run(() => this.client.lpush(key, ...values))
  }

  async ltrim(key: string, start: number, stop: number): Promise<string> {
    return this.run(() => this.client.ltrim(key, start, stop))
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.run(() => this.client.lrange(key, start, stop))
  }

  async rpop(key: string): Promise<string | null> {
    return this.run(() => this.client.rpop(key))
  }

  async lrem(key: string, count: number, value: string): Promise<number> {
    return this.run(() => this.client.lrem(key, count, value))
  }

  async llen(key: string): Promise<number> {
    return this.run(() => this.client.llen(key))
  }

  async hget<T = unknown>(key: string, field: string): Promise<T | string | null> {
    const value = await this.run(() => this.client.hget(key, field))
    if (value === null) {
      return null
    }
    return maybeDeserialize<T>(value)
  }

  async keys(pattern: string): Promise<string[]> {
    return this.run(() => this.client.keys(pattern))
  }

  async eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.run(() => this.client.eval(script, keys.length, ...keys, ...args))
  }

  async ping(): Promise<string> {
    return this.run(() => this.client.ping())
  }
}
