import { PrismaClient } from "@prisma/client"
import { prisma } from "./client"

export async function withTransaction<T>(
  fn: (
    tx: Omit<
      PrismaClient,
      "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
    >
  ) => Promise<T>,
  options?: {
    maxWait?: number
    timeout?: number
    isolationLevel?: "ReadCommitted" | "RepeatableRead" | "Serializable"
  }
): Promise<T> {
  return prisma.$transaction(fn as Parameters<typeof prisma.$transaction>[0], {
    maxWait: options?.maxWait ?? 10000,
    timeout: options?.timeout ?? 30000,
    isolationLevel: options?.isolationLevel,
  }) as Promise<T>
}

export async function withLongTransaction<T>(
  fn: (
    tx: Omit<
      PrismaClient,
      "$connect" | "$disconnect" | "$on" | "$transaction" | "$use" | "$extends"
    >
  ) => Promise<T>,
  timeoutSeconds: number = 60
): Promise<T> {
  return prisma.$transaction(fn as Parameters<typeof prisma.$transaction>[0], {
    maxWait: 30000,
    timeout: timeoutSeconds * 1000,
    isolationLevel: "ReadCommitted",
  }) as Promise<T>
}

export async function batchQueries<T extends unknown[]>(...queries: Promise<T[number]>[]): Promise<T> {
  return Promise.all(queries) as Promise<T>
}
