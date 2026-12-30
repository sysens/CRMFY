import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { API_HASH, API_ID } from '../config'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { tempClients, tempClientTimestamps } from '../state'
import { AuthRequestData, TelegramError } from '../utils/types'
import { toSafeError } from '../utils/error-handler'
import { encrypt, decrypt } from '../utils/crypto'
import { trackAuthAttempt } from '../utils/metrics'
import { getTelegramClientOptions } from '../utils/client-options'
import { connectClient } from '../utils/client-connection'
import type { Redis } from 'ioredis'

const ongoingAuthRequests = new Set<string>()
const AUTH_REQUEST_TIMEOUT = 120000
const authRequestTimestamps = new Map<string, number>()
const phoneSendCodeTimestamps = new Map<string, number[]>()
const PHONE_CODE_WINDOW_MS = 10 * 60 * 1000
const MAX_CODES_PER_WINDOW = 3
const MIN_CODE_INTERVAL_MS = 30 * 1000

setInterval(() => {
  const now = Date.now()
  for (const [key, timestamp] of authRequestTimestamps.entries()) {
    if (now - timestamp > AUTH_REQUEST_TIMEOUT) {
      ongoingAuthRequests.delete(key)
      authRequestTimestamps.delete(key)
      logger.warn(`Cleaned up stale auth request: ${key}`)
    }
  }

  for (const [phone, timestamps] of phoneSendCodeTimestamps.entries()) {
    const filtered = timestamps.filter((ts) => now - ts <= PHONE_CODE_WINDOW_MS)
    if (filtered.length === 0) {
      phoneSendCodeTimestamps.delete(phone)
    } else {
      phoneSendCodeTimestamps.set(phone, filtered)
    }
  }
}, 60000)

export interface AuthResponse {
  sessionId: string
  success: boolean
  action: string
  phoneCodeHash?: string
  isCodeViaApp?: boolean
  sessionString?: string
  need2FA?: boolean
  user?: {
    id?: string
    username?: string
    firstName?: string
    lastName?: string
  }
  error?: string
  code?: string
  retryable?: boolean
}

async function publishAuthResponse(publisher: Redis | null, data: AuthResponse) {
  await safeRedisPublish(publisher, telegramChannels.authResponse, JSON.stringify(data))
}

/** Also ends a successful login: the account's real client uses the same key and must be the only one online. */
async function cleanupClient(sessionId: string) {
  const client = tempClients.get(sessionId)
  if (client) {
    tempClients.delete(sessionId)
    tempClientTimestamps.delete(sessionId)
    try {
      await client.destroy()
    } catch {
      logger.warn(`Failed to close temp client for session ${sessionId}`)
    }
  }
}

/** For clients nobody else holds yet: a failed one would otherwise keep running unreferenced. */
async function connectOrDiscard(client: TelegramClient): Promise<void> {
  try {
    await connectClient(client)
  } catch (error) {
    await client.destroy().catch(() => {})
    throw error
  }
}

async function checkAuthorization(client: TelegramClient): Promise<boolean> {
  try {
    const isAuthorized = await client.isUserAuthorized()
    if (isAuthorized) return true
    const me = await client.getMe().catch(() => null)
    return !!me
  } catch {
    return false
  }
}

async function handleCreateClient(sessionId: string): Promise<AuthResponse> {
  const session = new StringSession('')
  const client = new TelegramClient(session, API_ID, API_HASH, getTelegramClientOptions())

  await connectOrDiscard(client)
  tempClients.set(sessionId, client)
  tempClientTimestamps.set(sessionId, Date.now())

  logger.info(`Client created for session ${sessionId}`)

  return {
    sessionId,
    success: true,
    action: 'client-created',
  }
}

