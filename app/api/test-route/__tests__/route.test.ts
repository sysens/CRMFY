import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET, POST } from '../route'

describe('Test Route API', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('GET method', () => {
    it('should return 200 in non-production', async () => {
      const originalEnv = process.env
      process.env = {
        ...originalEnv,
        NODE_ENV: 'test',
      }

      const result = await GET()

      expect(result).toBeInstanceOf(Response)
      expect(result.status).toBe(200)

      const data = await result.json()
      expect(data.message).toBe('Test route works!')
      expect(data.timestamp).toBeDefined()
      expect(typeof data.timestamp).toBe('string')

      process.env = originalEnv
    })

    it('should return 404 in production', async () => {
      const originalEnv = process.env
      process.env = {
        ...originalEnv,
        NODE_ENV: 'production',
      }

      const result = await GET()

      expect(result).toBeInstanceOf(Response)
      expect(result.status).toBe(404)

      const data = await result.json()
      expect(data.error).toBe('Not found')

      process.env = originalEnv
    })

    it('should generate valid ISO timestamp', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'test' }
      const beforeCall = new Date()
      const result = await GET()

      const data = await result.json()
      const afterCall = new Date()
      const responseTime = new Date(data.timestamp)

      expect(responseTime).toBeInstanceOf(Date)
      expect(isNaN(responseTime.getTime())).toBe(false) // Valid date

      // Timestamp should be between before and after the call
      expect(responseTime.getTime()).toBeGreaterThanOrEqual(beforeCall.getTime() - 1000)
      expect(responseTime.getTime()).toBeLessThanOrEqual(afterCall.getTime() + 1000)
      process.env = originalEnv
    })
  })

  describe('POST method', () => {
    it('should return 200 in non-production', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'test' }
      const result = await POST()

      expect(result).toBeInstanceOf(Response)
      expect(result.status).toBe(200)

      const data = await result.json()
      expect(data.message).toBe('POST method works!')
      expect(data.timestamp).toBeDefined()
      expect(typeof data.timestamp).toBe('string')
      process.env = originalEnv
    })

    it('should return 404 in production', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'production' }
      const result = await POST()
      expect(result.status).toBe(404)
      const data = await result.json()
      expect(data.error).toBe('Not found')
      process.env = originalEnv
    })

    it('should generate valid ISO timestamp for POST', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'test' }
      const beforeCall = new Date()
      const result = await POST()

      const data = await result.json()
      const afterCall = new Date()
      const responseTime = new Date(data.timestamp)

      expect(responseTime).toBeInstanceOf(Date)
      expect(isNaN(responseTime.getTime())).toBe(false)

      expect(responseTime.getTime()).toBeGreaterThanOrEqual(beforeCall.getTime() - 1000)
      expect(responseTime.getTime()).toBeLessThanOrEqual(afterCall.getTime() + 1000)
      process.env = originalEnv
    })
  })

  describe('Response structure', () => {
    it('should return proper JSON response format', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'test' }
      const result = await GET()

      expect(result.headers.get('content-type')).toContain('application/json')

      const data = await result.json()
      expect(data).toHaveProperty('message')
      expect(data).toHaveProperty('timestamp')
      expect(typeof data.message).toBe('string')
      expect(typeof data.timestamp).toBe('string')
      process.env = originalEnv
    })

    it('should return error payload in production', async () => {
      const originalEnv = process.env
      process.env = { ...originalEnv, NODE_ENV: 'production' }
      const result = await GET()
      expect(result.status).toBe(404)
      const data = await result.json()
      expect(data.error).toBe('Not found')
      process.env = originalEnv
    })
  })
})
