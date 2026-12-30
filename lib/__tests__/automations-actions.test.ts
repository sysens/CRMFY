import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActionType } from '../types/automation'
import type { AutomationContext } from '../server/automations/types'
import { processDelayedAutomationJob, runAction, runActionsSequentially, validateActionConfig } from '../server/automations/actions'

type MockSafeParse = ReturnType<typeof vi.fn>
const mocks = vi.hoisted(() => ({
  queueAdd: vi.fn().mockResolvedValue(undefined),
  redisSet: vi.fn().mockResolvedValue('OK'),
  sendRealtimeNotification: vi.fn().mockResolvedValue(undefined),
  sendAutomationSms: vi.fn(),
  isWorkspaceModuleEnabled: vi.fn().mockResolvedValue(true),
}))

vi.mock('../server/db', () => ({
  prisma: {
    $transaction: vi.fn((operations: Promise<unknown>[]) => Promise.all(operations)),
    task: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    note: { updateMany: vi.fn() },
    deal: { update: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), findFirst: vi.fn() },
    contact: { findFirst: vi.fn() },
    workspaceMember: { findUnique: vi.fn(), findMany: vi.fn() },
    stage: { findFirst: vi.fn() },
    pipeline: { findFirst: vi.fn() },
    conversation: { findFirst: vi.fn() },
    message: { create: vi.fn() },
    notification: { createManyAndReturn: vi.fn(async () => []) },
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

vi.mock('../server/services/deal/deal.service', () => ({ invalidateDealCaches: vi.fn() }))

vi.mock('../server/cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../server/cache')>()),
  bumpDashboardCacheVersion: vi.fn(),
}))

vi.mock('../server/pusher', () => ({
  sendRealtimeNotification: mocks.sendRealtimeNotification,
}))

vi.mock('../server/automations/sms', () => ({
  sendAutomationSms: mocks.sendAutomationSms,
  maskPhone: (phone: string | null) => phone,
}))

