import { describe, it, expect } from 'vitest'
import {
  LEAD_STATUS,
  LEAD_STATUS_LABELS,
  LEAD_STATUS_COLORS,
  DEAL_STATUS,
  DEAL_STATUS_LABELS,
  DEAL_STATUS_COLORS,
  TASK_TYPE,
  TASK_TYPE_LABELS,
  TASK_TYPE_ICONS,
  TASK_PRIORITY,
  TASK_PRIORITY_LABELS,
  TASK_PRIORITY_COLORS,
  CONVERSATION_STATUS,
  CONVERSATION_STATUS_LABELS,
  MESSAGE_DIRECTION,
  CHANNEL_PROVIDER,
  CHANNEL_PROVIDER_LABELS,
  CHANNEL_PROVIDER_COLORS,
  USER_ROLE,
  USER_ROLE_LABELS,
  APPLICATION_STATUS,
  APPLICATION_STATUS_LABELS,
  APPLICATION_STATUS_COLORS,
  VISA_STATUS,
  VISA_STATUS_LABELS,
  PAGINATION,
  CACHE_TTL,
  FILE_SIZE_LIMITS,
  ALLOWED_FILE_TYPES,
  DEAL_PRIORITY,
  DEAL_PRIORITY_LABELS,
  DEAL_PRIORITY_COLORS,
  CONTACT_STATUS,
  CONTACT_STATUS_LABELS,
  AUDIT_ACTIONS,
  SLA_STATUS,
  SLA_STATUS_COLORS,
  HTTP_STATUS,
  ERROR_CODES,
  type LeadStatus,
  type DealStatus,
  type TaskType,
  type TaskPriority,
  type ConversationStatus,
  type MessageDirection,
  type ChannelProvider,
  type UserRole,
  type ApplicationStatus,
  type VisaStatus,
  type DealPriority,
  type ContactStatus,
  type AuditAction,
  type SlaStatus,
  type ErrorCode,
} from '../constants'

