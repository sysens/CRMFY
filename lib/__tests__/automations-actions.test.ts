import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActionType } from '../types/automation'
import type { AutomationContext } from '../server/automations/types'
import { processDelayedAutomationJob, runAction, runActionsSequentially, validateActionConfig } from '../server/automations/actions'

type MockSafeParse = ReturnType<typeof vi.fn>
const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn().mockResolvedValue(undefined),
  redisSet: vi.fn().mockResolvedValue('OK'),
}))

vi.mock('../server/db', () => ({
  prisma: {
    task: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    deal: { update: vi.fn(), findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
    workspaceMember: { findUnique: vi.fn(), findMany: vi.fn() },
    stage: { findFirst: vi.fn() },
    conversation: { findFirst: vi.fn() },
    message: { create: vi.fn() },
    notification: { create: vi.fn(), createMany: vi.fn() },
    automationRule: { findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}))

vi.mock('../server/events', () => ({
  emitEvent: vi.fn(),
  recordTimelineEvent: vi.fn(),
}))

vi.mock('../server/webhooks', () => ({
  enqueueWebhookDelivery: vi.fn(),
}))

vi.mock('../server/email', () => ({
  hasResendConfig: vi.fn(() => false),
  sendEmail: vi.fn(),
}))

vi.mock('../server/workspace-email', () => ({
  sendWorkspaceEmail: vi.fn().mockResolvedValue({ success: false, error: 'Workspace email not configured' }),
}))

vi.mock('../server/outbound', () => ({
  enqueueOutboundMessage: vi.fn(),
}))

vi.mock('../server/realtime', () => ({
  broadcastToWorkspace: vi.fn(),
}))

vi.mock('../server/logger', () => ({
  logger: {
    warn: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  },
}))

vi.mock('../server/queue', () => ({
  createQueue: vi.fn(() => ({
    add: mocks.queueAdd,
  })),
}))

vi.mock('../server/redis', () => ({
  redis: {
    set: mocks.redisSet,
  },
}))

vi.mock('../server/audit-logger', () => ({
  recordAuditLog: vi.fn().mockResolvedValue(null),
}))

vi.mock('../server/automations/schemas', () => {
  const createSchema = () => ({ safeParse: vi.fn() as MockSafeParse })
  return {
    createTaskActionSchema: createSchema(),
    addTagActionSchema: createSchema(),
    removeTagActionSchema: createSchema(),
    assignUserActionSchema: createSchema(),
    changeFieldActionSchema: createSchema(),
    completeTaskActionSchema: createSchema(),
    sendEmailActionSchema: createSchema(),
    sendWebhookActionSchema: createSchema(),
    sendMessageActionSchema: createSchema(),
    sendAdEventActionSchema: createSchema(),
    sendSmsActionSchema: createSchema(),
    sendNotificationActionSchema: createSchema(),
    createFeedPostActionSchema: createSchema(),
    createInternalChatActionSchema: createSchema(),
    addInternalChatMembersActionSchema: createSchema(),
    sendInternalChatMessageActionSchema: createSchema(),
    sendDirectEmployeeMessageActionSchema: createSchema(),
    sendEmployeeEmailActionSchema: createSchema(),
    sendEmployeeSmsActionSchema: createSchema(),
    waitDelayActionSchema: createSchema(),
    actionConfigSchemas: {
      create_task: createSchema(),
      add_tag: createSchema(),
      remove_tag: createSchema(),
      assign_user: createSchema(),
      change_field: createSchema(),
      complete_task: createSchema(),
      send_email: createSchema(),
      send_webhook: createSchema(),
      send_message: createSchema(),
      send_ad_event: createSchema(),
      send_sms: createSchema(),
      send_notification: createSchema(),
      create_feed_post: createSchema(),
      create_internal_chat: createSchema(),
      add_internal_chat_members: createSchema(),
      send_internal_chat_message: createSchema(),
      send_direct_employee_message: createSchema(),
      send_employee_email: createSchema(),
      send_employee_sms: createSchema(),
      wait_delay: createSchema(),
    },
  }
})

type MockedSchemasModule = {
  actionConfigSchemas: Record<string, { safeParse: MockSafeParse }>
}

interface TestAction {
  id: string
  workspaceId: string
  ruleId: string
  type: string
  configJson: Record<string, unknown>
  order: number
}

const mockAction: TestAction = {
  id: 'action-123',
  workspaceId: 'ws-123',
  ruleId: 'rule-123',
  type: 'create_task',
  configJson: { type: 'call', dueInMinutes: 5 },
  order: 1,
}

const mockContext: AutomationContext = {
  ctx: {
    workspaceId: 'ws-123',
    dealId: 'deal-123',
    stageId: 'stage-123',
    event: {
      name: 'deal.stage_changed',
      workspaceId: 'ws-123',
      entityType: 'deal',
      entityId: 'deal-123',
      payload: {},
    },
  },
  rule: {
    id: 'rule-123',
    workspaceId: 'ws-123',
    pipelineId: 'pipeline-123',
    stageId: 'stage-123',
    triggerType: 'stage_entry',
    triggerConfigJson: { stageId: 'stage-123' },
    enabled: true,
  },
  deal: {
    id: 'deal-123',
    workspaceId: 'ws-123',
    stageId: 'stage-123',
    pipelineId: 'pipeline-123',
    contactId: 'contact-123',
    ownerId: 'user-123',
    tags: [],
  },
}

describe('Automations Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('validates action config with the matching schema', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    schemasModule.actionConfigSchemas.create_task.safeParse.mockReturnValue({
      success: true,
      data: { type: 'call', dueInMinutes: 5 },
    })

    const result = validateActionConfig('create_task', mockAction.configJson)

    expect(schemasModule.actionConfigSchemas.create_task.safeParse).toHaveBeenCalledWith(mockAction.configJson)
    expect(result.success).toBe(true)
  })

  it('logs and skips invalid action config', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const loggerModule = await import('../server/logger')

    schemasModule.actionConfigSchemas.create_task.safeParse.mockReturnValue({
      success: false,
      error: { message: 'invalid' },
    })

    await runAction(mockAction, mockContext)

    expect(loggerModule.logger.warn).toHaveBeenCalledWith(
      { type: 'create_task', actionId: 'action-123' },
      '[automation] invalid action config'
    )
  })

  it('logs and skips unknown action type', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const loggerModule = await import('../server/logger')

    schemasModule.actionConfigSchemas.unknown_action = { safeParse: vi.fn() as MockSafeParse }
    schemasModule.actionConfigSchemas.unknown_action.safeParse.mockReturnValue({
      success: true,
      data: {},
    })

    await runAction({ ...mockAction, type: 'unknown_action' }, mockContext)

    expect(loggerModule.logger.warn).toHaveBeenCalledWith(
      { type: 'unknown_action', actionId: 'action-123' },
      '[automation] unknown action type'
    )
  })

  it('exposes the full supported action set', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const actionTypes: ActionType[] = [
      'create_task',
      'add_tag',
      'remove_tag',
      'assign_user',
      'change_field',
      'complete_task',
      'send_email',
      'send_webhook',
      'send_message',
      'send_ad_event',
      'send_sms',
      'send_notification',
      'create_feed_post',
      'create_internal_chat',
      'add_internal_chat_members',
      'send_internal_chat_message',
      'send_direct_employee_message',
      'send_employee_email',
      'send_employee_sms',
      'wait_delay',
    ]

    actionTypes.forEach((type) => {
      expect(schemasModule.actionConfigSchemas[type]).toBeDefined()
      expect(typeof schemasModule.actionConfigSchemas[type].safeParse).toBe('function')
    })
  })

  it('prevents duplicate wait_delay scheduling with idempotency lock', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    mocks.redisSet.mockResolvedValueOnce(null)
    schemasModule.actionConfigSchemas.wait_delay.safeParse.mockReturnValue({
      success: true,
      data: { delayMinutes: 15 },
    })

    await runActionsSequentially(
      [
        {
          ...mockAction,
          id: 'action-delay',
          type: 'wait_delay',
          configJson: { delayMinutes: 15 },
        },
      ],
      mockContext
    )

    expect(mocks.redisSet).toHaveBeenCalledWith(
      'automation:wait-delay:rule-123:deal-123:action-delay:stage-123:1',
      'scheduled',
      expect.objectContaining({ nx: true })
    )
    expect(mocks.queueAdd).not.toHaveBeenCalled()
  })

  it('resumes delayed automation jobs and executes subsequent actions', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')

    schemasModule.actionConfigSchemas.send_notification.safeParse.mockReturnValue({
      success: true,
      data: {
        title: 'Reminder',
        message: 'Operatorga eslatma',
      },
    })

    vi.mocked(dbModule.prisma.automationRule.findFirst).mockResolvedValue({
      id: 'rule-123',
      workspaceId: 'ws-123',
      pipelineId: 'pipeline-123',
      stageId: 'stage-123',
      triggerType: 'stage_entry',
      triggerConfigJson: {},
      enabled: true,
      actions: [
        {
          id: 'notify-1',
          workspaceId: 'ws-123',
          ruleId: 'rule-123',
          type: 'send_notification',
          configJson: {
            title: 'Reminder',
            message: 'Operatorga eslatma',
          },
          order: 0,
        },
      ],
    })

    vi.mocked(dbModule.prisma.deal.findFirst).mockResolvedValue({
      id: 'deal-123',
      workspaceId: 'ws-123',
      stageId: 'stage-123',
      pipelineId: 'pipeline-123',
      contactId: 'contact-123',
      ownerId: 'user-123',
      tags: [],
    })
    vi.mocked(dbModule.prisma.workspaceMember.findUnique).mockResolvedValue({
      userId: 'user-123',
    })
    vi.mocked(dbModule.prisma.workspaceMember.findMany).mockResolvedValue([
      {
        userId: 'user-123',
        user: {
          id: 'user-123',
          name: 'Operator',
          email: 'operator@example.com',
          phone: null,
        },
      },
    ])

    await processDelayedAutomationJob({
      workspaceId: 'ws-123',
      dealId: 'deal-123',
      ruleId: 'rule-123',
      expectedStageId: 'stage-123',
      resumeFromIndex: 0,
      scheduledByActionId: 'action-delay',
      delayMinutes: 15,
      idempotencyKey: 'rule-123:deal-123:action-delay:stage-123:0',
    })

    expect(vi.mocked(dbModule.prisma.notification.createMany)).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.arrayContaining([
          expect.objectContaining({
          workspaceId: 'ws-123',
          userId: 'user-123',
          title: 'Reminder',
          body: 'Operatorga eslatma',
          }),
        ]),
      })
    )
  })
})
