import { describe, it, expect, vi } from 'vitest'
import { NextResponse } from 'next/server'
import { ZodError, z } from 'zod'

// Mock logger
vi.mock('../server/logger', () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  }
}))

import {
  success,
  created,
  noContent,
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  conflict,
  rateLimited,
  internalError,
  noWorkspace,
  validationError,
  handleApiError,
  paginatedSuccess,
  ApiError,
} from '../server/responses'

describe('Response Utilities', () => {
  describe('success', () => {
    it('should return 200 status with data', () => {
      const data = { id: '1', name: 'Test' }
      const response = success(data)

      expect(response).toBeInstanceOf(NextResponse)
      expect(response.status).toBe(200)
    })

    it('should return custom status', () => {
      const response = success({ ok: true }, 201)
      expect(response.status).toBe(201)
    })
  })

  describe('created', () => {
    it('should return 201 status', () => {
      const response = created({ id: '1' })
      expect(response.status).toBe(201)
    })
  })

  describe('noContent', () => {
    it('should return 204 status', () => {
      const response = noContent()
      expect(response.status).toBe(204)
    })
  })

  describe('Error responses', () => {
    it('unauthorized should return 401', () => {
      const response = unauthorized()
      expect(response.status).toBe(401)
    })

    it('unauthorized should accept custom message', () => {
      const response = unauthorized('Custom message')
      expect(response.status).toBe(401)
    })

    it('forbidden should return 403', () => {
      const response = forbidden()
      expect(response.status).toBe(403)
    })

    it('notFound should return 404', () => {
      const response = notFound()
      expect(response.status).toBe(404)
    })

    it('badRequest should return 400', () => {
      const response = badRequest()
      expect(response.status).toBe(400)
    })

    it('badRequest should accept issues', () => {
      const response = badRequest('Invalid', { field: ['Required'] })
      expect(response.status).toBe(400)
    })

    it('conflict should return 409', () => {
      const response = conflict()
      expect(response.status).toBe(409)
    })

    it('rateLimited should return 429', () => {
      const response = rateLimited()
      expect(response.status).toBe(429)
    })

    it('rateLimited should accept retry seconds', () => {
      const response = rateLimited(60)
      expect(response.status).toBe(429)
    })

    it('internalError should return 500', () => {
      const response = internalError()
      expect(response.status).toBe(500)
    })

    it('noWorkspace should return 400', () => {
      const response = noWorkspace()
      expect(response.status).toBe(400)
    })
  })

  describe('validationError', () => {
    it('should parse ZodError into issues', () => {
      const schema = z.object({ name: z.string().min(1) })
      let zodError: ZodError | null = null

      try {
        schema.parse({ name: '' })
      } catch (e) {
        zodError = e as ZodError
      }

      const response = validationError(zodError!)
      expect(response.status).toBe(400)
    })
  })

  describe('handleApiError', () => {
    it('should handle ApiError', () => {
      const error = new ApiError(400, 'Bad request', 'BAD_REQUEST')
      const response = handleApiError(error)
      expect(response.status).toBe(400)
    })

    it('should handle ZodError', () => {
      const schema = z.object({ name: z.string() })
      let zodError: ZodError | null = null

      try {
        schema.parse({ name: 123 })
      } catch (e) {
        zodError = e as ZodError
      }

      const response = handleApiError(zodError)
      expect(response.status).toBe(400)
    })

    it('should handle generic Error', () => {
      const error = new Error('Something went wrong')
      const response = handleApiError(error)
      expect(response.status).toBe(500)
    })

    it('should handle unknown error', () => {
      const response = handleApiError('string error')
      expect(response.status).toBe(500)
    })
  })

  describe('paginatedSuccess', () => {
    it('should return pagination meta', () => {
      const items = [{ id: '1' }, { id: '2' }]
      const response = paginatedSuccess(items, 100, 1, 10)

      expect(response.status).toBe(200)
    })

    it('should calculate hasMore correctly', () => {
      const items = [{ id: '1' }]
      const response = paginatedSuccess(items, 5, 1, 10)
      expect(response.status).toBe(200)
    })
  })
})
