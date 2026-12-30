import { prisma } from "@/lib/server/db"
import { SLA } from "@/lib/server/telegram/config/constants"

/** Mijoz yozdi: javob berish muddati uning xabari vaqtidan boshlanadi. */
export function startConversationSla(receivedAt: Date) {
  return { slaStatus: "ok", slaBreachAt: new Date(receivedAt.getTime() + SLA.BREACH_THRESHOLD) }
}

/**
 * Xodim CRM'dan tashqarida (telefon ilovasidan) javob berdi: muddat to'xtaydi.
 * Javobdan keyin kelgan mijoz xabarining muddati o'z kuchida qoladi.
 */
export async function stopConversationSla(
  conversation:
    | { workspaceId: string; id: string }
    | { workspaceId: string; channelAccountId: string; externalChatId: string },
  answeredAt: Date
): Promise<void> {
  await prisma.conversation.updateMany({
    where: { ...conversation, slaBreachAt: { lte: startConversationSla(answeredAt).slaBreachAt } },
    data: { slaStatus: "ok", slaBreachAt: null },
  })
}
