import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

import { GET } from '../route'

const { findUnique } = vi.hoisted(() => ({
  findUnique: vi.fn(),
}))

const {
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
} = vi.hoisted(() => ({
  createWebformSubmissionCookieValue: vi.fn(() => 'cookie-value'),
  createWebformSubmissionToken: vi.fn(() => Promise.resolve('submission-token')),
  getWebformSubmissionCookieName: vi.fn((webformId: string) => `wf_submit_${webformId}`),
}))

vi.mock('@/lib/server/app-url', () => ({
  getAppUrlBase: vi.fn(() => 'http://localhost:3000'),
}))

vi.mock('@/lib/server/db', () => ({
  prisma: {
    webform: {
      findUnique,
    },
  },
}))

vi.mock('@/lib/server/webforms/turnstile', () => ({
  getTurnstileConfigError: vi.fn(() => null),
  getTurnstileSiteConfig: vi.fn(() => ({
    required: false,
    siteKey: null,
  })),
}))

vi.mock('@/lib/server/webforms/submission-token', () => ({
  createWebformSubmissionCookieValue,
  createWebformSubmissionToken,
  getWebformSubmissionCookieName,
}))

describe('GET /api/public/webforms/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns 404 for deleted webforms', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_1',
      name: 'Deleted',
      fieldsJson: [],
      enabled: true,
      deletedAt: new Date(),
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_1', {
      headers: { origin: 'http://localhost:3000' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_1' }) })
    expect(res.status).toBe(404)
  })

  it('returns sanitized webform payload for active webforms', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_2',
      name: 'Active form',
      fieldsJson: [{ key: 'name', label: 'Name', type: 'text', required: true }],
      enabled: true,
      deletedAt: null,
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_2', {
      headers: { origin: 'http://localhost:3000' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_2' }) })
    const data = await res.json()
    const setCookieHeader = res.headers.get('set-cookie')

    expect(res.status).toBe(200)
    expect(data.webform).toEqual({
      id: 'wf_2',
      name: 'Active form',
      fieldsJson: [{ key: 'name', label: 'Name', type: 'text', required: true }],
      enabled: true,
    })
    expect(typeof data.submissionToken).toBe('string')
    expect(setCookieHeader).toContain('wf_submit_wf_2=')
    expect(createWebformSubmissionCookieValue).toHaveBeenCalledTimes(1)
    expect(createWebformSubmissionToken).toHaveBeenCalledTimes(1)
  })

  it('rejects requests from external origins', async () => {
    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_3', {
      headers: { origin: 'https://evil.example' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_3' }) })

    expect(res.status).toBe(403)
    expect(findUnique).not.toHaveBeenCalled()
  })

  it('accepts same-origin requests resolved from referer', async () => {
    findUnique.mockResolvedValue({
      id: 'wf_4',
      name: 'Referer form',
      fieldsJson: [],
      enabled: true,
      deletedAt: null,
    })

    const req = new NextRequest('http://localhost:3000/api/public/webforms/wf_4', {
      headers: { referer: 'http://localhost:3000/webforms/wf_4' },
    })

    const res = await GET(req, { params: Promise.resolve({ id: 'wf_4' }) })

    expect(res.status).toBe(200)
  })
})
