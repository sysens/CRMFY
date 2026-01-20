import { Inngest, EventSchemas } from "inngest"

type Events = {
  "crm/message.send": {
    data: {
      workspaceId: string
      conversationId: string
      messageId: string
      channelAccountId: string
      text: string
      chatId: string
    }
  }
  "crm/message.inbound": {
    data: {
      workspaceId: string
      channelAccountId: string
      provider: string
      externalChatId: string
      externalMessageId?: string
      mediaGroupId?: string
      text: string
      mediaUrl?: string
      mediaType?: string
      contactName?: string
      username?: string
      phone?: string
      email?: string
      timestamp?: number
    }
  }
  "crm/app.event": {
    data: {
      workspaceId: string
      name: string
      entityType: "deal" | "contact" | "task" | "conversation" | "lead"
      entityId: string
      payload?: Record<string, unknown>
      timestamp?: number
    }
  }
  "crm/webhook.deliver": {
    data: {
      subscriptionId: string
      url: string
      secret?: string
      event: {
        name: string
        workspaceId: string
        entityId: string
        payload: Record<string, unknown>
        timestamp: string
      }
      attempt: number
      maxAttempts: number
    }
  }
  "crm/automation.time-based": {
    data: {
      workspaceId: string
      dealId: string
      ruleId: string
      stageId: string
      afterMinutes: number
    }
  }
  "crm/email.send": {
    data: {
      to: string
      subject: string
      html: string
      from?: string
      workspaceId?: string
    }
  }
  "crm/media.process": {
    data: {
      channelAccountId: string
      workspaceId: string
      conversationId: string
      messageId: string
      fileId: string
      fileName: string
      mediaType: string
      botToken: string
    }
  }
  "crm/contact.enrich": {
    data: {
      workspaceId: string
      contactId: string
    }
  }
  "crm/file.process-pdf": {
    data: {
      workspaceId: string
      fileUrl: string
      fileName: string
      entityType: "contact" | "deal" | "lead"
      entityId: string
      fieldDefinitionId?: string
    }
  }
  "crm/contacts.bulk-import": {
    data: {
      workspaceId: string
      contacts: Array<{
        name: string
        email?: string
        phone?: string
      }>
      ownerId: string
      leadSourceId?: string
    }
  }
  "crm/messages.bulk-send": {
    data: {
      workspaceId: string
      conversationIds: string[]
      text: string
      channelAccountId: string
    }
  }
  "crm/maintenance.cleanup": {
    data: {
      workspaceId: string
      olderThanDays?: number
    }
  }
  "crm/telegram.sync-history": {
    data: {
      channelAccountId: string
      workspaceId: string
    }
  }
}

export const inngest = new Inngest({
  id: "crm-app",
  schemas: new EventSchemas().fromRecord<Events>(),
})

export type InngestEvents = Events