async function handleSendCode(sessionId: string, phone: string): Promise<AuthResponse> {
  const client = tempClients.get(sessionId)
  if (!client) {
    throw new Error(`Client not found for session: ${sessionId}`)
  }
  if (!phone) {
    throw new Error('Phone number is required')
  }

  const now = Date.now()
  const timestamps = phoneSendCodeTimestamps.get(phone) || []
  const recent = timestamps.filter((ts) => now - ts <= PHONE_CODE_WINDOW_MS)

  // The CRM counts `seconds` down on the button, as it does for Telegram's own flood waits.
  const nextCodeAt = Math.max(
    recent.length > 0 ? recent[recent.length - 1] + MIN_CODE_INTERVAL_MS : 0,
    recent.length >= MAX_CODES_PER_WINDOW ? recent[0] + PHONE_CODE_WINDOW_MS : 0
  )
  if (nextCodeAt > now) {
    throw Object.assign(new Error('TOO_MANY_REQUESTS'), { seconds: Math.ceil((nextCodeAt - now) / 1000) })
  }

  recent.push(now)
  phoneSendCodeTimestamps.set(phone, recent)

  const result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
  const phoneCodeHash = result.phoneCodeHash
  const isCodeViaApp = result.isCodeViaApp

  if (!phoneCodeHash) {
    throw new Error('phoneCodeHash not received from Telegram')
  }

  logger.info(`Code sent successfully for session ${sessionId} via ${isCodeViaApp ? 'telegram_app' : 'sms_or_other'}`)

  return {
    sessionId,
    success: true,
    action: 'code-sent',
    phoneCodeHash,
    isCodeViaApp,
  }
}

async function handleSignIn(
  sessionId: string,
  phone: string,
  code: string,
  phoneCodeHash: string
): Promise<AuthResponse> {
  const client = tempClients.get(sessionId)

  if (!client) {
    return {
      sessionId,
      success: false,
      action: 'signed-in',
      error: 'SESSION_EXPIRED',
    }
  }

  if (!phone || !code || !phoneCodeHash) {
    throw new Error('Phone, code, and phoneCodeHash are required')
  }

  try {
    await client.invoke(
      new Api.auth.SignIn({
        phoneNumber: phone,
        phoneCodeHash,
        phoneCode: code,
      })
    )

    const me = await client.getMe()
    const sessionString = (client.session as StringSession).save()

    if (!sessionString) {
      throw new Error('Failed to save session string')
    }

    const encryptedSession = encrypt(sessionString)
    trackAuthAttempt(true)

    await cleanupClient(sessionId)

    return {
      sessionId,
      success: true,
      action: 'signed-in',
      sessionString: encryptedSession,
      user: {
        id: me.id?.toString(),
        username: me.username,
        firstName: me.firstName,
        lastName: me.lastName,
      },
    }
  } catch (error) {
    const telegramError = error as TelegramError

    if (telegramError?.message?.includes('SESSION_PASSWORD_NEEDED')) {
      const sessionString = (client.session as StringSession).save()
      const encryptedSession = encrypt(sessionString)
      return {
        sessionId,
        success: true,
        action: 'signed-in',
        need2FA: true,
        sessionString: encryptedSession,
      }
    }

    throw error
  }
}

