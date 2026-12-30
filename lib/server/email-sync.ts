import type { Readable } from "node:stream"
import Imap from "imap"
import { simpleParser } from "mailparser"
import { prisma } from "./db"
import { Provider, Direction, MessageStatus } from "@/lib/shared/prisma-enums"
import { uploadFile } from "./storage"
import { logger } from "./logger"

/**
 * Email xabarlarini IMAP orqali sinxronizatsiya qilish.
 * UID tracking va attachment'larni qo'llab-quvvatlaydi.
 */
interface EmailCredentials {
  user: string
  password: string
  imap?: {
    host: string
    port: number
    tls: boolean
  }
  lastUid?: number
}

export async function syncEmail(channelAccountId: string) {
  const account = await prisma.channelAccount.findUnique({
    where: { id: channelAccountId },
    include: { workspace: true }
  })

  if (!account || account.provider !== Provider.email) return

  const creds = account.credentials as EmailCredentials | null
  if (!creds || !creds.imap) return

  const imap = new Imap({
    user: creds.user,
    password: creds.password,
    host: creds.imap.host,
    port: creds.imap.port,
    tls: creds.imap.tls
  })

  // Oxirgi UID ni creds'dan olish
  const lastUid = creds.lastUid || 0

  return new Promise((resolve, reject) => {
    imap.once("ready", () => {
      imap.openBox("INBOX", false, (err, _box) => {
        if (err) {
          imap.end()
          return reject(err)
        }
        
        // Faqat yangi UID larni qidirish
        const searchCriteria = ["ALL", ["UID", `${lastUid + 1}:*`]]
        imap.search(searchCriteria, (err, results) => {
          if (err) {
            imap.end()
            return reject(err)
          }
          
          if (!results || results.length === 0) {
            imap.end()
            return resolve(true)
          }

          const f = imap.fetch(results, { bodies: "", struct: true })
          let maxUidFound = lastUid

          f.on("message", (msg) => {
            let currentUid: number
            
            msg.once("attributes", (attrs) => {
              currentUid = attrs.uid
              if (currentUid > maxUidFound) maxUidFound = currentUid
            })

            msg.on("body", (stream) => {
              simpleParser(stream as Readable, async (err, parsed) => {
                if (err) return
                
                const fromAddress = parsed.from?.value[0].address
                if (!fromAddress) return

                // 1. Conversation topish yoki yaratish
                let conversation = await prisma.conversation.findUnique({
                  where: {
                    workspaceId_channelAccountId_externalChatId: {
                      workspaceId: account.workspaceId,
                      channelAccountId: account.id,
                      externalChatId: fromAddress
                    }
                  }
                })

                if (!conversation) {
                  conversation = await prisma.conversation.create({
                    data: {
                      workspaceId: account.workspaceId,
                      channelAccountId: account.id,
                      externalChatId: fromAddress,
                    }
                  })
                }

                // 2. Xabar allaqachon bormi tekshirish
                const externalMessageId = parsed.messageId || `uid-${currentUid}`
                const existing = await prisma.message.findFirst({
                  where: { workspaceId: account.workspaceId, externalMessageId }
                })

                if (!existing) {
                  // 3. Attachmentlarni qayta ishlash (faqat birinchisi v1 uchun)
                  let mediaUrl = null
                  let mediaType = null
                  
                  if (parsed.attachments && parsed.attachments.length > 0) {
                    try {
                      const att = parsed.attachments[0]
                      const fileName = `email/${account.workspaceId}/${Date.now()}-${att.filename}`
                      mediaUrl = await uploadFile(att.content, fileName, att.contentType)
                      mediaType = att.contentType
                    } catch (uploadErr) {
                        logger.error({ err: uploadErr }, "Attachment upload error")
                      }
                  }

                  // 4. Xabarni saqlash
                  await prisma.message.create({
                    data: {
                      workspaceId: account.workspaceId,
                      conversationId: conversation.id,
                      direction: Direction.in,
                      externalMessageId,
                      text: parsed.text || parsed.html || "",
                      mediaUrl,
                      mediaType,
                      status: MessageStatus.sent,
                      createdAt: parsed.date || new Date()
                    }
                  })

                  // 5. Conversation unread count va oxirgi xabar vaqtini yangilash
                  await prisma.conversation.update({
                    where: { id: conversation.id },
                    data: {
                      lastMessageAt: parsed.date || new Date(),
                      unreadCount: { increment: 1 }
                    }
                  })
                }
              })
            })
          })

          f.once("end", async () => {
            // Oxirgi UID ni saqlash
            if (maxUidFound > lastUid) {
              const updatedCreds = { ...creds, lastUid: maxUidFound }
              await prisma.channelAccount.update({
                where: { id: account.id },
                data: { credentials: updatedCreds }
              })
            }
            imap.end()
            resolve(true)
          })
        })
      })
    })

    imap.once("error", (err) => {
      logger.error({ err }, "IMAP error")
      reject(err)
    })
    
    imap.connect()
  })
}
