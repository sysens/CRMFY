import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { prisma } from "@/lib/server/db"
import { checkPermission } from "@/lib/server/permissions"
import { sendTelegramMessage } from "@/lib/server/telegram-client"
import { Direction, MessageStatus, Provider } from "@prisma/client"

const bulkMessageSchema = z.object({
  contactIds: z.array(z.string()).min(1),
  text: z.string().min(1),
  provider: z.nativeEnum(Provider).optional(),
})

export async function POST(req: NextRequest) {
  const check = await checkPermission(req, "contacts:edit_all")
  if (check.error) return NextResponse.json({ error: check.error }, { status: check.status })
  const { auth } = check

  const parsed = bulkMessageSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body", issues: parsed.error.flatten() }, { status: 400 })
  }

  const { contactIds, text, provider } = parsed.data
  if (!auth || !auth.workspace) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const workspaceId = auth.workspace.id

  const contacts = await prisma.contact.findMany({
    where: {
      id: { in: contactIds },
      workspaceId,
      deletedAt: null,
    },
    include: {
      identities: true,
      conversations: {
        where: { deletedAt: null },
        orderBy: { lastMessageAt: "desc" },
        take: 1,
        include: { channelAccount: true },
      },
    },
  })

  let successCount = 0
  let errorCount = 0

  for (const contact of contacts) {
      try {
        const convo = contact.conversations[0]
        if (!convo) {
          errorCount++
          continue
        }

        if (convo.channelAccount?.provider === Provider.telegram) {
        await sendTelegramMessage(convo.channelAccountId, convo.externalChatId, text)
        
        // Create message record
        await prisma.message.create({
          data: {
            workspaceId,
            conversationId: convo.id,
            direction: Direction.out,
            text,
            status: MessageStatus.sent,
          }
        })
        
        successCount++
      } else {
        // TODO: Implement WhatsApp/Instagram/Facebook bulk sending
        errorCount++
      }
    } catch (err) {
      console.error(`Failed to send message to contact ${contact.id}:`, err)
      errorCount++
    }
  }

  return NextResponse.json({ successCount, errorCount })
}
