import { describe, it, expect } from 'vitest'
import {
  jsonError,
  jsonSuccess,
  unauthorized,
  forbidden,
  notFound,
  badRequest,
  noWorkspace,
  requireWorkspace,
  handleApiError
} from '@/lib/server/responses'
import { ZodError } from 'zod'

describe('Response Helpers', () => {
  describe('jsonError', () => {
    it('should return error response with status', async () => {
      const response = jsonError('Test error', 400, 'BAD_REQUEST')
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.error).toBe('Test error')
      expect(data.code).toBe('BAD_REQUEST')
    })
  })

  describe('jsonSuccess', () => {
    it('should return success response with data', async () => {
      const testData = { id: '123', name: 'Test' }
      const response = jsonSuccess(testData)
      const data = await response.json()

      expect(response.status).toBe(200)
      expect(data).toEqual(testData)
    })

    it('should return success with custom status', async () => {
      const response = jsonSuccess({ created: true }, 201)
      expect(response.status).toBe(201)
    })
  })

  describe('unauthorized', () => {
    it('should return 401 status', async () => {
      const response = unauthorized()
      expect(response.status).toBe(401)
    })

    it('should accept custom message', async () => {
      // Inglizcha "unauthorized" matnlari ataylab o'zbekchaga almashadi (api-error-text)
      const response = unauthorized("Havola muddati tugagan")
      const data = await response.json()
      expect(data.error).toBe("Havola muddati tugagan")
    })
  })

  describe('forbidden', () => {
    it('should return 403 status', async () => {
      const response = forbidden()
      expect(response.status).toBe(403)
    })
  })

  describe('notFound', () => {
    it('should return 404 status', async () => {
      const response = notFound()
      expect(response.status).toBe(404)
    })
  })

  describe('badRequest', () => {
    it('should return 400 status with issues', async () => {
      const issues = { field: ['error'] }
      const response = badRequest('Validation failed', issues)
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.issues).toEqual(issues)
    })
  })

  describe('noWorkspace', () => {
    it('should return workspace error', async () => {
      const response = noWorkspace()
      const data = await response.json()

      expect(response.status).toBe(400)
      expect(data.code).toBe('NO_WORKSPACE')
    })
  })

  describe('requireWorkspace', () => {
    it('should return false for null auth', () => {
      expect(requireWorkspace(null)).toBe(false)
    })

    it('should return false when workspace is null', () => {
      const auth = { user: { id: '1' }, workspace: null } as never
      expect(requireWorkspace(auth)).toBe(false)
    })

    it('should return true when workspace exists', () => {
      const auth = {
        user: { id: '1' },
        workspace: { id: 'ws1', name: 'Test' }
      } as never
      expect(requireWorkspace(auth)).toBe(true)
    })
  })

  describe('handleApiError', () => {
    it('should handle ZodError', async () => {
      const zodError = new ZodError([
        { code: 'invalid_type', expected: 'string', received: 'number', path: ['name'], message: 'Expected string' }
      ])

      const response = handleApiError(zodError)
      expect(response.status).toBe(400)
    })

    it('should handle generic errors', async () => {
      const response = handleApiError(new Error('Test error'), 'test-context')
      expect(response.status).toBe(500)
    })
  })
})
