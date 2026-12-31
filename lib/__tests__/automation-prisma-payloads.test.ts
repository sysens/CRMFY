import { PrismaClient } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'

// Haqiqiy Prisma mijozi, lekin bazasiz: so'rov Prisma tekshiruvidan o'tsa DB_REACHED xatosi bilan to'xtaydi.
// Oddiy mock ortiqcha maydonni (masalan ichki createMany'dagi workspaceId) sezmaydi.
const client = vi.hoisted(() => ({ current: null as unknown as Record<string, unknown> }))

vi.mock('../server/db', () => ({
  prisma: new Proxy({}, { get: (_target, key: string) => client.current[key] }),
}))
vi.mock('../server/notifications', () => ({ createNotifications: vi.fn() }))
vi.mock('../server/services/org-structure', () => ({ orgStructureService: {} }))
vi.mock('../server/workspace-email', () => ({ sendWorkspaceEmail: vi.fn() }))

import {
  createAutomationFeedPost,
  createAutomationInternalChat,
  sendDirectEmployeeMessage,
} from '../server/automations/employee-alerts'
import { findSampleDeal, hasConnectedChannel } from '../server/services/automation-test-run/automation-test-run.repository'
import { createContact } from '../server/services/contact/contact.repository'
import {
  getLeadColumnId,
  getLeadStageName,
  getUserName,
  listExecutions,
} from '../server/services/workflow/workflow.repository'

const reached = async () => {
  throw new Error('DB_REACHED')
}
const connection = {
  provider: 'postgres' as const,
  adapterName: 'no-database',
  queryRaw: reached,
  executeRaw: reached,
  executeScript: reached,
  startTransaction: reached,
  getConnectionInfo: () => ({ supportsRelationJoins: true }),
  dispose: async () => {},
}
const realClient = new PrismaClient({
  adapter: { provider: 'postgres', adapterName: 'no-database', connect: async () => connection },
})
const member = { userId: 'user-1', user: { id: 'user-1', name: 'Ali', email: 'ali@example.com', phone: null } }
client.current = {
  internalFeedPost: realClient.internalFeedPost,
  internalChat: realClient.internalChat,
  contact: realClient.contact,
  deal: realClient.deal,
  channelAccount: realClient.channelAccount,
  stage: realClient.stage,
  user: realClient.user,
  workflowExecution: realClient.workflowExecution,
  workspaceMember: { findMany: async () => [member], findUnique: async () => member },
}

const deal = { id: 'deal-1', ownerId: 'user-1', contactId: 'contact-1' } as Parameters<
  typeof createAutomationFeedPost
>[0]['deal']
const recipients = { recipientType: 'specific_users' as const, recipientUserIds: ['user-1'] }

describe('queries name only columns that exist', () => {
  it.each<[string, () => Promise<unknown>]>([
    ['sample deal of a column', async () => findSampleDeal('ws-1', { stageId: 'stage-1', pipelineId: 'pipe-1' })],
    ['sample deal of a pipeline', async () => findSampleDeal('ws-1', { pipelineId: 'pipe-1' })],
    ['connected channel', () => hasConnectedChannel('ws-1', ['telegram'])],
    ['workflow run history', () => listExecutions({ workspaceId: 'ws-1' })],
    ['user name', () => getUserName('user-1')],
    ['lead stage name', () => getLeadStageName('ws-1', 'stage-1')],
    ['lead column', () => getLeadColumnId('ws-1', 'NEW', 'stage-1')],
  ])('%s', async (_title, query) => {
    await expect(query()).rejects.toThrow('DB_REACHED')
  })
})

describe('nested create payloads are accepted by Prisma', () => {
  it('feed post with recipients', async () => {
    await expect(
      createAutomationFeedPost({
        workspaceId: 'ws-1',
        deal,
        config: { ...recipients, importance: 'normal' } as Parameters<typeof createAutomationFeedPost>[0]['config'],
        title: 'T',
        body: 'B',
        authorUserId: 'user-1',
      })
    ).rejects.toThrow('DB_REACHED')
  })

  it('internal chat with members', async () => {
    await expect(
      createAutomationInternalChat({
        workspaceId: 'ws-1',
        deal,
        config: recipients as Parameters<typeof createAutomationInternalChat>[0]['config'],
        title: 'T',
        initialMessage: null,
        createdByUserId: 'user-1',
      })
    ).rejects.toThrow('DB_REACHED')
  })

  it('direct message to an employee', async () => {
    await expect(
      sendDirectEmployeeMessage({
        workspaceId: 'ws-1',
        deal,
        config: recipients as Parameters<typeof sendDirectEmployeeMessage>[0]['config'],
        body: 'B',
      })
    ).rejects.toThrow('DB_REACHED')
  })

  it('contact with messenger identities', async () => {
    await expect(
      createContact({
        workspaceId: 'ws-1',
        name: 'Ali',
        identities: { create: [{ provider: 'telegram', externalId: '1' }] },
      })
    ).rejects.toThrow('DB_REACHED')
  })
})
