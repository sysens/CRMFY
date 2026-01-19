import { prisma, readReplica, getPoolConfig } from "./client"
import { logger } from "../logger"

interface ConnectionStats {
  primary: boolean
  replica: boolean
  poolUtilization?: number
  activeConnections?: number
  idleConnections?: number
}

export async function healthCheck(): Promise<ConnectionStats> {
  const [primary, replica] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    readReplica === prisma
      ? Promise.resolve(true)
      : readReplica.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
  ])

  return { primary, replica }
}

export async function getConnectionMetrics(): Promise<ConnectionStats & { 
  maxConnections: number
  warningThreshold: number
  isNearLimit: boolean 
}> {
  const health = await healthCheck()
  const poolConfig = getPoolConfig()
  
  let activeConnections = 0
  let idleConnections = 0
  
  try {
    const result = await prisma.$queryRaw<{ state: string; count: bigint }[]>`
      SELECT state, count(*) as count 
      FROM pg_stat_activity 
      WHERE datname = current_database() 
      GROUP BY state
    `
    
    for (const row of result) {
      if (row.state === 'active') {
        activeConnections = Number(row.count)
      } else if (row.state === 'idle') {
        idleConnections = Number(row.count)
      }
    }
  } catch (error) {
    logger.warn({ err: error }, "Failed to get connection metrics")
  }
  
  const totalActive = activeConnections + idleConnections
  const maxConnections = poolConfig.connectionLimit
  const warningThreshold = Math.floor(maxConnections * 0.8)
  const isNearLimit = totalActive >= warningThreshold
  
  if (isNearLimit) {
    logger.warn({
      activeConnections,
      idleConnections,
      maxConnections,
      utilization: `${Math.round((totalActive / maxConnections) * 100)}%`
    }, "Database connection pool nearing limit")
  }
  
  return {
    ...health,
    activeConnections,
    idleConnections,
    poolUtilization: Math.round((totalActive / maxConnections) * 100),
    maxConnections,
    warningThreshold,
    isNearLimit
  }
}
