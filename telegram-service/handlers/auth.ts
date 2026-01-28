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
import type { Redis } from 'ioredis'

const ongoingAuthRequests = new Set<string>()
const AUTH_REQUEST_TIMEOUT = 120000
const authRequestTimestamps = new Map<string, number>()

setInterval(() => {
  const now = Date.now()
  for (const [key, timestamp] of authRequestTimestamps.entries()) {
    if (now - timestamp > AUTH_REQUEST_TIMEOUT) {
      ongoingAuthRequests.delete(key)
      authRequestTimestamps.delete(key)
      logger.warn(`Cleaned up stale auth request: ${key}`)
    }
  }
}, 60000)

async function publishAuthResponse(publisher: Redis | null, data: Record<string, unknown>) {
  await safeRedisPublish(publisher, telegramChannels.authResponse, JSON.stringify(data))
}

async function cleanupClient(sessionId: string) {
  const client = tempClients.get(sessionId)
  if (client) {
    try {
      await client.disconnect()
    } catch {
      logger.warn(`Failed to disconnect temp client for session ${sessionId}`)
    }
    tempClients.delete(sessionId)
    tempClientTimestamps.delete(sessionId)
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

async function handleCreateClient(publisher: Redis | null, sessionId: string) {
  const session = new StringSession('')
  const client = new TelegramClient(session, API_ID, API_HASH, {
    connectionRetries: 5,
  })

  await client.connect()
  tempClients.set(sessionId, client)
  tempClientTimestamps.set(sessionId, Date.now())

  logger.info(`Client created for session ${sessionId}`)

  await publishAuthResponse(publisher, {
    sessionId,
    success: true,
    action: 'client-created',
  })
}

async function handleSendCode(publisher: Redis | null, sessionId: string, phone: string) {
  const client = tempClients.get(sessionId)
  if (!client) {
    throw new Error(`Client not found for session: ${sessionId}`)
  }
  if (!phone) {
    throw new Error('Phone number is required')
  }

  const result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
  const phoneCodeHash = result.phoneCodeHash

  if (!phoneCodeHash) {
    throw new Error('phoneCodeHash not received from Telegram')
  }

  logger.info(`Code sent successfully for session ${sessionId}`)

  await publishAuthResponse(publisher, {
    sessionId,
    success: true,
    action: 'code-sent',
    phoneCodeHash,
  })
}

async function handleSignIn(
  publisher: Redis | null,
  sessionId: string,
  phone: string,
  code: string,
  phoneCodeHash: string
) {
  const client = tempClients.get(sessionId)

  if (!client) {
    await publishAuthResponse(publisher, {
      sessionId,
      success: false,
      action: 'signed-in',
      error: 'SESSION_EXPIRED',
    })
    return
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

    await publishAuthResponse(publisher, {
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
    })

    tempClients.delete(sessionId)
    tempClientTimestamps.delete(sessionId)
  } catch (error) {
    const telegramError = error as TelegramError

    if (telegramError?.message?.includes('SESSION_PASSWORD_NEEDED')) {
      const sessionString = (client.session as StringSession).save()
      const encryptedSession = encrypt(sessionString)
      await publishAuthResponse(publisher, {
        sessionId,
        success: true,
        action: 'signed-in',
        need2FA: true,
        sessionString: encryptedSession,
      })
      return
    }

    throw error
  }
}

async function handleSignIn2FA(
  publisher: Redis | null,
  sessionId: string,
  password: string,
  sessionString?: string
) {
  if (!password) {
    throw new Error('Password is required')
  }

  let client = tempClients.get(sessionId)

  if (!client && sessionString) {
    const decryptedSession = decrypt(sessionString)
    const session = new StringSession(decryptedSession)
    client = new TelegramClient(session, API_ID, API_HASH, {
      connectionRetries: 5,
    })
    await client.connect()
    tempClients.set(sessionId, client)
    tempClientTimestamps.set(sessionId, Date.now())
  }

  if (!client) {
    throw new Error('Client not found for session')
  }

  if (!client.connected) {
    await client.connect()
  }

  const isAuthorized = await checkAuthorization(client)
  if (isAuthorized) {
    logger.info(`Session ${sessionId} already authorized`)
    const savedSession = (client.session as StringSession).save()
    const encryptedSession = encrypt(savedSession)
    const me = await client.getMe()
    trackAuthAttempt(true)

    await publishAuthResponse(publisher, {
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
    })
    tempClients.delete(sessionId)
    tempClientTimestamps.delete(sessionId)
    return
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

    await publishAuthResponse(publisher, {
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
    })

    tempClients.delete(sessionId)
    tempClientTimestamps.delete(sessionId)
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Invalid 2FA password'

    if (errorMessage.includes('AUTH_KEY_UNREGISTERED') && sessionString) {
      logger.warn(`Auth key unregistered for ${sessionId}, attempting recovery`)
      const decryptedSession = decrypt(sessionString)
      const session = new StringSession(decryptedSession)
      const retryClient = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })
      await retryClient.connect()

      try {
          const retryAuthorized = await retryClient.isUserAuthorized().catch(() => false)
          if (retryAuthorized) {
            const savedSession = (retryClient.session as StringSession).save()
            const encryptedSession = encrypt(savedSession)
            const me = await retryClient.getMe()
            trackAuthAttempt(true)

            await publishAuthResponse(publisher, {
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
            })
            tempClients.delete(sessionId)
            tempClientTimestamps.delete(sessionId)
            return
          }

          const savedSession = await attemptSignIn(retryClient)
          const encryptedSession = encrypt(savedSession)
          const me = await retryClient.getMe()
          trackAuthAttempt(true)

          await publishAuthResponse(publisher, {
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
          })
          tempClients.delete(sessionId)
          tempClientTimestamps.delete(sessionId)
          return
        } catch (retryError) {
        logger.error(`Retry 2FA sign in failed for ${sessionId}`)
        throw retryError
      } finally {
        await retryClient.disconnect().catch(() => {})
      }
    }

    throw error
  }
}

export async function handleAuthRequest(publisher: Redis | null, data: AuthRequestData) {
  const { action, sessionId, phone, code, password } = data

  const requestKey = `${sessionId}:${action}`
  if (ongoingAuthRequests.has(requestKey)) {
    logger.warn(`Auth request already in progress: ${requestKey}`)
    return
  }
  ongoingAuthRequests.add(requestKey)
  authRequestTimestamps.set(requestKey, Date.now())

  logger.info(`Auth request: ${action} for session ${sessionId}`)

  try {
    switch (action) {
      case 'create-client':
        await handleCreateClient(publisher, sessionId)
        break

      case 'send-code':
        await handleSendCode(publisher, sessionId, phone!)
        break

      case 'sign-in':
        await handleSignIn(publisher, sessionId, phone!, code!, data.phoneCodeHash!)
        break

      case 'sign-in-2fa':
        await handleSignIn2FA(publisher, sessionId, password!, data.sessionString)
        break

      default:
        throw new Error(`Unknown action: ${action}`)
    }
  } catch (error) {
    logger.error(`Auth request error for ${sessionId} (${action}):`, error)

    await cleanupClient(sessionId)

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
