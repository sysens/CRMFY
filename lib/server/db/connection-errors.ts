const CONNECTION_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "ECONNREFUSED",
  "ECONNRESET",
  "ETIMEDOUT",
  "EPIPE",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
])

/**
 * With the pg driver a lost database is not always P1001: raw queries wrap it in P2010, a stopping or starting
 * server is P2039, some network errors keep their Node code, and pool or connect timeouts have no code at all.
 */
export function isDatabaseConnectionFailure(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false

  const { code, message, clientVersion } = error as { code?: unknown; message?: unknown; clientVersion?: unknown }
  const text = typeof message === "string" ? message : ""
  if (/Connection terminated|timeout exceeded when trying to connect|is not queryable/.test(text)) return true

  // Redis and SMTP errors carry the same Node codes, so everything else must come from Prisma.
  if (clientVersion === undefined || typeof code !== "string") return false
  return (
    CONNECTION_CODES.has(code) ||
    ((code === "P2010" || code === "P2039") &&
      /Can't reach database server|Server has closed the connection|Operation has timed out|Code: `57P0[123]`/.test(text))
  )
}
