import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { sendMock, clientConfigs, getSignedUrlMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  clientConfigs: [] as unknown[],
  getSignedUrlMock: vi.fn(),
}))

vi.mock('@aws-sdk/client-s3', () => {
  class S3Client {
    send = sendMock
    constructor(config: unknown) {
      clientConfigs.push(config)
    }
  }
  class Command {
    constructor(readonly input: unknown) {}
  }
  class PutObjectCommand extends Command {}
  class DeleteObjectCommand extends Command {}
  class GetObjectCommand extends Command {}
  return { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand }
})
vi.mock('@aws-sdk/s3-request-presigner', () => ({ getSignedUrl: getSignedUrlMock }))
vi.mock('@/lib/server/logger', () => ({ logger: { warn: vi.fn() } }))

const CDN = 'https://cdn.crmfy.test'

// S3 klient modul ichida keshlanadi, shuning uchun har bir test yangi nusxa oladi.
async function loadStorage() {
  vi.resetModules()
  return import('@/lib/server/storage')
}

beforeEach(() => {
  vi.resetAllMocks()
  clientConfigs.length = 0
  sendMock.mockResolvedValue({})
  vi.stubEnv('R2_ACCOUNT_ID', 'test-account')
  vi.stubEnv('R2_ACCESS_KEY_ID', 'test-key')
  vi.stubEnv('R2_SECRET_ACCESS_KEY', 'test-secret')
  vi.stubEnv('R2_BUCKET_NAME', 'test-bucket')
  vi.stubEnv('R2_PUBLIC_DOMAIN', `${CDN}/`)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('public file urls', () => {
  it('returns the bare key when no public domain is configured', async () => {
    const { getPublicFileUrl, normalizePublicFileUrl } = await loadStorage()
    expect(getPublicFileUrl('uploads/ws-1/a.pdf')).toBe(`${CDN}/uploads/ws-1/a.pdf`)

    vi.stubEnv('R2_PUBLIC_DOMAIN', undefined)
    expect(getPublicFileUrl('uploads/ws-1/a.pdf')).toBe('uploads/ws-1/a.pdf')
    expect(normalizePublicFileUrl(' https://pub-test.r2.dev/a.pdf ')).toBe('https://pub-test.r2.dev/a.pdf')
  })

  it.each([
    { input: null, expected: null },
    { input: undefined, expected: null },
    { input: '   ', expected: null },
    { input: '//uploads/ws-1/a.pdf', expected: `${CDN}/uploads/ws-1/a.pdf` },
    { input: `${CDN}/uploads/ws-1/a.pdf`, expected: `${CDN}/uploads/ws-1/a.pdf` },
    { input: 'https://pub-test.r2.dev/uploads/ws-1/a.pdf?x=1', expected: `${CDN}/uploads/ws-1/a.pdf` },
    { input: 'https://files.example.com/a.pdf', expected: 'https://files.example.com/a.pdf' },
    { input: 'https://pub.r2.dev.example.com/a.pdf', expected: 'https://pub.r2.dev.example.com/a.pdf' },
    { input: 'https://test-r2.dev/a.pdf', expected: 'https://test-r2.dev/a.pdf' },
    { input: 'https://[broken', expected: 'https://[broken' },
  ])('normalizes $input to $expected', async ({ input, expected }) => {
    const { normalizePublicFileUrl } = await loadStorage()
    expect(normalizePublicFileUrl(input)).toBe(expected)
  })
})

describe('resolveStoredObjectKey', () => {
  it('rejects an empty key', async () => {
    const { resolveStoredObjectKey } = await loadStorage()
    expect(() => resolveStoredObjectKey('  ')).toThrow('Storage key is required')
  })

  it.each([
    { name: 'the configured domain', domain: CDN, input: ` ${CDN}/uploads/ws-1/a.pdf `, expected: 'uploads/ws-1/a.pdf' },
    { name: 'another domain', domain: CDN, input: 'https://pub-test.r2.dev/uploads/ws-1/a.pdf', expected: 'uploads/ws-1/a.pdf' },
    { name: 'a url without a configured domain', domain: undefined, input: `${CDN}/uploads/ws-1/a.pdf`, expected: 'uploads/ws-1/a.pdf' },
  ])('extracts the key from $name', async ({ domain, input, expected }) => {
    vi.stubEnv('R2_PUBLIC_DOMAIN', domain)
    const { resolveStoredObjectKey } = await loadStorage()
    expect(resolveStoredObjectKey(input)).toBe(expected)
  })
})

describe('canReadStorageKey', () => {
  it.each([
    { key: 'uploads/ws-1/a.pdf', allowed: true },
    { key: '/avatars/ws-1/a.png', allowed: true },
    { key: 'uploads/public/a.pdf', allowed: true },
    { key: 'ws-1/telegram/avatars/profile_1.jpg', allowed: true },
    { key: 'email/ws-1/1-a.pdf', allowed: true },
    { key: 'sip-recordings/ws-1/a.mp3', allowed: true },
    { key: 'utel-recordings/ws-1/a.mp3', allowed: true },
    { key: 'telegram-recordings/ws-1/a.ogg', allowed: true },
    { key: 'telegram-recordings/ws-2/a.ogg', allowed: false },
    { key: 'ws-10/telegram/photo_1.jpg', allowed: false },
    { key: 'utel-recordings/ws-2/a.mp3', allowed: false },
    { key: 'uploads/ws-2/a.pdf', allowed: false },
    { key: 'uploads/ws-10/a.pdf', allowed: false },
    { key: 'avatars/ws-10/a.png', allowed: false },
    { key: 'avatars/public/a.png', allowed: false },
    { key: 'backups/ws-1/a.pdf', allowed: false },
    { key: 'uploads/ws-1/../ws-2/a.pdf', allowed: false },
    { key: 'uploads/ws-1/./a.pdf', allowed: false },
    { key: 'uploads/ws-1/..\\ws-2\\a.pdf', allowed: false },
    { key: 'uploads/ws-1/a.pdf\u0000.png', allowed: false },
    { key: 'uploads/ws-1/a..b.pdf', allowed: true },
  ])('workspace ws-1 reading $key -> $allowed', async ({ key, allowed }) => {
    const { canReadStorageKey } = await loadStorage()
    expect(canReadStorageKey(key, 'ws-1')).toBe(allowed)
  })
})

describe('downloadFile', () => {
  it('reads the object by key from the configured bucket', async () => {
    sendMock.mockResolvedValue({ Body: { transformToByteArray: async () => new Uint8Array([1, 2, 3]) } })
    const { downloadFile } = await loadStorage()

    expect(await downloadFile(`${CDN}/uploads/ws-1/a.pdf`)).toEqual(Buffer.from([1, 2, 3]))
    expect(sendMock.mock.calls[0]?.[0]).toHaveProperty('input', { Bucket: 'test-bucket', Key: 'uploads/ws-1/a.pdf' })
  })

  it('joins the chunks of a web stream body', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]))
        controller.enqueue(new Uint8Array([3]))
        controller.close()
      },
    })
    sendMock.mockResolvedValue({ Body: { transformToWebStream: () => body } })
    const { downloadFile } = await loadStorage()

    expect(await downloadFile('uploads/ws-1/a.pdf')).toEqual(Buffer.from([1, 2, 3]))
  })

  it.each([
    { name: 'an object without a body', response: {}, message: 'Stored file not found: uploads/ws-1/a.pdf' },
    { name: 'an unknown body type', response: { Body: {} }, message: 'Unsupported storage response body' },
  ])('fails on $name', async ({ response, message }) => {
    sendMock.mockResolvedValue(response)
    const { downloadFile } = await loadStorage()
    await expect(downloadFile('uploads/ws-1/a.pdf')).rejects.toThrow(message)
  })
})

