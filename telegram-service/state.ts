import { TelegramClient } from 'telegram'

export const activeClients = new Map<string, TelegramClient>()
export const tempClients = new Map<string, TelegramClient>()
export const healthCheckIntervals = new Map<string, NodeJS.Timeout>()
export const tempClientTimestamps = new Map<string, number>()
export const TEMP_CLIENT_TTL = 10 * 60 * 1000
