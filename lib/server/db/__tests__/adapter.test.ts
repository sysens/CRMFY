import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createPgAdapter, toPgConnectionString } from "../adapter"
import { isDatabaseConnectionFailure } from "../connection-errors"

function sslParams(url: string) {
  const params = new URL(toPgConnectionString(url)).searchParams
  return [params.get("sslmode"), params.get("uselibpqcompat")]
}

describe("toPgConnectionString", () => {
  beforeEach(() => vi.stubEnv("DATABASE_SSLMODE", ""))
  afterEach(() => vi.unstubAllEnvs())

  it("leaves local and docker hosts without TLS", () => {
    expect(sslParams("postgresql://u:p@localhost:5432/db")).toEqual([null, null])
    expect(sslParams("postgresql://u:p@postgres:5432/db")).toEqual([null, null])
  })

  it("encrypts remote hosts and accepts a private CA, as Prisma's require did", () => {
    expect(sslParams("postgresql://u:p@db.example.com/db")).toEqual(["require", "true"])
    expect(sslParams("postgresql://u:p@db.example.com/db?sslmode=require")).toEqual(["require", "true"])
  })

  it("keeps certificate verification when it is asked for", () => {
    expect(sslParams("postgresql://u:p@db.example.com/db?sslmode=verify-full")).toEqual(["verify-full", null])
    expect(sslParams("postgresql://u:p@db.example.com/db?sslmode=require&sslaccept=strict")).toEqual(["require", null])
  })

  it("does not fall back to pg's localhost default when the URL is missing", () => {
    expect(() => createPgAdapter(undefined)).toThrow("DATABASE_URL")
  })
})

describe("isDatabaseConnectionFailure", () => {
  const prismaError = (code: string, message = "") => Object.assign(new Error(message), { code, clientVersion: "7" })

  it.each([
    new Error("timeout exceeded when trying to connect"),
    new Error("Connection terminated unexpectedly"),
    new Error("Client has encountered a connection error and is not queryable"),
    prismaError("P1001"),
    prismaError("ECONNREFUSED"),
    prismaError("P2010", "Raw query failed. Code: `N/A`. Message: `Can't reach database server at 127.0.0.1:5432`"),
    prismaError("P2039", "Code: `57P03`"),
  ])("recognises a lost database: $code $message", (error) => {
    expect(isDatabaseConnectionFailure(error)).toBe(true)
  })

  it.each([
    prismaError("P2002", "Unique constraint failed"),
    prismaError("P2010", "Raw query failed. Code: `42601`. Message: `syntax error`"),
    Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:6379"), { code: "ECONNREFUSED" }),
    null,
  ])("ignores other errors", (error) => {
    expect(isDatabaseConnectionFailure(error)).toBe(false)
  })
})