describe('retries', () => {
  it('waits 1 s and then 2 s before the third attempt succeeds', async () => {
    vi.useFakeTimers()
    sendMock.mockRejectedValueOnce(new Error('first')).mockRejectedValueOnce(new Error('second'))
    const { uploadFile } = await loadStorage()

    const pending = uploadFile(Buffer.from('x'), 'uploads/ws-1/a.pdf', 'application/pdf')
    await vi.advanceTimersByTimeAsync(999)
    expect(sendMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sendMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1999)
    expect(sendMock).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)

    expect(await pending).toBe(`${CDN}/uploads/ws-1/a.pdf`)
    expect(sendMock).toHaveBeenCalledTimes(3)
  })

  it('gives up after three attempts with the last error', async () => {
    vi.useFakeTimers()
    for (const message of ['first', 'second', 'third']) sendMock.mockRejectedValueOnce(new Error(message))
    const { deleteFile } = await loadStorage()

    const outcome = expect(deleteFile('uploads/ws-1/a.pdf')).rejects.toThrow('third')
    await vi.runAllTimersAsync()
    await outcome
    expect(sendMock).toHaveBeenCalledTimes(3)
  })

  it.each([
    { status: 403, attempts: 1 },
    { status: 404, attempts: 1 },
    { status: 408, attempts: 3 },
    { status: 429, attempts: 3 },
    { status: 503, attempts: 3 },
  ])('tries $attempts time(s) when storage answers $status', async ({ status, attempts }) => {
    vi.useFakeTimers()
    const error = Object.assign(new Error('storage'), { $metadata: { httpStatusCode: status } })
    sendMock.mockRejectedValue(error)
    const { downloadFile } = await loadStorage()

    const outcome = expect(downloadFile('uploads/ws-1/a.pdf')).rejects.toBe(error)
    await vi.runAllTimersAsync()
    await outcome
    expect(sendMock).toHaveBeenCalledTimes(attempts)
  })
})

