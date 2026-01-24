import {
  AuthenticationCreds,
  AuthenticationState,
  BufferJSON,
  initAuthCreds,
  proto,
  SignalDataTypeMap,
} from "@whiskeysockets/baileys"
import { prisma } from "./db"
import { encryptSecret, decryptSecret } from "./crypto"
import { logger } from "./logger"

type SignalKeyStore = Record<string, Record<string, unknown>>

export async function usePrismaAuthState(channelAccountId: string): Promise<{
  state: AuthenticationState
  saveCreds: () => Promise<void>
}> {
  const session = await prisma.whatsAppSession.findUnique({
    where: { channelAccountId },
  })

  if (!session) {
    throw new Error("WhatsApp session not found")
  }

  let creds: AuthenticationCreds
  let keys: SignalKeyStore = {}

  if (session.authState && session.authState !== "{}" && session.authState !== "") {
    try {
      const decrypted = decryptSecret(session.authState)
      const data = JSON.parse(decrypted, BufferJSON.reviver)
      if (data.creds && data.creds.noiseKey && data.creds.signedIdentityKey) {
        creds = data.creds
        keys = data.keys || {}
      } else {
        logger.info("[whatsapp-auth] invalid creds in authState, initializing fresh creds")
        creds = initAuthCreds()
      }
    } catch (e) {
      logger.error({ err: e }, "[whatsapp-auth] failed to parse auth state, resetting")
      creds = initAuthCreds()
    }
  } else {
    creds = initAuthCreds()
  }

  const saveState = async () => {
    const encrypted = encryptSecret(JSON.stringify({ creds, keys }, BufferJSON.replacer))
    await prisma.whatsAppSession.update({
      where: { channelAccountId },
      data: { authState: encrypted },
    })
  }

  return {
    state: {
      creds,
      keys: {
          get: <T extends keyof SignalDataTypeMap>(type: T, ids: string[]) => {
            const data: { [id: string]: SignalDataTypeMap[T] } = {}
            for (const id of ids) {
              let value = keys[type]?.[id]
              if (value) {
                if (type === "app-state-sync-key" && value) {
                  value = proto.Message.AppStateSyncKeyData.fromObject(value as Record<string, unknown>)
                }
                data[id] = value as SignalDataTypeMap[T]
              }
            }
            return data
          },
          set: (data: Record<string, Record<string, unknown>>) => {
            for (const category in data) {
              for (const id in data[category]) {
                const value = data[category][id]
                if (!keys[category]) keys[category] = {}
                if (value) {
                  keys[category][id] = value
                } else {
                  delete keys[category][id]
                }
              }
            }
            saveState()
          },
        },
    },
    saveCreds: saveState,
  }
}
