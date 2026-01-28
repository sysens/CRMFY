import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { API_HASH, API_ID } from '../config'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { tempClients, tempClientTimestamps } from '../state'
import { AuthRequestData, TelegramError } from '../utils/types'
import { toSafeError } from '../utils/error-handler'
import { encrypt } from '../utils/crypto'
import { trackAuthAttempt } from '../utils/metrics'
import type { Redis } from 'ioredis'

const ongoingAuthRequests = new Set<string>()
const AUTH_REQUEST_TIMEOUT = 120000 // 2 minutes
const authRequestTimestamps = new Map<string, number>()

// ✅ Cleanup stale auth requests periodically
setInterval(() => {
  const now = Date.now()
  for (const [key, timestamp] of authRequestTimestamps.entries()) {
    if (now - timestamp > AUTH_REQUEST_TIMEOUT) {
      ongoingAuthRequests.delete(key)
      authRequestTimestamps.delete(key)
      logger.warn(`Cleaned up stale auth request: ${key}`)
    }
  }
}, 60000) // Cleanup every minute

export async function handleAuthRequest(publisher: Redis | null, data: AuthRequestData) {
  const { action, sessionId, phone, code, password } = data

  const requestKey = `${sessionId}:${action}`
  if (ongoingAuthRequests.has(requestKey)) {
    logger.warn(`Auth request already in progress: ${requestKey}, skipping`)
    return
  }
  ongoingAuthRequests.add(requestKey)
  authRequestTimestamps.set(requestKey, Date.now())

  logger.info(`Auth request: ${action} for session ${sessionId}`)

  try {
    if (action === 'create-client') {
      const session = new StringSession('')
      const client = new TelegramClient(session, API_ID, API_HASH, {
        connectionRetries: 5,
      })

      await client.connect()
      tempClients.set(sessionId, client)
      tempClientTimestamps.set(sessionId, Date.now())

      logger.info(`Client created and stored for session ${sessionId}, tempClients size: ${tempClients.size}`)

      await safeRedisPublish(
        publisher,
        telegramChannels.authResponse,
        JSON.stringify({
          sessionId,
          success: true,
          action: 'client-created',
        })
      )
      } else if (action === 'send-code') {
        logger.info(
          `[DEBUG] send-code action received. sessionId: ${sessionId}, available sessions: ${Array.from(tempClients.keys()).join(', ')}`
        )

        const client = tempClients.get(sessionId)
        if (!client) {
          logger.error(`[DEBUG] Client NOT found for session: ${sessionId}`)
          throw new Error(`Client not found for session: ${sessionId}`)
        }
        if (!phone) {
          throw new Error('Phone number is required')
        }

        try {
          logger.info(`[DEBUG] Sending code to phone: ${phone}`)
          const result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
          const phoneCodeHash = result.phoneCodeHash

          if (!phoneCodeHash) {
            throw new Error('phoneCodeHash not received from Telegram')
          }

          logger.info(`[DEBUG] Code sent successfully, publishing response to ${telegramChannels.authResponse}`)

          await safeRedisPublish(
            publisher,
            telegramChannels.authResponse,
            JSON.stringify({
              sessionId,
              success: true,
              action: 'code-sent',
              phoneCodeHash,
            })
          )
          
          logger.info(`[DEBUG] Response published for send-code`)
          } catch (error) {
            const errorMessage = error instanceof Error ? error.message : 'Failed to send code'
            logger.error(`[DEBUG] Send code error for ${sessionId}:`, errorMessage)
            throw error
          }
      } else if (action === 'sign-in') {
        logger.info(`[DEBUG] sign-in action received. sessionId: ${sessionId}, available sessions: ${Array.from(tempClients.keys()).join(', ')}`)
        
        const client = tempClients.get(sessionId)
        
        if (!client) {
          logger.error(`[DEBUG] Client NOT found for sign-in, session expired`)
          await safeRedisPublish(
            publisher,
            telegramChannels.authResponse,
            JSON.stringify({
              sessionId,
              success: false,
              action: 'signed-in',
              error: 'SESSION_EXPIRED',
            })
          )
          return
        }
        
        if (!phone || !code || !data.phoneCodeHash) {
          logger.error(`[DEBUG] Missing required fields: phone=${!!phone}, code=${!!code}, phoneCodeHash=${!!data.phoneCodeHash}`)
          throw new Error('Phone, code, and phoneCodeHash are required')
        }

        logger.info(`[DEBUG] Attempting sign-in with code: ${code?.slice(0, 2)}***`)
        try {
          await client.invoke(
            new Api.auth.SignIn({
              phoneNumber: phone,
              phoneCodeHash: data.phoneCodeHash,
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

          await safeRedisPublish(
            publisher,
            telegramChannels.authResponse,
            JSON.stringify({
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
          )

          tempClients.delete(sessionId)
          tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const telegramError = error as TelegramError
        const errorMessage = error instanceof Error ? error.message : 'Failed to sign in'

          if (telegramError?.message?.includes('SESSION_PASSWORD_NEEDED')) {
            const sessionString = (client.session as StringSession).save()
            const encryptedSession = encrypt(sessionString)
            await safeRedisPublish(
              publisher,
              telegramChannels.authResponse,
              JSON.stringify({
                sessionId,
                success: true,
                action: 'signed-in',
                need2FA: true,
                sessionString: encryptedSession,
              })
            )
            return
          }

        logger.error(`Sign in error for ${sessionId}:`, errorMessage)
        throw error
      }
    } else if (action === 'sign-in-2fa') {
      logger.info(`[DEBUG] sign-in-2fa action received. sessionId: ${sessionId}, available sessions: ${Array.from(tempClients.keys()).join(', ')}`)
      let client = tempClients.get(sessionId)
      logger.info(`[DEBUG] Client found: ${!!client}, has sessionString: ${!!data.sessionString}, has password: ${!!password}`)
      
      if (!password) {
        throw new Error('Password is required')
      }

      if (!client && data.sessionString) {
        logger.info(`[DEBUG] Creating new client from sessionString for 2FA`)
        // ✅ Decrypt session string before use
        const { decrypt } = await import('../utils/crypto')
        const decryptedSession = decrypt(data.sessionString)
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
        logger.info(`[DEBUG] Connecting client for 2FA...`)
        await client.connect()
        logger.info(`[DEBUG] Client connected for 2FA`)
      }

      logger.info(`[DEBUG] Checking authorization status...`)
      const checkAuthorization = async (c: TelegramClient) => {
        try {
          logger.info(`[DEBUG] Checking isUserAuthorized...`)
          const isAuthorized = await c.isUserAuthorized()
          logger.info(`[DEBUG] isUserAuthorized result: ${isAuthorized}`)
          if (isAuthorized) return true

          logger.info(`[DEBUG] Getting me...`)
          const me = await c.getMe().catch(() => null)
          logger.info(`[DEBUG] getMe result: ${!!me}`)
          return !!me
        } catch (err) {
          logger.error(`[DEBUG] checkAuthorization error: ${err}`)
          return false
        }
      }

      const isAuthorized = await checkAuthorization(client)
      logger.info(`[DEBUG] Authorization check result: ${isAuthorized}`)
      if (isAuthorized) {
        logger.info(`Session ${sessionId} already authorized, skipping sign in`)
        const sessionString = (client.session as StringSession).save()
        // ✅ Encrypt session string
        const encryptedSession = encrypt(sessionString)
        
        // ✅ Track success metrics
        trackAuthAttempt(true)
        
        await safeRedisPublish(
          publisher,
          telegramChannels.authResponse,
          JSON.stringify({
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString: encryptedSession,
          })
        )
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
        return
      }

      const attemptSignIn = async (clientToUse: TelegramClient) => {
        logger.info(`[DEBUG] attemptSignIn called, calling signInWithPassword...`)
        await clientToUse.signInWithPassword(
          { apiId: API_ID, apiHash: API_HASH },
          {
            password: async () => password,
            onError: (err: Error) => {
              logger.error(`[DEBUG] signInWithPassword onError: ${err.message}`)
              throw err
            },
          }
        )
        logger.info(`[DEBUG] signInWithPassword completed`)

        const sessionString = (clientToUse.session as StringSession).save()
        if (!sessionString) {
          throw new Error('Failed to save session string')
        }

        return sessionString
      }

      try {
        logger.info(`[DEBUG] Calling attemptSignIn...`)
        const sessionString = await attemptSignIn(client)
        // ✅ Encrypt session string
        const encryptedSession = encrypt(sessionString)

        // ✅ Track success metrics
        trackAuthAttempt(true)

        await safeRedisPublish(
          publisher,
          telegramChannels.authResponse,
          JSON.stringify({
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString: encryptedSession,
          })
        )

        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Invalid 2FA password'

          if (errorMessage.includes('AUTH_KEY_UNREGISTERED') && data.sessionString) {
            logger.warn(`Auth key unregistered for ${sessionId}, attempting recovery with fresh connection`)
            // ✅ Decrypt session string before use
            const { decrypt } = await import('../utils/crypto')
            const decryptedSession = decrypt(data.sessionString)
            const session = new StringSession(decryptedSession)
            const retryClient = new TelegramClient(session, API_ID, API_HASH, {
              connectionRetries: 5,
            })
            await retryClient.connect()

            try {
              const retryAuthorized = await retryClient.isUserAuthorized().catch(() => false)
              if (retryAuthorized) {
                const sessionString = (retryClient.session as StringSession).save()
                // ✅ Encrypt session string
                const encryptedSession = encrypt(sessionString)
                
                // ✅ Track success metrics
                trackAuthAttempt(true)
                
                await safeRedisPublish(
                  publisher,
                  telegramChannels.authResponse,
                  JSON.stringify({
                    sessionId,
                    success: true,
                    action: 'signed-in',
                    sessionString: encryptedSession,
                  })
                )
                tempClients.delete(sessionId)
                tempClientTimestamps.delete(sessionId)
                return
              }

              const sessionString = await attemptSignIn(retryClient)
              // ✅ Encrypt session string
              const encryptedSession = encrypt(sessionString)
              
              // ✅ Track success metrics
              trackAuthAttempt(true)
              
              await safeRedisPublish(
                publisher,
                telegramChannels.authResponse,
                JSON.stringify({
                  sessionId,
                  success: true,
                  action: 'signed-in',
                  sessionString: encryptedSession,
                })
              )
              tempClients.delete(sessionId)
              tempClientTimestamps.delete(sessionId)
              return
            } catch (retryError) {
              const retryErrorMessage = retryError instanceof Error ? retryError.message : 'Retry failed'
              logger.error(`Retry 2FA sign in failed for ${sessionId}:`, retryErrorMessage)
              throw retryError
            } finally {
              await retryClient.disconnect().catch(() => {})
            }
          }

        logger.error(`2FA sign in error for ${sessionId}:`, errorMessage)
        throw error
      }
    } else {
      throw new Error(`Unknown action: ${action}`)
    }
  } catch (error) {
    logger.error(`Auth request error for ${sessionId} (${action}):`, error)
    
    // ✅ Cleanup temp client on error
    const client = tempClients.get(sessionId)
    if (client) {
      try {
        await client.disconnect()
      } catch (disconnectError) {
        const errorMsg = disconnectError instanceof Error ? disconnectError.message : 'Unknown error'
        logger.warn(`Failed to disconnect temp client on error for session ${sessionId}: ${errorMsg}`)
      }
      tempClients.delete(sessionId)
      tempClientTimestamps.delete(sessionId)
    }
    
    // ✅ Convert to safe error message
    const safeError = toSafeError(error)

    await safeRedisPublish(
      publisher,
      telegramChannels.authResponse,
      JSON.stringify({
        sessionId,
        success: false,
        action,
        error: safeError.message,
        code: safeError.code,
        retryable: safeError.retryable,
      })
    )
  } finally {
    ongoingAuthRequests.delete(requestKey)
    authRequestTimestamps.delete(requestKey)
  }
}