describe('uploadFile, deleteFile and getPresignedUrl', () => {
  it('sends an attachment with its original name and skips a blank one', async () => {
    const { uploadFile } = await loadStorage()
    const file = Buffer.from('x')
    await uploadFile(file, 'uploads/ws-1/a.pdf', 'application/pdf', {
      originalFileName: ' hisobot.pdf ',
      dispositionType: 'attachment',
    })
    await uploadFile(file, 'uploads/ws-1/b.pdf', 'application/pdf', { originalFileName: '   ' })

    expect(sendMock.mock.calls.map(([command]) => command.input)).toEqual([
      {
        Bucket: 'test-bucket',
        Key: 'uploads/ws-1/a.pdf',
        Body: file,
        ContentType: 'application/pdf',
        ContentDisposition: `attachment; filename="hisobot.pdf"; filename*=UTF-8''hisobot.pdf`,
        Metadata: { 'original-filename': 'hisobot.pdf' },
      },
      { Bucket: 'test-bucket', Key: 'uploads/ws-1/b.pdf', Body: file, ContentType: 'application/pdf' },
    ])
  })

  it.each([
    { name: 'a blank name', input: ' ', expected: `inline; filename="file"; filename*=UTF-8''%20` },
    { name: 'an emoji cut in half by the length limit', input: `${'a'.repeat(254)}😀`, expected: `inline; filename="${'a'.repeat(254)}_"; filename*=UTF-8''${'a'.repeat(254)}%EF%BF%BD` },
    { name: 'line breaks', input: 'a\r\nb.pdf', expected: `inline; filename="a  b.pdf"; filename*=UTF-8''a%20%20b.pdf` },
  ])('builds a safe header from $name', async ({ input, expected }) => {
    const { buildContentDisposition } = await loadStorage()
    expect(buildContentDisposition(input)).toBe(expected)
  })

  it('deletes exactly the requested object', async () => {
    const { deleteFile } = await loadStorage()
    await deleteFile('uploads/ws-1/a.pdf')
    expect(sendMock.mock.calls.map(([command]) => [command.constructor.name, command.input])).toEqual([
      ['DeleteObjectCommand', { Bucket: 'test-bucket', Key: 'uploads/ws-1/a.pdf' }],
    ])
  })

  it.each([
    { name: 'one hour by default', args: [] as [], expiresIn: 3600 },
    { name: 'the requested lifetime', args: [60] as [number], expiresIn: 60 },
  ])('signs a read-only url for $name', async ({ args, expiresIn }) => {
    getSignedUrlMock.mockResolvedValue('https://signed.example.com/a')
    const { getPresignedUrl } = await loadStorage()

    expect(await getPresignedUrl('uploads/ws-1/a.pdf', ...args)).toBe('https://signed.example.com/a')
    const [, command, options] = getSignedUrlMock.mock.calls[0] ?? []
    expect(command.constructor.name).toBe('GetObjectCommand')
    expect(command.input).toEqual({ Bucket: 'test-bucket', Key: 'uploads/ws-1/a.pdf' })
    expect(options).toEqual({ expiresIn })
  })

  it('refuses every operation when the bucket is not configured', async () => {
    vi.stubEnv('R2_BUCKET_NAME', undefined)
    const { deleteFile, downloadFile, getPresignedUrl, uploadFile } = await loadStorage()
    const key = 'uploads/ws-1/a.pdf'

    for (const operation of [
      () => uploadFile(Buffer.from('x'), key, 'application/pdf'),
      () => downloadFile(key),
      () => deleteFile(key),
      () => getPresignedUrl(key),
    ]) {
      await expect(operation()).rejects.toThrow('R2_BUCKET_NAME is not defined')
    }
    expect(clientConfigs).toEqual([])
  })
})

describe('S3 client', () => {
  it.each([
    { name: 'configured credentials', keyId: 'test-key', secret: 'test-secret' },
    { name: 'missing credentials', keyId: undefined, secret: undefined },
  ])('is created once for the R2 account with $name', async ({ keyId, secret }) => {
    vi.stubEnv('R2_ACCESS_KEY_ID', keyId)
    vi.stubEnv('R2_SECRET_ACCESS_KEY', secret)
    const { deleteFile } = await loadStorage()
    await deleteFile('a')
    await deleteFile('b')

    expect(clientConfigs).toEqual([
      {
        region: 'auto',
        // R2 yangi SDK'ning majburiy CRC32 checksum'ini kutmaydi.
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        endpoint: 'https://test-account.r2.cloudflarestorage.com',
        credentials: { accessKeyId: keyId ?? '', secretAccessKey: secret ?? '' },
      },
    ])
  })
})
