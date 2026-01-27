/**
 * Telegram User Types
 */

import { z } from 'zod'

/**
 * Telegram User Info
 */
export interface TelegramUserInfo {
  id: string
  username: string
  firstName: string
  lastName: string
  phone?: string
}

/**
 * Telegram Client Stub
 * 
 * Auth jarayonida ishlatiladigan client stub
 */
export interface TelegramClientStub {
  sessionId: string
  phone: string
  sessionString?: string
}

/**
 * Telegram Credentials Schema
 */
export const TelegramCredentialsSchema = z.object({
  id: z.string().optional(),
  phone: z.string().optional(),
  username: z.string().optional(),
  firstName: z.string().optional(),
  lastName: z.string().optional(),
})

/**
 * Telegram Credentials Type
 */
export type TelegramCredentials = z.infer<typeof TelegramCredentialsSchema>

/**
 * Safely parse Telegram credentials
 * 
 * @param data - Unknown data to parse
 * @returns Parsed credentials or null
 */
export function parseTelegramCredentials(
  data: unknown
): TelegramCredentials | null {
  const result = TelegramCredentialsSchema.safeParse(data)
  return result.success ? result.data : null
}
