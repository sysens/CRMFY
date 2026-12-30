import { PrismaPg } from "@prisma/adapter-pg"

interface PgPoolOptions {
  max?: number
  connectionTimeoutMillis?: number
}

export function toPgConnectionString(databaseUrl: string): string {
  const url = new URL(databaseUrl)

  if (!url.searchParams.has("sslmode")) {
    const explicitSslMode = process.env.DATABASE_SSLMODE?.trim()
    const hostname = url.hostname.toLowerCase()
    const isLoopbackHost =
      hostname === "localhost" ||
      hostname === "127.0.0.1" ||
      hostname === "::1"
    const isLocalServiceHost =
      !hostname.includes(".") || hostname.endsWith(".local") || hostname.endsWith(".internal")

    if (explicitSslMode) {
      url.searchParams.set("sslmode", explicitSslMode)
    } else if (!isLoopbackHost && !isLocalServiceHost) {
      url.searchParams.set("sslmode", "require")
    }
  }

  // pg reads require/prefer as verify-full. In Prisma they mean "encrypt, accept any certificate" unless
  // sslaccept=strict, and managed databases with a private CA depend on that.
  const sslMode = url.searchParams.get("sslmode")
  if ((sslMode === "require" || sslMode === "prefer") && url.searchParams.get("sslaccept") !== "strict") {
    url.searchParams.set("uselibpqcompat", "true")
  }

  return url.toString()
}

export function createPgAdapter(databaseUrl: string | undefined, pool: PgPoolOptions = {}): PrismaPg {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL environment variable is required")
  }

  return new PrismaPg({
    connectionString: toPgConnectionString(databaseUrl),
    // pg waits forever and drops idle connections after 10 s by default; these are the old Prisma engine values.
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 300_000,
    // The old engine never kept a finished script alive.
    allowExitOnIdle: true,
    ...pool,
  })
}
