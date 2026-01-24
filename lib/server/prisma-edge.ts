import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"
import { logger } from "./logger"

let edgePrisma: PrismaClient | null = null

export function getEdgePrisma(): PrismaClient {
  if (edgePrisma) return edgePrisma

  const connectionString = process.env.DATABASE_URL
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for edge runtime")
  }

  try {
    const adapter = new PrismaNeon({ connectionString })
    edgePrisma = new PrismaClient({ adapter })
    return edgePrisma
  } catch (error) {
    logger.error({ err: error }, "Failed to create edge Prisma client")
    throw error
  }
}

type TransactionClient = Omit<PrismaClient, "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends">

export async function withEdgeTransaction<T>(
  fn: (tx: TransactionClient) => Promise<T>
): Promise<T> {
  const prisma = getEdgePrisma()
  return prisma.$transaction(fn, {
    maxWait: 5000,
    timeout: 10000,
  }) as Promise<T>
}