vi.mock('../server/workspace-settings', () => ({
  isWorkspaceModuleEnabled: mocks.isWorkspaceModuleEnabled,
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
    assignRoundRobinOnlineActionSchema: createSchema(),
    changeFieldActionSchema: createSchema(),
    completeTaskActionSchema: createSchema(),
    completeDealTasksActionSchema: createSchema(),
    scheduleActivityActionSchema: createSchema(),
    sendEmailActionSchema: createSchema(),
    sendWebhookActionSchema: createSchema(),
    sendMessageActionSchema: createSchema(),
    sendWhatsappMessageActionSchema: createSchema(),
    makeCallActionSchema: createSchema(),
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
    sendDocumentForSignatureActionSchema: createSchema(),
    createDocumentActionSchema: createSchema(),
    updateEntityDetailsActionSchema: createSchema(),
    getEntityDetailsValuesActionSchema: createSchema(),
    createPaymentLinkActionSchema: createSchema(),
    processAutoPaymentActionSchema: createSchema(),
    getPaymentInformationActionSchema: createSchema(),
    createPaymentResourceActionSchema: createSchema(),
    getProductItemInformationActionSchema: createSchema(),
    createRepeatLeadActionSchema: createSchema(),
    copyDealActionSchema: createSchema(),
    updateCrmItemActionSchema: createSchema(),
    changeObserversActionSchema: createSchema(),
    changeResponsiblePersonActionSchema: createSchema(),
    changeStageActionSchema: createSchema(),
    changePipelineActionSchema: createSchema(),
    deleteCrmItemActionSchema: createSchema(),
    updateContactActionSchema: createSchema(),
    updateCompanyActionSchema: createSchema(),
    addCustomerToExceptionsActionSchema: createSchema(),
    addProductItemActionSchema: createSchema(),
    copyOrMoveProductItemsActionSchema: createSchema(),
    deleteProductItemsActionSchema: createSchema(),
    getTaskInformationActionSchema: createSchema(),
    createListItemActionSchema: createSchema(),
    updateListItemActionSchema: createSchema(),
    getListItemInformationActionSchema: createSchema(),
    calculateMathOperationActionSchema: createSchema(),
    updateVariableActionSchema: createSchema(),
    createSpaItemActionSchema: createSchema(),
    updateSpaItemActionSchema: createSchema(),
    getSpaItemInformationActionSchema: createSchema(),
    deleteSpaItemActionSchema: createSchema(),
    createQrCodeActionSchema: createSchema(),
    createCrmItemActionSchema: createSchema(),
    getCrmItemInformationActionSchema: createSchema(),
    deleteGenericCrmItemActionSchema: createSchema(),
    getEmployeeInformationActionSchema: createSchema(),
    reserveResourceActionSchema: createSchema(),
    cancelReservationActionSchema: createSchema(),
    generateCodeActionSchema: createSchema(),
    waitDelayActionSchema: createSchema(),
    actionConfigSchemas: {
      create_task: createSchema(),
      add_tag: createSchema(),
      remove_tag: createSchema(),
      assign_user: createSchema(),
      assign_round_robin_online: createSchema(),
      change_field: createSchema(),
      complete_task: createSchema(),
      complete_deal_tasks: createSchema(),
      schedule_activity: createSchema(),
      send_email: createSchema(),
      send_webhook: createSchema(),
      send_message: createSchema(),
      send_whatsapp_message: createSchema(),
      make_call: createSchema(),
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
      send_document_for_signature: createSchema(),
      create_document: createSchema(),
      update_entity_details: createSchema(),
      get_entity_details_values: createSchema(),
      create_payment_link: createSchema(),
      process_auto_payment: createSchema(),
      get_payment_information: createSchema(),
      create_payment_resource: createSchema(),
      get_product_item_information: createSchema(),
      create_repeat_lead: createSchema(),
      copy_deal: createSchema(),
      update_crm_item: createSchema(),
      change_observers: createSchema(),
      change_responsible_person: createSchema(),
      change_stage: createSchema(),
      change_pipeline: createSchema(),
      delete_crm_item: createSchema(),
      update_contact: createSchema(),
      update_company: createSchema(),
      add_customer_to_exceptions: createSchema(),
      add_product_item: createSchema(),
      copy_or_move_product_items: createSchema(),
      delete_product_items: createSchema(),
      get_task_information: createSchema(),
      create_list_item: createSchema(),
      update_list_item: createSchema(),
      get_list_item_information: createSchema(),
      calculate_math_operation: createSchema(),
      update_variable: createSchema(),
      create_spa_item: createSchema(),
      update_spa_item: createSchema(),
      get_spa_item_information: createSchema(),
      delete_spa_item: createSchema(),
      create_qr_code: createSchema(),
      create_crm_item: createSchema(),
      get_crm_item_information: createSchema(),
      delete_generic_crm_item: createSchema(),
      get_employee_information: createSchema(),
      reserve_resource: createSchema(),
      cancel_reservation: createSchema(),
      generate_code: createSchema(),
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
      'assign_round_robin_online',
      'change_field',
      'complete_task',
      'complete_deal_tasks',
      'schedule_activity',
      'send_email',
      'send_webhook',
      'send_message',
      'send_whatsapp_message',
      'make_call',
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
      'send_document_for_signature',
      'create_document',
      'update_entity_details',
      'get_entity_details_values',
      'create_payment_link',
      'process_auto_payment',
      'get_payment_information',
      'create_payment_resource',
      'get_product_item_information',
      'create_repeat_lead',
      'copy_deal',
      'update_crm_item',
      'change_observers',
      'change_responsible_person',
      'change_stage',
      'change_pipeline',
      'delete_crm_item',
      'update_contact',
      'update_company',
      'add_customer_to_exceptions',
      'add_product_item',
      'copy_or_move_product_items',
      'delete_product_items',
      'get_task_information',
      'create_list_item',
      'update_list_item',
      'get_list_item_information',
      'calculate_math_operation',
      'update_variable',
      'create_spa_item',
      'update_spa_item',
      'get_spa_item_information',
      'delete_spa_item',
      'create_qr_code',
      'create_crm_item',
      'get_crm_item_information',
      'delete_generic_crm_item',
      'get_employee_information',
      'reserve_resource',
      'cancel_reservation',
      'generate_code',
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

  it('keeps the chat that started the robot in the delayed job', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    mocks.redisSet.mockResolvedValueOnce('OK')
    schemasModule.actionConfigSchemas.wait_delay.safeParse.mockReturnValue({ success: true, data: { delayMinutes: 15 } })

    await runActionsSequentially(
      [
        { ...mockAction, id: 'action-delay', type: 'wait_delay', configJson: { delayMinutes: 15 } },
        { ...mockAction, id: 'reply', type: 'send_notification', order: 2 },
      ],
      { ...mockContext, ctx: { workspaceId: 'ws-123', conversationId: 'conv-9', event: mockContext.ctx.event } }
    )

    expect(mocks.queueAdd).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ conversationId: 'conv-9' }),
      expect.anything()
    )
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
          id: 'action-delay',
          workspaceId: 'ws-123',
          ruleId: 'rule-123',
          type: 'wait_delay',
          configJson: { delayMinutes: 15 },
          order: 0,
        },
        {
          id: 'notify-1',
          workspaceId: 'ws-123',
          ruleId: 'rule-123',
          type: 'send_notification',
          configJson: {
            title: 'Reminder',
            message: 'Operatorga eslatma',
          },
          order: 1,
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
      resumeFromIndex: 1,
      scheduledByActionId: 'action-delay',
      delayMinutes: 15,
      idempotencyKey: 'rule-123:deal-123:action-delay:stage-123:1',
    })

    expect(vi.mocked(dbModule.prisma.notification.createManyAndReturn)).toHaveBeenCalledWith(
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

  it('targets notification realtime to recipients and buckets the dedupe key', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const realtimeModule = await import('../server/realtime')

    schemasModule.actionConfigSchemas.send_notification.safeParse.mockReturnValue({
      success: true,
      data: { title: 'Salom', message: 'Xabar', recipientId: 'user-123' },
    })
    vi.mocked(dbModule.prisma.workspaceMember.findUnique).mockResolvedValue({ userId: 'user-123' } as never)
    vi.mocked(dbModule.prisma.notification.createManyAndReturn).mockResolvedValueOnce([
      { id: 'n-1', workspaceId: 'ws-123', userId: 'user-123', title: 'Salom', body: 'Xabar', type: 'AUTOMATION', link: null, createdAt: new Date() },
    ] as never)

    await runAction({ ...mockAction, id: 'notify-a', type: 'send_notification', configJson: {} }, mockContext)

    const call = vi.mocked(dbModule.prisma.notification.createManyAndReturn).mock.calls[0]?.[0] as {
      data: Array<{ dedupeKey: string }>
    }
    expect(call.data[0].dedupeKey).toMatch(/^automation:rule-123:notify-a:deal-123:user-123:\d+$/)
    expect(mocks.sendRealtimeNotification).toHaveBeenCalledWith(
      'ws-123', 'notification', expect.objectContaining({ id: 'n-1', title: 'Salom' }), { userId: 'user-123' }
    )
    expect(realtimeModule.broadcastToWorkspace).not.toHaveBeenCalled()
  })

  it('sends SMS via the workspace provider to the contact phone and records failures', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const eventsModule = await import('../server/events')

    schemasModule.actionConfigSchemas.send_sms.safeParse.mockReturnValue({
      success: true,
      data: { phone: '', body: 'Salom {{contact.name}}' },
    })
    vi.mocked(dbModule.prisma.deal.findFirst).mockResolvedValue({
      title: 'Bitim',
      valueCents: 1000,
      currency: 'USD',
      stage: { name: 'Yangi' },
      contact: { name: 'Ali', phone: '+998901234567', email: null },
      owner: { name: 'Operator' },
    } as never)
    mocks.sendAutomationSms.mockResolvedValueOnce({ success: false, to: '+998901234567', error: 'sms_provider_not_configured' })

    await runAction({ ...mockAction, id: 'sms-1', type: 'send_sms', configJson: {} }, mockContext)

    expect(mocks.sendAutomationSms).toHaveBeenCalledWith(
      expect.objectContaining({ workspaceId: 'ws-123', to: '+998901234567', body: 'Salom Ali' })
    )
    expect(eventsModule.recordTimelineEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'automation.sms_failed' })
    )
    expect(eventsModule.recordTimelineEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'automation.sms_sent' })
    )
  })

  it('starts round-robin with members that were never assigned', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')

    schemasModule.actionConfigSchemas.assign_round_robin_online.safeParse.mockReturnValue({
      success: true,
      data: { roleName: 'Operator', requireOnline: false },
    })
    vi.mocked(dbModule.prisma.workspaceMember.findMany).mockResolvedValue([])

    await runAction({ ...mockAction, id: 'rr-1', type: 'assign_round_robin_online', configJson: {} }, mockContext)

    expect(dbModule.prisma.workspaceMember.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ orderBy: [{ lastAssignedAt: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }] })
    )
  })

  it.each([
    ['delete_crm_item', { mode: 'soft' }, 'updateMany'],
    ['add_tag', { tag: 'vip' }, 'update'],
  ] as const)('tells open boards about the deal after %s', async (type, data, write) => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const dealModule = await import('../server/services/deal/deal.service')

    schemasModule.actionConfigSchemas[type].safeParse.mockReturnValue({ success: true, data })
    vi.mocked(dbModule.prisma.deal.update).mockResolvedValue({} as never)

    await runAction({ ...mockAction, id: `${type}-1`, type, configJson: {} }, mockContext)

    expect(dealModule.invalidateDealCaches).toHaveBeenCalledWith('ws-123', ['deal-123'], ['pipeline-123'])
    expect(vi.mocked(dealModule.invalidateDealCaches).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(dbModule.prisma.deal[write]).mock.invocationCallOrder[0]
    )
  })

  it('keeps both tags when one rule adds two', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const stored = { tags: ['eski'] }
    schemasModule.actionConfigSchemas.add_tag.safeParse.mockImplementation((data: unknown) => ({ success: true, data }))
    vi.mocked(dbModule.prisma.deal.findFirst).mockImplementation((async () => ({ ...mockContext.deal, ...stored })) as never)
    vi.mocked(dbModule.prisma.deal.update).mockImplementation((async ({ data }: { data: { tags: string[] } }) => {
      stored.tags = data.tags
    }) as never)

    for (const tag of ['vip', 'issiq']) {
      await runAction({ ...mockAction, id: `tag-${tag}`, type: 'add_tag', configJson: { tag } }, mockContext)
    }

    expect(stored.tags).toEqual(['eski', 'vip', 'issiq'])
    vi.mocked(dbModule.prisma.deal.findFirst).mockReset()
    vi.mocked(dbModule.prisma.deal.update).mockReset()
  })

  it('moves the open tasks and notes of a deal deleted by a robot to the trash with it', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const eventsModule = await import('../server/events')
    schemasModule.actionConfigSchemas.delete_crm_item.safeParse.mockReturnValue({ success: true, data: { mode: 'soft' } })
    const run = () => runAction({ ...mockAction, id: 'delete-1', type: 'delete_crm_item', configJson: {} }, mockContext)

    await run()

    const deletedAt = vi.mocked(dbModule.prisma.deal.updateMany).mock.calls[0]?.[0].data.deletedAt
    expect(deletedAt).toBeInstanceOf(Date)
    for (const model of [dbModule.prisma.task, dbModule.prisma.note]) {
      expect(model.updateMany).toHaveBeenCalledWith({
        where: { dealId: 'deal-123', workspaceId: 'ws-123', deletedAt: null },
        data: { deletedAt },
      })
    }
    expect(eventsModule.recordTimelineEvent).toHaveBeenCalledTimes(1)

    // Allaqachon savatchada: tarixga ikkinchi marta yozilmaydi
    vi.mocked(dbModule.prisma.deal.updateMany).mockResolvedValueOnce({ count: 0 })
    await run()
    expect(eventsModule.recordTimelineEvent).toHaveBeenCalledTimes(1)
  })

  it('refreshes the dashboard after a robot creates a task', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const cacheModule = await import('../server/cache')
    schemasModule.actionConfigSchemas.create_task.safeParse.mockReturnValue({
      success: true,
      data: { type: 'call', dueInMinutes: 5 },
    })
    vi.mocked(dbModule.prisma.workspaceMember.findUnique).mockResolvedValue({ userId: 'user-123' } as never)
    vi.mocked(dbModule.prisma.task.create).mockResolvedValue({ id: 'task-1' } as never)

    await runAction(mockAction, mockContext)

    expect(cacheModule.bumpDashboardCacheVersion).toHaveBeenCalledWith('ws-123')
    expect(vi.mocked(cacheModule.bumpDashboardCacheVersion).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(dbModule.prisma.task.create).mock.invocationCallOrder[0]
    )
  })

  it('emails the contact when the recipient field is left empty', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const emailModule = await import('../server/workspace-email')

    schemasModule.actionConfigSchemas.send_email.safeParse.mockReturnValue({
      success: true,
      data: { to: '', subject: 'Salom', body: 'Matn' },
    })
    vi.mocked(dbModule.prisma.contact.findFirst).mockResolvedValue({ email: 'mijoz@example.com' } as never)

    await runAction({ ...mockAction, id: 'email-1', type: 'send_email', configJson: {} }, mockContext)

    expect(emailModule.sendWorkspaceEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'mijoz@example.com' }))
  })

  it('stores the rendered email subject in the timeline', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const emailModule = await import('../server/workspace-email')
    const eventsModule = await import('../server/events')

    schemasModule.actionConfigSchemas.send_email.safeParse.mockReturnValue({
      success: true,
      data: { to: 'mijoz@example.com', subject: 'Bitim {{deal.id}}', body: 'Matn' },
    })
    vi.mocked(emailModule.sendWorkspaceEmail).mockResolvedValueOnce({ success: true } as never)

    await runAction({ ...mockAction, id: 'email-2', type: 'send_email', configJson: {} }, mockContext)

    expect(eventsModule.recordTimelineEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'automation.email_sent',
        payload: expect.objectContaining({ subject: 'Bitim deal-123' }),
      })
    )
  })

  it('records a notification without recipients as skipped, not as success', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const auditModule = await import('../server/audit-logger')

    schemasModule.actionConfigSchemas.send_notification.safeParse.mockReturnValue({
      success: true,
      data: { title: 'Salom', message: 'Xabar', recipientId: 'user-left' },
    })
    vi.mocked(dbModule.prisma.workspaceMember.findUnique).mockResolvedValueOnce(null)

    await runAction({ ...mockAction, id: 'notify-b', type: 'send_notification', configJson: {} }, mockContext)

    expect(dbModule.prisma.notification.createManyAndReturn).not.toHaveBeenCalled()
    expect(auditModule.recordAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ status: 'skipped', reason: 'no_recipients' }) })
    )
  })

  it('messages the contact chat when no conversation is linked to the deal', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const outboundModule = await import('../server/outbound')

    schemasModule.actionConfigSchemas.send_message.safeParse.mockReturnValue({ success: true, data: { body: 'Salom' } })
    vi.mocked(dbModule.prisma.conversation.findFirst).mockImplementation((async (args: { where: { contactId?: string } }) =>
      args.where.contactId === 'contact-123' ? { id: 'conv-contact' } : null) as never)
    vi.mocked(dbModule.prisma.message.create).mockResolvedValue({ id: 'message-1' } as never)

    await runAction({ ...mockAction, id: 'message-1', type: 'send_message', configJson: {} }, mockContext)

    const fallbackWhere = vi.mocked(dbModule.prisma.conversation.findFirst).mock.calls[1]?.[0]?.where
    expect(fallbackWhere).toMatchObject({ workspaceId: 'ws-123', deletedAt: null, blockedAt: null })
    expect(outboundModule.enqueueOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-contact', messageId: 'message-1' })
    )
  })

  it('answers in the chat that triggered the robot, not in the chat linked to the deal', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')
    const outboundModule = await import('../server/outbound')

    schemasModule.actionConfigSchemas.send_message.safeParse.mockReturnValue({ success: true, data: { body: 'Salom' } })
    vi.mocked(dbModule.prisma.conversation.findFirst).mockImplementation((async (args: { where: { id?: string } }) =>
      ({ id: args.where.id ?? 'conv-linked' })) as never)
    vi.mocked(dbModule.prisma.message.create).mockResolvedValue({ id: 'message-2' } as never)

    await runAction(
      { ...mockAction, id: 'message-2', type: 'send_message', configJson: {} },
      {
        ...mockContext,
        ctx: { workspaceId: 'ws-123', conversationId: 'conv-trigger', event: mockContext.ctx.event },
      } as AutomationContext
    )

    expect(vi.mocked(dbModule.prisma.conversation.findFirst).mock.calls[0]?.[0]?.where).toMatchObject({
      id: 'conv-trigger',
      workspaceId: 'ws-123',
      blockedAt: null,
    })
    expect(outboundModule.enqueueOutboundMessage).toHaveBeenCalledWith(
      expect.objectContaining({ conversationId: 'conv-trigger', messageId: 'message-2' })
    )
  })

  it('does not copy the webhook secret into the queued job', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const webhooksModule = await import('../server/webhooks')

    schemasModule.actionConfigSchemas.send_webhook.safeParse.mockReturnValue({
      success: true,
      data: { url: 'https://example.com/hook', secret: 'top-secret' },
    })

    await runAction({ ...mockAction, id: 'hook-1', type: 'send_webhook', configJson: {} }, mockContext)

    const delivery = vi.mocked(webhooksModule.enqueueWebhookDelivery).mock.calls[0]?.[0] as Record<string, unknown>
    expect(delivery.subscriptionId).toBe('automation:rule-123:hook-1')
    expect(delivery).not.toHaveProperty('secret')
  })

  it('falls back to the deal owner when create_task ownerId is not a workspace member', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')

    schemasModule.actionConfigSchemas.create_task.safeParse.mockReturnValue({
      success: true,
      data: { type: 'call', ownerId: 'foreign-user' },
    })
    vi.mocked(dbModule.prisma.workspaceMember.findUnique).mockImplementation((async (args: {
      where: { workspaceId_userId: { userId: string } }
    }) => (args.where.workspaceId_userId.userId === 'user-123' ? { userId: 'user-123' } : null)) as never)
    vi.mocked(dbModule.prisma.task.create).mockResolvedValue({ id: 'task-1', type: 'call', dueAt: new Date(), ownerId: 'user-123' } as never)

    await runAction(mockAction, mockContext)

    expect(vi.mocked(dbModule.prisma.task.create)).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ ownerId: 'user-123' }) })
    )
  })

  it('skips delayed continuation when the rule actions were recreated', async () => {
    const schemasModule = await import('../server/automations/schemas') as MockedSchemasModule
    const dbModule = await import('../server/db')

    vi.mocked(dbModule.prisma.automationRule.findFirst).mockResolvedValue({
      id: 'rule-123',
      workspaceId: 'ws-123',
      pipelineId: 'pipeline-123',
      stageId: 'stage-123',
      triggerType: 'stage_entry',
      triggerConfigJson: {},
      enabled: true,
      actions: [
        { id: 'new-notify', workspaceId: 'ws-123', ruleId: 'rule-123', type: 'send_notification', configJson: {}, order: 0 },
      ],
    } as never)
    vi.mocked(dbModule.prisma.deal.findFirst).mockResolvedValue({
      id: 'deal-123', workspaceId: 'ws-123', stageId: 'stage-123', pipelineId: 'pipeline-123',
      contactId: null, ownerId: 'user-123', tags: [], deletedAt: null,
    } as never)

    await processDelayedAutomationJob({
      workspaceId: 'ws-123',
      dealId: 'deal-123',
      ruleId: 'rule-123',
      expectedStageId: 'stage-123',
      resumeFromIndex: 1,
      scheduledByActionId: 'old-delay',
      delayMinutes: 15,
      idempotencyKey: 'x',
    })

    expect(schemasModule.actionConfigSchemas.send_notification.safeParse).not.toHaveBeenCalled()
    expect(vi.mocked(dbModule.prisma.notification.createManyAndReturn)).not.toHaveBeenCalled()
  })

  it('skips delayed continuation when the deal re-entered the stage', async () => {
    const dbModule = await import('../server/db')

    vi.mocked(dbModule.prisma.automationRule.findFirst).mockResolvedValue({
      id: 'rule-123', workspaceId: 'ws-123', pipelineId: null, stageId: null, triggerType: 'stage_entry',
      triggerConfigJson: {}, enabled: true,
      actions: [
        { id: 'action-delay', workspaceId: 'ws-123', ruleId: 'rule-123', type: 'wait_delay', configJson: {}, order: 0 },
        { id: 'notify-1', workspaceId: 'ws-123', ruleId: 'rule-123', type: 'send_notification', configJson: {}, order: 1 },
      ],
    } as never)
    vi.mocked(dbModule.prisma.deal.findFirst).mockResolvedValue({
      id: 'deal-123', workspaceId: 'ws-123', stageId: 'stage-123', pipelineId: 'pipeline-123',
      contactId: null, ownerId: 'user-123', tags: [], deletedAt: null,
      stageChangedAt: new Date('2026-10-02T10:00:00.000Z'),
    } as never)

    await processDelayedAutomationJob({
      workspaceId: 'ws-123',
      dealId: 'deal-123',
      ruleId: 'rule-123',
      expectedStageId: 'stage-123',
      resumeFromIndex: 1,
      scheduledByActionId: 'action-delay',
      delayMinutes: 15,
      idempotencyKey: 'x',
      expectedStageChangedAt: '2026-10-01T10:00:00.000Z',
    })

    expect(vi.mocked(dbModule.prisma.notification.createManyAndReturn)).not.toHaveBeenCalled()
  })
})