async function handleSignIn2FA(
  sessionId: string,
  password: string,
  sessionString?: string
): Promise<AuthResponse> {
  if (!password) {
    throw new Error('Password is required')
  }

  let client = tempClients.get(sessionId)

  if (!client && sessionString) {
    const decryptedSession = decrypt(sessionString)
    const session = new StringSession(decryptedSession)
    client = new TelegramClient(session, API_ID, API_HASH, getTelegramClientOptions())
    await connectOrDiscard(client)
    tempClients.set(sessionId, client)
    tempClientTimestamps.set(sessionId, Date.now())
  }

  if (!client) {
    throw new Error('Client not found for session')
  }

  if (!client.connected) {
    await connectClient(client)
  }

  const isAuthorized = await checkAuthorization(client)
  if (isAuthorized) {
    logger.info(`Session ${sessionId} already authorized`)
    const savedSession = (client.session as StringSession).save()
    const encryptedSession = encrypt(savedSession)
    const me = await client.getMe()
    trackAuthAttempt(true)

    await cleanupClient(sessionId)

    return {
      sessionId,
      success: true,
      action: 'signed-in',
      sessionString: encryptedSession,
      user: {
        id: me.id?.toString(),
        username: me.username,
        firstName: me.firstName,
        lastName: me.lastName,
      },
    }
  }

  const attemptSignIn = async (clientToUse: TelegramClient): Promise<string> => {
    await clientToUse.signInWithPassword(
      { apiId: API_ID, apiHash: API_HASH },
      {
        password: async () => password,
        onError: (err: Error) => {
          throw err
        },
      }
    )

    const savedSession = (clientToUse.session as StringSession).save()
    if (!savedSession) {
      throw new Error('Failed to save session string')
    }
    return savedSession
  }

  try {
    const savedSession = await attemptSignIn(client)
    const encryptedSession = encrypt(savedSession)
    const me = await client.getMe()
    trackAuthAttempt(true)

    await cleanupClient(sessionId)

    return {
      sessionId,
      success: true,
      action: 'signed-in',
      sessionString: encryptedSession,
      user: {
        id: me.id?.toString(),
        username: me.username,
        firstName: me.firstName,
        lastName: me.lastName,
      },
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Invalid 2FA password'

    if (errorMessage.includes('AUTH_KEY_UNREGISTERED') && sessionString) {
      logger.warn(`Auth key unregistered for ${sessionId}, attempting recovery`)
      const decryptedSession = decrypt(sessionString)
      const session = new StringSession(decryptedSession)
      const retryClient = new TelegramClient(session, API_ID, API_HASH, getTelegramClientOptions())
      await connectOrDiscard(retryClient)

      try {
        const retryAuthorized = await retryClient.isUserAuthorized().catch(() => false)
        if (retryAuthorized) {
          const savedSession = (retryClient.session as StringSession).save()
          const encryptedSession = encrypt(savedSession)
          const me = await retryClient.getMe()
          trackAuthAttempt(true)

          await cleanupClient(sessionId)

          return {
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString: encryptedSession,
            user: {
              id: me.id?.toString(),
              username: me.username,
              firstName: me.firstName,
              lastName: me.lastName,
            },
          }
        }

        const savedSession = await attemptSignIn(retryClient)
        const encryptedSession = encrypt(savedSession)
        const me = await retryClient.getMe()
        trackAuthAttempt(true)

        await cleanupClient(sessionId)

        return {
          sessionId,
          success: true,
          action: 'signed-in',
          sessionString: encryptedSession,
          user: {
            id: me.id?.toString(),
            username: me.username,
            firstName: me.firstName,
            lastName: me.lastName,
          },
        }
      } catch (retryError) {
        logger.error(`Retry 2FA sign in failed for ${sessionId}`)
        throw retryError
      } finally {
        await retryClient.destroy().catch(() => {})
      }
    }

    throw error
  }
}

export async function performAuthAction(data: AuthRequestData): Promise<AuthResponse> {
  const { action, sessionId, phone, code, password } = data

  switch (action) {
    case 'create-client':
      return handleCreateClient(sessionId)

    case 'send-code':
      // The CRM starts every code request with a new client. After a wrong code or password the
      // client stays: the next try needs it.
      return handleSendCode(sessionId, phone!).catch(async (error: unknown) => {
        await cleanupClient(sessionId)
        throw error
      })

    case 'sign-in':
      return handleSignIn(sessionId, phone!, code!, data.phoneCodeHash!)

    case 'sign-in-2fa':
      return handleSignIn2FA(sessionId, password!, data.sessionString)

    case 'cancel':
      await cleanupClient(sessionId)
      return { sessionId, success: true, action: 'cancelled' }

    default:
      throw new Error(`Unknown action: ${action}`)
  }
}

export async function handleAuthRequest(publisher: Redis | null, data: AuthRequestData) {
  const { action, sessionId } = data

  const requestKey = `${sessionId}:${action}`
  if (ongoingAuthRequests.has(requestKey)) {
    logger.warn(`Auth request already in progress: ${requestKey}`)
    return
  }
  ongoingAuthRequests.add(requestKey)
  authRequestTimestamps.set(requestKey, Date.now())

  logger.info(`Auth request: ${action} for session ${sessionId}`)

  try {
    const response = await performAuthAction(data)
    await publishAuthResponse(publisher, response)
  } catch (error) {
    logger.error(`Auth request error for ${sessionId} (${action}):`, error)

    const safeError = toSafeError(error)

    await publishAuthResponse(publisher, {
      sessionId,
      success: false,
      action,
      error: safeError.message,
      code: safeError.code,
      retryable: safeError.retryable,
    })
  } finally {
    ongoingAuthRequests.delete(requestKey)
    authRequestTimestamps.delete(requestKey)
  }
}
