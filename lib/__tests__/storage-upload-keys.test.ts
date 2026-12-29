import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { sendMock, putInputs } = vi.hoisted(() => ({
  sendMock: vi.fn(async () => ({})),
  putInputs: [] as Array<Record<string, unknown>>,
}))

vi.mock('@aws-sdk/client-s3', () => {
  class S3Client {
    send = sendMock
  }
  class PutObjectCommand {
    constructor(input: Record<string, unknown>) {
      putInputs.push(input)
    }
  }
  class DeleteObjectCommand {}
  class GetObjectCommand {}
  return { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand }
})
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: vi.fn() }))

import {
  buildContentDisposition,
  generateUnguessableStorageSegment,
  uploadFile,
} from '@/lib/server/storage'

describe('upload object keys and metadata', () => {
  beforeEach(() => {
    putInputs.length = 0
    vi.stubEnv('R2_BUCKET_NAME', 'bucket')
    vi.stubEnv('R2_PUBLIC_DOMAIN', 'https://cdn.crmfy.test')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('generates 128-bit random, non-repeating key segments', () => {
    const segments = new Set(Array.from({ length: 50 }, () => generateUnguessableStorageSegment()))
    expect(segments.size).toBe(50)
    for (const segment of segments) {
      expect(segment).toMatch(/^[a-f0-9]{32}$/)
    }
  })

  it('stores the original file name only as Content-Disposition / metadata', async () => {
    const url = await uploadFile(Buffer.from('x'), 'uploads/ws/abc/passport.pdf', 'application/pdf', {
      originalFileName: 'Pasport nusxa (Ali).pdf',
    })

    expect(url).toBe('https://cdn.crmfy.test/uploads/ws/abc/passport.pdf')
    const input = putInputs[0]
    expect(input?.Key).toBe('uploads/ws/abc/passport.pdf')
    expect(String(input?.ContentDisposition)).toContain('inline;')
    expect(String(input?.ContentDisposition)).toContain("filename*=UTF-8''Pasport%20nusxa%20%28Ali%29.pdf")
    expect(input?.Metadata).toEqual({ 'original-filename': encodeURIComponent('Pasport nusxa (Ali).pdf') })
  })

  it('keeps the legacy 3-argument call shape without extra headers', async () => {
    await uploadFile(Buffer.from('x'), 'media/ws/a.png', 'image/png')
    expect(putInputs[0]?.ContentDisposition).toBeUndefined()
    expect(putInputs[0]?.Metadata).toBeUndefined()
  })

  it('builds a header-safe Content-Disposition for non-ASCII and quote characters', () => {
    const header = buildContentDisposition('Shartnoma "No1"\r\nX-Evil: 1 — ўзбек.pdf')
    expect(header).not.toMatch(/[\r\n]/)
    expect(header).toMatch(/^inline; filename="[\x20-\x7E]+"; filename\*=UTF-8''/)
    expect(header).not.toContain('"No1"')
  })
})
