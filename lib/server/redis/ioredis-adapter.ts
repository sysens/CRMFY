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
  constructor(private readonly pipelineClient: IORedisPipeline) {}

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
    return this.pipelineClient.exec()
  }
}

export class IORedisAdapter implements RedisClientLike {
  constructor(private readonly client: IORedis) {}

  async get<T = unknown>(key: string): Promise<T | null> {
    const value = await this.client.get(key)
    if (value === null) return null
    return maybeDeserialize<T>(value) as T
  }

  async set(key: string, value: unknown, options?: SetOptions): Promise<unknown> {
    const payload = serializeRedisValue(value)
    return applySetOnIORedisClient(this.client, key, payload, options)
  }

  async setex(key: string, seconds: number, value: unknown): Promise<unknown> {
    return this.client.setex(key, seconds, serializeRedisValue(value))
  }

  async del(...keys: string[]): Promise<number> {
    if (keys.length === 0) return 0
    return this.client.del(...keys)
  }

  async exists(key: string): Promise<number> {
    return this.client.exists(key)
  }

  async expire(key: string, seconds: number): Promise<number> {
    return this.client.expire(key, seconds)
  }

  async pexpire(key: string, ms: number): Promise<number> {
    return this.client.pexpire(key, ms)
  }

  async incr(key: string): Promise<number> {
    return this.client.incr(key)
  }

  async sadd(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.client.sadd(key, ...members)
  }

  async srem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.client.srem(key, ...members)
  }

  async smembers(key: string): Promise<string[]> {
    return this.client.smembers(key)
  }

  pipeline(): RedisPipelineLike {
    return new IORedisPipelineAdapter(this.client.pipeline())
  }

  async mget<T = unknown>(...keys: string[]): Promise<Array<T | null>> {
    if (keys.length === 0) return []

    const values = await this.client.mget(...keys)
    return values.map((value) => {
      if (value === null) return null
      return maybeDeserialize<T>(value) as T
    })
  }

  async scan(cursor: string, options?: { match?: string; count?: number }): Promise<[string, string[]]> {
    if (options?.match && typeof options.count === "number") {
      return this.client.scan(cursor, "MATCH", options.match, "COUNT", options.count)
    }
    if (options?.match) {
      return this.client.scan(cursor, "MATCH", options.match)
    }
    if (typeof options?.count === "number") {
      return this.client.scan(cursor, "COUNT", options.count)
    }
    return this.client.scan(cursor)
  }

  async zremrangebyscore(key: string, min: number, max: number): Promise<number> {
    return this.client.zremrangebyscore(key, min, max)
  }

  async zcard(key: string): Promise<number> {
    return this.client.zcard(key)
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
          const raw = hasLimit
            ? await this.client.zrevrangebyscore(
                key,
                stop,
                start,
                "WITHSCORES",
                "LIMIT",
                options.offset!,
                options.count!
              )
            : await this.client.zrevrangebyscore(key, stop, start, "WITHSCORES")
          return toScoredEntries(raw)
        }

        const raw = hasLimit
          ? await this.client.zrangebyscore(
              key,
              start,
              stop,
              "WITHSCORES",
              "LIMIT",
              options.offset!,
              options.count!
            )
          : await this.client.zrangebyscore(key, start, stop, "WITHSCORES")
        return toScoredEntries(raw)
      }

      if (rev) {
        return hasLimit
          ? this.client.zrevrangebyscore(key, stop, start, "LIMIT", options.offset!, options.count!)
          : this.client.zrevrangebyscore(key, stop, start)
      }

      return hasLimit
        ? this.client.zrangebyscore(key, start, stop, "LIMIT", options.offset!, options.count!)
        : this.client.zrangebyscore(key, start, stop)
    }

    if (withScores) {
      const raw = rev
        ? await this.client.zrevrange(key, start, stop, "WITHSCORES")
        : await this.client.zrange(key, start, stop, "WITHSCORES")
      return toScoredEntries(raw)
    }

    return rev
      ? this.client.zrevrange(key, start, stop)
      : this.client.zrange(key, start, stop)
  }

  async zadd(key: string, members: ZAddMember | ZAddMember[]): Promise<number> {
    const list = Array.isArray(members) ? members : [members]
    if (list.length === 0) return 0

    let total = 0
    for (const entry of list) {
      const added = await this.client.zadd(key, String(entry.score), entry.member)
      total += added
    }
    return total
  }

  async zrem(key: string, ...members: string[]): Promise<number> {
    if (members.length === 0) return 0
    return this.client.zrem(key, ...members)
  }

  async publish(channel: string, message: string): Promise<number> {
    return this.client.publish(channel, message)
  }

  async lpush(key: string, ...values: string[]): Promise<number> {
    if (values.length === 0) {
      return this.client.llen(key)
    }
    return this.client.lpush(key, ...values)
  }

  async ltrim(key: string, start: number, stop: number): Promise<string> {
    return this.client.ltrim(key, start, stop)
  }

  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    return this.client.lrange(key, start, stop)
  }

  async rpop(key: string): Promise<string | null> {
    return this.client.rpop(key)
  }

  async lrem(key: string, count: number, value: string): Promise<number> {
    return this.client.lrem(key, count, value)
  }

  async llen(key: string): Promise<number> {
    return this.client.llen(key)
  }

  async hget<T = unknown>(key: string, field: string): Promise<T | string | null> {
    const value = await this.client.hget(key, field)
    if (value === null) {
      return null
    }
    return maybeDeserialize<T>(value)
  }

  async keys(pattern: string): Promise<string[]> {
    return this.client.keys(pattern)
  }

  async eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    return this.client.eval(script, keys.length, ...keys, ...args)
  }

  async ping(): Promise<string> {
    return this.client.ping()
  }
}
