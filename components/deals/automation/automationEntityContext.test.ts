import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { getAutomationCatalogForModules } from '@/lib/server/automations/catalog'
import { renderTemplateWithVars, type AutomationTemplateVars } from '@/lib/server/automations/templates'
import {
  LEAD_SAFE_ACTION_TYPES,
  appendTemplateToken,
  getAutomationTemplateTokens,
  getPrimaryTemplateField,
  isCatalogItemAvailable,
  toEntityCatalogItem,
} from './automationEntityContext'
import type { AutomationCatalogItem } from './types'

function catalogItem(overrides: Partial<AutomationCatalogItem>): AutomationCatalogItem {
  return {
    id: 'item',
    kind: 'rule',
    groupKey: 'new',
    title: 'Item',
    description: '',
    triggerType: 'stage_entry',
    actionType: 'send_notification',
    defaultTriggerConfig: {},
    ...overrides,
  }
}

const filledVars: AutomationTemplateVars = {
  deal: { title: 'Bitim', valueCents: 125000, currency: 'USD', stageName: 'Yangi' },
  contact: { name: 'Ali', phone: '+998901234567', email: 'ali@example.com' },
  owner: { name: 'Vali' },
  lead: { id: 'lead-1', name: 'Ali', phone: '+998901234567', email: 'ali@example.com', status: 'new' },
}

describe('lead-safe automation catalog', () => {
  it('mirrors the server LEAD_SUPPORTED_ACTION_TYPES list', () => {
    const source = readFileSync(path.resolve(process.cwd(), 'lib/server/automations/lead-runner.ts'), 'utf8')
    const block = /LEAD_SUPPORTED_ACTION_TYPES[^=]*=\s*new Set<ActionType>\(\[([\s\S]*?)\]\)/.exec(source)
    expect(block).not.toBeNull()
    const serverTypes = Array.from(block![1].matchAll(/"([a-z_]+)"/g), (match) => match[1]).sort()
    expect([...LEAD_SAFE_ACTION_TYPES].sort()).toEqual(serverTypes)
  })

  it('keeps every item in deal context', () => {
    expect(isCatalogItemAvailable(catalogItem({ actionType: 'send_email' }), 'deal')).toBe(true)
    expect(isCatalogItemAvailable(catalogItem({ kind: 'trigger', actionType: undefined }), 'deal')).toBe(true)
  })

  it('offers only lead-safe robots with lead-supported triggers in lead context', () => {
    expect(isCatalogItemAvailable(catalogItem({ actionType: 'send_sms' }), 'lead')).toBe(true)
    expect(
      isCatalogItemAvailable(catalogItem({ triggerType: 'lead_created', actionType: 'assign_round_robin_online' }), 'lead')
    ).toBe(true)
    expect(isCatalogItemAvailable(catalogItem({ actionType: 'send_email' }), 'lead')).toBe(false)
    expect(isCatalogItemAvailable(catalogItem({ triggerType: 'time_based' }), 'lead')).toBe(false)
    expect(isCatalogItemAvailable(catalogItem({ kind: 'trigger', actionType: undefined }), 'lead')).toBe(false)
  })
})

describe('toEntityCatalogItem', () => {
  it('does not suggest deal texts on a lead board', () => {
    const items = getAutomationCatalogForModules(['education']).items.filter((item) => isCatalogItemAvailable(item, 'lead'))
    expect(items.length).toBeGreaterThan(0)
    expect(JSON.stringify(items)).toMatch(/bitim/i)
    expect(JSON.stringify(items.map((item) => toEntityCatalogItem(item, 'lead')))).not.toMatch(/bitim/i)
    expect(toEntityCatalogItem(items[0], 'deal')).toBe(items[0])
  })
})

describe('automation template tokens', () => {
  it.each(['deal', 'lead'] as const)('only lists tokens the server renders (%s)', (entityType) => {
    for (const { token } of getAutomationTemplateTokens(entityType)) {
      const rendered = renderTemplateWithVars(token, null, filledVars)
      // deal.id kontekstdan (DealContext) olinadi — vars bilan emas, shuning uchun alohida tekshiramiz
      if (token === '{{deal.id}}') {
        expect(
          renderTemplateWithVars(token, { id: 'deal-1', workspaceId: 'w', pipelineId: 'p', stageId: 's', ownerId: null, contactId: null } as never, filledVars)
        ).toBe('deal-1')
        continue
      }
      expect(rendered, token).not.toBe('')
      expect(rendered, token).not.toContain('{{')
    }
  })

  it('does not offer deal tokens in lead context', () => {
    const leadTokens = getAutomationTemplateTokens('lead').map((item) => item.token)
    expect(leadTokens.some((token) => token.startsWith('{{deal.'))).toBe(false)
  })

  it('maps text fields that support tokens', () => {
    expect(getPrimaryTemplateField('send_sms')?.key).toBe('body')
    expect(getPrimaryTemplateField('send_notification')?.key).toBe('message')
    expect(getPrimaryTemplateField('add_timeline_comment')?.key).toBe('comment')
    expect(getPrimaryTemplateField('send_webhook')).toBeNull()
    expect(getPrimaryTemplateField(undefined)).toBeNull()
  })

  it('appends tokens with a separating space', () => {
    expect(appendTemplateToken('', '{{contact.name}}')).toBe('{{contact.name}}')
    expect(appendTemplateToken('Salom', '{{contact.name}}')).toBe('Salom {{contact.name}}')
    expect(appendTemplateToken('Salom ', '{{contact.name}}')).toBe('Salom {{contact.name}}')
  })
})
