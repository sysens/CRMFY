import { Api, TelegramClient } from 'telegram'
import { StringSession } from 'telegram/sessions'
import { NewMessage, NewMessageEvent } from 'telegram/events'
import { API_HASH, API_ID, prisma } from '../config'
import { logger } from '../utils/logger'
import { safeRedisPublish, telegramChannels } from '../utils/redis'
import { activeClients, healthCheckIntervals, tempClients, tempClientTimestamps } from '../state'
import { AuthRequestData, TelegramError } from '../utils/types'
import { extractMediaInfo, extractSenderId } from '../utils/utils'
import type { Redis } from 'ioredis'

const ongoingAuthRequests = new Set<string>()

export async function handleAuthRequest(publisher: Redis | null, data: AuthRequestData) {
  const { action, sessionId, phone, code, password } = data

  const requestKey = `${sessionId}:${action}`
  if (ongoingAuthRequests.has(requestKey)) {
    logger.warn(`Auth request already in progress: ${requestKey}, skipping`)
    return
  }
  ongoingAuthRequests.add(requestKey)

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
        `Looking for client with sessionId: ${sessionId}, available sessions: ${Array.from(tempClients.keys()).join(', ')}`
      )

      const client = tempClients.get(sessionId)
      if (!client) {
        throw new Error(`Client not found for session: ${sessionId}`)
      }
      if (!phone) {
        throw new Error('Phone number is required')
      }

      try {
        logger.info(`Sending code to phone: ${phone}`)
        const result = await client.sendCode({ apiId: API_ID, apiHash: API_HASH }, phone)
        const phoneCodeHash = result.phoneCodeHash

        if (!phoneCodeHash) {
          throw new Error('phoneCodeHash not received from Telegram')
        }

        logger.info(`Code sent successfully, phoneCodeHash received`)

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
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Failed to send code'
        logger.error(`Send code error for ${sessionId}:`, errorMessage)
        throw error
      }
    } else if (action === 'sign-in') {
      const client = tempClients.get(sessionId)
      if (!client) {
        throw new Error('Client not found for session')
      }
      if (!phone || !code || !data.phoneCodeHash) {
        throw new Error('Phone, code, and phoneCodeHash are required')
      }

      try {
        await client.invoke(
          new Api.auth.SignIn({
            phoneNumber: phone,
            phoneCodeHash: data.phoneCodeHash,
            phoneCode: code,
          })
        )

        const sessionString = (client.session as StringSession).save()

        if (!sessionString) {
          throw new Error('Failed to save session string')
        }

        await safeRedisPublish(
          publisher,
          telegramChannels.authResponse,
          JSON.stringify({
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString,
          })
        )

        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const telegramError = error as TelegramError
        const errorMessage = error instanceof Error ? error.message : 'Failed to sign in'

        if (telegramError?.message?.includes('SESSION_PASSWORD_NEEDED')) {
          const sessionString = (client.session as StringSession).save()
          await safeRedisPublish(
            publisher,
            telegramChannels.authResponse,
            JSON.stringify({
              sessionId,
              success: false,
              action: 'sign-in',
              error: 'SESSION_PASSWORD_NEEDED',
              sessionString,
            })
          )
          return
        }

        logger.error(`Sign in error for ${sessionId}:`, errorMessage)
        throw error
      }
    } else if (action === 'sign-in-2fa') {
      let client = tempClients.get(sessionId)
      if (!password) {
        throw new Error('Password is required')
      }

      if (!client && data.sessionString) {
        const session = new StringSession(data.sessionString)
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

      const checkAuthorization = async (c: TelegramClient) => {
        try {
          const isAuthorized = await c.isUserAuthorized()
          if (isAuthorized) return true

          const me = await c.getMe().catch(() => null)
          return !!me
        } catch {
          return false
        }
      }

      const isAuthorized = await checkAuthorization(client)
      if (isAuthorized) {
        logger.info(`Session ${sessionId} already authorized, skipping sign in`)
        const sessionString = (client.session as StringSession).save()
        await safeRedisPublish(
          publisher,
          telegramChannels.authResponse,
          JSON.stringify({
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString,
          })
        )
        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
        return
      }

      const attemptSignIn = async (clientToUse: TelegramClient) => {
        await clientToUse.signInWithPassword(
          { apiId: API_ID, apiHash: API_HASH },
          {
            password: async () => password,
            onError: (err: Error) => {
              throw err
            },
          }
        )

        const sessionString = (clientToUse.session as StringSession).save()
        if (!sessionString) {
          throw new Error('Failed to save session string')
        }

        return sessionString
      }

      try {
        const sessionString = await attemptSignIn(client)

        await safeRedisPublish(
          publisher,
          telegramChannels.authResponse,
          JSON.stringify({
            sessionId,
            success: true,
            action: 'signed-in',
            sessionString,
          })
        )

        tempClients.delete(sessionId)
        tempClientTimestamps.delete(sessionId)
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Invalid 2FA password'

          if (errorMessage.includes('AUTH_KEY_UNREGISTERED') && data.sessionString) {
            logger.warn(`Auth key unregistered for ${sessionId}, attempting recovery with fresh connection`)
            const session = new StringSession(data.sessionString)
            const retryClient = new TelegramClient(session, API_ID, API_HASH, {
              connectionRetries: 5,
            })
            await retryClient.connect()

            try {
              const retryAuthorized = await retryClient.isUserAuthorized().catch(() => false)
              if (retryAuthorized) {
                const sessionString = (retryClient.session as StringSession).save()
                await safeRedisPublish(
                  publisher,
                  telegramChannels.authResponse,
                  JSON.stringify({
                    sessionId,
                    success: true,
                    action: 'signed-in',
                    sessionString,
                  })
                )
                tempClients.delete(sessionId)
                tempClientTimestamps.delete(sessionId)
                return
              }

              const sessionString = await attemptSignIn(retryClient)
              await safeRedisPublish(
                publisher,
                telegramChannels.authResponse,
                JSON.stringify({
                  sessionId,
                  success: true,
                  action: 'signed-in',
                  sessionString,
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
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    logger.error(`Auth request error for ${sessionId} (${action}):`, errorMessage)

    await safeRedisPublish(
      publisher,
      telegramChannels.authResponse,
      JSON.stringify({
        sessionId,
        success: false,
        action,
        error: errorMessage,
      })
    )
  } finally {
    ongoingAuthRequests.delete(requestKey)
  }
}
