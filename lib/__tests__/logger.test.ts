import { describe, it, expect, vi, beforeEach } from 'vitest'
import { logger, createChildLogger, logRequest, logDatabaseQuery, logExternalApiCall, logSecurityEvent, logBusinessEvent } from '../server/logger'

// Mock pino transport first
vi.mock('pino/transport', () => ({
  default: vi.fn(() => ({
    targets: [],
  })),
}))

// Mock pino and its transport to avoid actual logging during tests
vi.mock('pino', () => {
  const mockPino = Object.assign(
    vi.fn(() => ({
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      child: vi.fn(() => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        debug: vi.fn(),
      })),
    })),
    {
      transport: vi.fn(({ targets }) => ({
        targets,
      }))
    }
  )

  return {
    __esModule: true,
    default: mockPino,
  }
})

// Mock process.env for logger configuration
vi.mock('process', () => ({
  env: {
    NODE_ENV: 'test',
    LOG_LEVEL: 'debug',
  },
}))

describe('Logger', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('logger instance', () => {
    it('should export logger instance', () => {
      expect(logger).toBeDefined()
      expect(typeof logger.info).toBe('function')
      expect(typeof logger.warn).toBe('function')
      expect(typeof logger.error).toBe('function')
      expect(typeof logger.debug).toBe('function')
    })
  })

  describe('createChildLogger', () => {
    it('should create child logger with context', () => {
      const context = { userId: '123', workspaceId: '456' }
      const childLogger = createChildLogger(context)

      expect(childLogger).toBeDefined()
      expect(typeof childLogger.info).toBe('function')
    })
  })

  describe('logRequest', () => {
    it('should log HTTP request with all parameters', () => {
      const method = 'GET'
      const path = '/api/contacts'
      const statusCode = 200
      const durationMs = 150
      const userId = 'user-123'

      logRequest(method, path, statusCode, durationMs, userId)

      expect(logger.info).toHaveBeenCalledWith({
        type: 'http_request',
        method,
        path,
        statusCode,
        durationMs,
        userId,
      })
    })

    it('should log HTTP request without userId', () => {
      logRequest('POST', '/api/login', 401, 50)

      expect(logger.info).toHaveBeenCalledWith({
        type: 'http_request',
        method: 'POST',
        path: '/api/login',
        statusCode: 401,
        durationMs: 50,
        userId: undefined,
      })
    })
  })

  describe('logDatabaseQuery', () => {
    it('should log fast successful query as debug', () => {
      logDatabaseQuery('findMany', 'Contact', 50, true)

      expect(logger.debug).toHaveBeenCalledWith({
        type: 'db_query',
        operation: 'findMany',
        model: 'Contact',
        durationMs: 50,
        success: true,
        slow: false,
      })
    })

    it('should log slow query as warning', () => {
      logDatabaseQuery('create', 'Deal', 150, true)

      expect(logger.warn).toHaveBeenCalledWith({
        type: 'db_query',
        operation: 'create',
        model: 'Deal',
        durationMs: 150,
        success: true,
        slow: true,
      })
    })

    it('should log failed query', () => {
      logDatabaseQuery('update', 'Task', 75, false)

      expect(logger.debug).toHaveBeenCalledWith({
        type: 'db_query',
        operation: 'update',
        model: 'Task',
        durationMs: 75,
        success: false,
        slow: false,
      })
    })
  })

  describe('logExternalApiCall', () => {
    it('should log successful external API call', () => {
      logExternalApiCall('telegram', '/sendMessage', 200, 300, true)

      expect(logger.info).toHaveBeenCalledWith({
        type: 'external_api',
        service: 'telegram',
        endpoint: '/sendMessage',
        statusCode: 200,
        durationMs: 300,
        success: true,
      })
    })

    it('should log failed external API call', () => {
      logExternalApiCall('whatsapp', '/messages', 500, 5000, false)

      expect(logger.info).toHaveBeenCalledWith({
        type: 'external_api',
        service: 'whatsapp',
        endpoint: '/messages',
        statusCode: 500,
        durationMs: 5000,
        success: false,
      })
    })
  })

  describe('logSecurityEvent', () => {
    it('should log security event with all details', () => {
      const event = 'failed_login'
      const userId = 'user-123'
      const ip = '192.168.1.1'
      const details = { attempts: 3, userAgent: 'Chrome' }

      logSecurityEvent(event, userId, ip, details)

      expect(logger.warn).toHaveBeenCalledWith({
        type: 'security_event',
        event,
        userId,
        ip,
        attempts: 3,
        userAgent: 'Chrome',
      })
    })

    it('should log security event without userId and details', () => {
      logSecurityEvent('rate_limit_exceeded', undefined, '10.0.0.1')

      expect(logger.warn).toHaveBeenCalledWith({
        type: 'security_event',
        event: 'rate_limit_exceeded',
        userId: undefined,
        ip: '10.0.0.1',
      })
    })
  })

  describe('logBusinessEvent', () => {
    it('should log business event with all details', () => {
      const event = 'deal_created'
      const workspaceId = 'ws-123'
      const userId = 'user-456'
      const entityType = 'deal'
      const entityId = 'deal-789'
      const details = { value: 5000, currency: 'USD' }

      logBusinessEvent(event, workspaceId, userId, entityType, entityId, details)

      expect(logger.info).toHaveBeenCalledWith({
        type: 'business_event',
        event,
        workspaceId,
        userId,
        entityType,
        entityId,
        value: 5000,
        currency: 'USD',
      })
    })

    it('should log business event without additional details', () => {
      logBusinessEvent('contact_updated', 'ws-123', 'user-456', 'contact', 'contact-789')

      expect(logger.info).toHaveBeenCalledWith({
        type: 'business_event',
        event: 'contact_updated',
        workspaceId: 'ws-123',
        userId: 'user-456',
        entityType: 'contact',
        entityId: 'contact-789',
      })
    })
  })
})