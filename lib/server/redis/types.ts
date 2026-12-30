export type SetOptions = {
  ex?: number
  px?: number
  nx?: boolean
  xx?: boolean
}

export type ScanOptions = {
  match?: string
  count?: number
}

export type RedisZRangeBaseOptions = {
  byScore?: boolean
  rev?: boolean
  offset?: number
  count?: number
}

export type RedisZRangeWithScoresOptions = RedisZRangeBaseOptions & {
  withScores: true
}

export type RedisZRangeWithoutScoresOptions = RedisZRangeBaseOptions & {
  withScores?: false
}

export type RedisZRangeOptions = RedisZRangeWithScoresOptions | RedisZRangeWithoutScoresOptions

export type ZAddMember = {
  score: number
  member: string
}

export type ZRangeScoredEntry = {
  member: string
  score: number
}

export interface RedisPipelineLike {
  set(key: string, value: unknown, options?: SetOptions): RedisPipelineLike
  del(...keys: string[]): RedisPipelineLike
  get(key: string): RedisPipelineLike
  sadd(key: string, ...members: string[]): RedisPipelineLike
  srem(key: string, ...members: string[]): RedisPipelineLike
  exec(): Promise<unknown>
}

export interface RedisClientLike {
  get<T = unknown>(key: string): Promise<T | null>
  set(key: string, value: unknown, options?: SetOptions): Promise<unknown>
  setex(key: string, seconds: number, value: unknown): Promise<unknown>
  del(...keys: string[]): Promise<number>
  exists(key: string): Promise<number>
  expire(key: string, seconds: number): Promise<number>
  pexpire(key: string, ms: number): Promise<number>
  pttl(key: string): Promise<number>
  incr(key: string): Promise<number>
  sadd(key: string, ...members: string[]): Promise<number>
  srem(key: string, ...members: string[]): Promise<number>
  smembers(key: string): Promise<string[]>
  pipeline(): RedisPipelineLike
  mget<T = unknown>(...keys: string[]): Promise<Array<T | null>>
  scan(cursor: string, options?: ScanOptions): Promise<[string, string[]]>
  zremrangebyscore(key: string, min: number, max: number): Promise<number>
  zcard(key: string): Promise<number>
  zrange(key: string, start: number, stop: number, options: RedisZRangeWithScoresOptions): Promise<ZRangeScoredEntry[]>
  zrange(key: string, start: number, stop: number, options?: RedisZRangeWithoutScoresOptions): Promise<string[]>
  zadd(key: string, members: ZAddMember | ZAddMember[]): Promise<number>
  zrem(key: string, ...members: string[]): Promise<number>
  publish(channel: string, message: string): Promise<number>
  lpush(key: string, ...values: string[]): Promise<number>
  ltrim(key: string, start: number, stop: number): Promise<string>
  lrange(key: string, start: number, stop: number): Promise<string[]>
  rpop(key: string): Promise<string | null>
  lrem(key: string, count: number, value: string): Promise<number>
  llen(key: string): Promise<number>
  hget<T = unknown>(key: string, field: string): Promise<T | string | null>
  keys(pattern: string): Promise<string[]>
  eval(script: string, keys: string[], args: string[]): Promise<unknown>
  ping(): Promise<string>
}