describe('Constants', () => {
  describe('LEAD_STATUS', () => {
    it('should have correct status values', () => {
      expect(LEAD_STATUS.NEW).toBe('NEW')
      expect(LEAD_STATUS.CONTACTED).toBe('CONTACTED')
      expect(LEAD_STATUS.QUALIFIED).toBe('QUALIFIED')
      expect(LEAD_STATUS.UNQUALIFIED).toBe('UNQUALIFIED')
      expect(LEAD_STATUS.CONVERTED).toBe('CONVERTED')
      expect(LEAD_STATUS.JUNK).toBe('JUNK')
    })

    it('should have corresponding labels', () => {
      Object.values(LEAD_STATUS).forEach(status => {
        expect(LEAD_STATUS_LABELS[status as LeadStatus]).toBeDefined()
        expect(typeof LEAD_STATUS_LABELS[status as LeadStatus]).toBe('string')
      })
    })

    it('should have corresponding colors', () => {
      Object.values(LEAD_STATUS).forEach(status => {
        expect(LEAD_STATUS_COLORS[status as LeadStatus]).toBeDefined()
        expect(typeof LEAD_STATUS_COLORS[status as LeadStatus]).toBe('string')
      })
    })
  })

  describe('DEAL_STATUS', () => {
    it('should have correct status values', () => {
      expect(DEAL_STATUS.OPEN).toBe('open')
      expect(DEAL_STATUS.WON).toBe('won')
      expect(DEAL_STATUS.LOST).toBe('lost')
    })

    it('should have corresponding labels and colors', () => {
      Object.values(DEAL_STATUS).forEach(status => {
        expect(DEAL_STATUS_LABELS[status as DealStatus]).toBeDefined()
        expect(DEAL_STATUS_COLORS[status as DealStatus]).toBeDefined()
      })
    })
  })

  describe('TASK_TYPE', () => {
    it('should have correct task types', () => {
      expect(TASK_TYPE.CALL).toBe('call')
      expect(TASK_TYPE.EMAIL).toBe('email')
      expect(TASK_TYPE.MEETING).toBe('meeting')
      expect(TASK_TYPE.TODO).toBe('todo')
      expect(TASK_TYPE.FOLLOW_UP).toBe('follow_up')
      expect(TASK_TYPE.REMINDER).toBe('reminder')
    })

    it('should have corresponding labels and icons', () => {
      Object.values(TASK_TYPE).forEach(type => {
        expect(TASK_TYPE_LABELS[type as TaskType]).toBeDefined()
        expect(TASK_TYPE_ICONS[type as TaskType]).toBeDefined()
      })
    })
  })

  describe('TASK_PRIORITY', () => {
    it('should have correct priority values', () => {
      expect(TASK_PRIORITY.LOW).toBe('low')
      expect(TASK_PRIORITY.MEDIUM).toBe('medium')
      expect(TASK_PRIORITY.HIGH).toBe('high')
      expect(TASK_PRIORITY.URGENT).toBe('urgent')
    })

    it('should have corresponding labels and colors', () => {
      Object.values(TASK_PRIORITY).forEach(priority => {
        expect(TASK_PRIORITY_LABELS[priority as TaskPriority]).toBeDefined()
        expect(TASK_PRIORITY_COLORS[priority as TaskPriority]).toBeDefined()
      })
    })
  })

  describe('CONVERSATION_STATUS', () => {
    it('should have correct conversation statuses', () => {
      expect(CONVERSATION_STATUS.OPEN).toBe('open')
      expect(CONVERSATION_STATUS.PENDING).toBe('pending')
      expect(CONVERSATION_STATUS.CLOSED).toBe('closed')
    })

    it('should have corresponding labels', () => {
      Object.values(CONVERSATION_STATUS).forEach(status => {
        expect(CONVERSATION_STATUS_LABELS[status as ConversationStatus]).toBeDefined()
      })
    })
  })

  describe('MESSAGE_DIRECTION', () => {
    it('should have correct message directions', () => {
      expect(MESSAGE_DIRECTION.INBOUND).toBe('inbound')
      expect(MESSAGE_DIRECTION.OUTBOUND).toBe('outbound')
    })
  })

  describe('CHANNEL_PROVIDER', () => {
    it('should have correct provider values', () => {
      expect(CHANNEL_PROVIDER.TELEGRAM).toBe('telegram')
      expect(CHANNEL_PROVIDER.WHATSAPP).toBe('whatsapp')
      expect(CHANNEL_PROVIDER.INSTAGRAM).toBe('instagram')
      expect(CHANNEL_PROVIDER.FACEBOOK).toBe('facebook')
      expect(CHANNEL_PROVIDER.TIKTOK).toBe('tiktok')
      expect(CHANNEL_PROVIDER.EMAIL).toBe('email')
    })

    it('should have corresponding labels and colors', () => {
      Object.values(CHANNEL_PROVIDER).forEach(provider => {
        expect(CHANNEL_PROVIDER_LABELS[provider as ChannelProvider]).toBeDefined()
        expect(CHANNEL_PROVIDER_COLORS[provider as ChannelProvider]).toBeDefined()
      })
    })
  })

  describe('USER_ROLE', () => {
    it('should have correct role values', () => {
      expect(USER_ROLE.OWNER).toBe('OWNER')
      expect(USER_ROLE.ADMIN).toBe('ADMIN')
      expect(USER_ROLE.MANAGER).toBe('MANAGER')
      expect(USER_ROLE.AGENT).toBe('AGENT')
    })

    it('should have corresponding labels', () => {
      Object.values(USER_ROLE).forEach(role => {
        expect(USER_ROLE_LABELS[role as UserRole]).toBeDefined()
      })
    })
  })

  describe('APPLICATION_STATUS', () => {
    it('should have correct application statuses', () => {
      expect(APPLICATION_STATUS.DRAFT).toBe('draft')
      expect(APPLICATION_STATUS.SUBMITTED).toBe('submitted')
      expect(APPLICATION_STATUS.UNDER_REVIEW).toBe('under_review')
      expect(APPLICATION_STATUS.DOCUMENTS_REQUIRED).toBe('documents_required')
      expect(APPLICATION_STATUS.ACCEPTED).toBe('accepted')
      expect(APPLICATION_STATUS.REJECTED).toBe('rejected')
      expect(APPLICATION_STATUS.ENROLLED).toBe('enrolled')
      expect(APPLICATION_STATUS.DEFERRED).toBe('deferred')
      expect(APPLICATION_STATUS.WITHDRAWN).toBe('withdrawn')
    })

    it('should have corresponding labels and colors', () => {
      Object.values(APPLICATION_STATUS).forEach(status => {
        expect(APPLICATION_STATUS_LABELS[status as ApplicationStatus]).toBeDefined()
        expect(APPLICATION_STATUS_COLORS[status as ApplicationStatus]).toBeDefined()
      })
    })
  })

  describe('VISA_STATUS', () => {
    it('should have correct visa statuses', () => {
      expect(VISA_STATUS.NOT_STARTED).toBe('not_started')
      expect(VISA_STATUS.DOCUMENTS_COLLECTING).toBe('documents_collecting')
      expect(VISA_STATUS.SUBMITTED).toBe('submitted')
      expect(VISA_STATUS.INTERVIEW_SCHEDULED).toBe('interview_scheduled')
      expect(VISA_STATUS.APPROVED).toBe('approved')
      expect(VISA_STATUS.REJECTED).toBe('rejected')
    })

    it('should have corresponding labels', () => {
      Object.values(VISA_STATUS).forEach(status => {
        expect(VISA_STATUS_LABELS[status as VisaStatus]).toBeDefined()
      })
    })
  })

  describe('PAGINATION', () => {
    it('should have correct pagination values', () => {
      expect(PAGINATION.DEFAULT_PAGE).toBe(1)
      expect(PAGINATION.DEFAULT_LIMIT).toBe(20)
      expect(PAGINATION.MAX_LIMIT).toBe(100)
    })
  })

  describe('CACHE_TTL', () => {
    it('should have correct cache TTL values', () => {
      expect(CACHE_TTL.SHORT).toBe(60)
      expect(CACHE_TTL.MEDIUM).toBe(300)
      expect(CACHE_TTL.LONG).toBe(3600)
      expect(CACHE_TTL.DAY).toBe(86400)
    })
  })

  describe('FILE_SIZE_LIMITS', () => {
    it('should have correct file size limits', () => {
      expect(FILE_SIZE_LIMITS.IMAGE).toBe(5 * 1024 * 1024) // 5MB
      expect(FILE_SIZE_LIMITS.DOCUMENT).toBe(10 * 1024 * 1024) // 10MB
      expect(FILE_SIZE_LIMITS.VIDEO).toBe(50 * 1024 * 1024) // 50MB
      expect(FILE_SIZE_LIMITS.MAX).toBe(100 * 1024 * 1024) // 100MB
    })
  })

  describe('ALLOWED_FILE_TYPES', () => {
    it('should have correct allowed file types', () => {
      expect(ALLOWED_FILE_TYPES.IMAGE).toContain('image/jpeg')
      expect(ALLOWED_FILE_TYPES.IMAGE).toContain('image/png')
      expect(ALLOWED_FILE_TYPES.DOCUMENT).toContain('application/pdf')
      expect(ALLOWED_FILE_TYPES.SPREADSHEET).toContain('application/vnd.ms-excel')
    })
  })

  describe('DEAL_PRIORITY', () => {
    it('should have correct deal priority values', () => {
      expect(DEAL_PRIORITY.LOW).toBe('low')
      expect(DEAL_PRIORITY.MEDIUM).toBe('medium')
      expect(DEAL_PRIORITY.HIGH).toBe('high')
    })

    it('should have corresponding labels and colors', () => {
      Object.values(DEAL_PRIORITY).forEach(priority => {
        expect(DEAL_PRIORITY_LABELS[priority as DealPriority]).toBeDefined()
        expect(DEAL_PRIORITY_COLORS[priority as DealPriority]).toBeDefined()
      })
    })
  })

  describe('CONTACT_STATUS', () => {
    it('should have correct contact statuses', () => {
      expect(CONTACT_STATUS.ACTIVE).toBe('active')
      expect(CONTACT_STATUS.INACTIVE).toBe('inactive')
      expect(CONTACT_STATUS.ARCHIVED).toBe('archived')
    })

    it('should have corresponding labels', () => {
      Object.values(CONTACT_STATUS).forEach(status => {
        expect(CONTACT_STATUS_LABELS[status as ContactStatus]).toBeDefined()
      })
    })
  })

  describe('AUDIT_ACTIONS', () => {
    it('should have correct audit actions', () => {
      expect(AUDIT_ACTIONS.CREATE).toBe('create')
      expect(AUDIT_ACTIONS.UPDATE).toBe('update')
      expect(AUDIT_ACTIONS.DELETE).toBe('delete')
      expect(AUDIT_ACTIONS.EXPORT).toBe('export')
      expect(AUDIT_ACTIONS.IMPORT).toBe('import')
      expect(AUDIT_ACTIONS.LOGIN).toBe('login')
      expect(AUDIT_ACTIONS.LOGOUT).toBe('logout')
      expect(AUDIT_ACTIONS.STAGE_CHANGE).toBe('stage_change')
      expect(AUDIT_ACTIONS.ASSIGN).toBe('assign')
      expect(AUDIT_ACTIONS.UNASSIGN).toBe('unassign')
    })
  })

  describe('SLA_STATUS', () => {
    it('should have correct SLA statuses', () => {
      expect(SLA_STATUS.OK).toBe('ok')
      expect(SLA_STATUS.WARNING).toBe('warning')
      expect(SLA_STATUS.BREACH).toBe('breach')
    })

    it('should have corresponding colors', () => {
      Object.values(SLA_STATUS).forEach(status => {
        expect(SLA_STATUS_COLORS[status as SlaStatus]).toBeDefined()
      })
    })
  })

  describe('HTTP_STATUS', () => {
    it('should have correct HTTP status codes', () => {
      expect(HTTP_STATUS.OK).toBe(200)
      expect(HTTP_STATUS.CREATED).toBe(201)
      expect(HTTP_STATUS.NO_CONTENT).toBe(204)
      expect(HTTP_STATUS.BAD_REQUEST).toBe(400)
      expect(HTTP_STATUS.UNAUTHORIZED).toBe(401)
      expect(HTTP_STATUS.FORBIDDEN).toBe(403)
      expect(HTTP_STATUS.NOT_FOUND).toBe(404)
      expect(HTTP_STATUS.CONFLICT).toBe(409)
      expect(HTTP_STATUS.TOO_MANY_REQUESTS).toBe(429)
      expect(HTTP_STATUS.INTERNAL_SERVER_ERROR).toBe(500)
      expect(HTTP_STATUS.SERVICE_UNAVAILABLE).toBe(503)
    })
  })

  describe('ERROR_CODES', () => {
    it('should have correct error codes', () => {
      expect(ERROR_CODES.UNAUTHORIZED).toBe('UNAUTHORIZED')
      expect(ERROR_CODES.FORBIDDEN).toBe('FORBIDDEN')
      expect(ERROR_CODES.NOT_FOUND).toBe('NOT_FOUND')
      expect(ERROR_CODES.BAD_REQUEST).toBe('BAD_REQUEST')
      expect(ERROR_CODES.CONFLICT).toBe('CONFLICT')
      expect(ERROR_CODES.RATE_LIMITED).toBe('RATE_LIMITED')
      expect(ERROR_CODES.INTERNAL_ERROR).toBe('INTERNAL_ERROR')
      expect(ERROR_CODES.VALIDATION_ERROR).toBe('VALIDATION_ERROR')
      expect(ERROR_CODES.DATABASE_ERROR).toBe('DATABASE_ERROR')
      expect(ERROR_CODES.NO_WORKSPACE).toBe('NO_WORKSPACE')
    })
  })

  describe('Type exports', () => {
    it('should export all types correctly', () => {
      // Type tests - these will fail at compile time if types are wrong
      const leadStatus: LeadStatus = LEAD_STATUS.NEW
      const dealStatus: DealStatus = DEAL_STATUS.OPEN
      const taskType: TaskType = TASK_TYPE.CALL
      const taskPriority: TaskPriority = TASK_PRIORITY.HIGH
      const conversationStatus: ConversationStatus = CONVERSATION_STATUS.OPEN
      const messageDirection: MessageDirection = MESSAGE_DIRECTION.INBOUND
      const channelProvider: ChannelProvider = CHANNEL_PROVIDER.TELEGRAM
      const userRole: UserRole = USER_ROLE.ADMIN
      const applicationStatus: ApplicationStatus = APPLICATION_STATUS.DRAFT
      const visaStatus: VisaStatus = VISA_STATUS.APPROVED
      const dealPriority: DealPriority = DEAL_PRIORITY.HIGH
      const contactStatus: ContactStatus = CONTACT_STATUS.ACTIVE
      const auditAction: AuditAction = AUDIT_ACTIONS.CREATE
      const slaStatus: SlaStatus = SLA_STATUS.OK
      const errorCode: ErrorCode = ERROR_CODES.BAD_REQUEST

      expect(leadStatus).toBeDefined()
      expect(dealStatus).toBeDefined()
      expect(taskType).toBeDefined()
      expect(taskPriority).toBeDefined()
      expect(conversationStatus).toBeDefined()
      expect(messageDirection).toBeDefined()
      expect(channelProvider).toBeDefined()
      expect(userRole).toBeDefined()
      expect(applicationStatus).toBeDefined()
      expect(visaStatus).toBeDefined()
      expect(dealPriority).toBeDefined()
      expect(contactStatus).toBeDefined()
      expect(auditAction).toBeDefined()
      expect(slaStatus).toBeDefined()
      expect(errorCode).toBeDefined()
    })
  })
})