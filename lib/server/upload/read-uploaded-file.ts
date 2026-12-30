const DEFAULT_UPLOAD_READ_TIMEOUT_MS = 15_000

interface ReadUploadedFileOptions {
  maxBytes?: number
  timeoutMs?: number
}

interface ReadResult<T> {
  done: boolean
  value?: T
}

function createReadTimeoutError(timeoutMs: number): Error {
  return new Error(`UPLOAD_FILE_READ_TIMEOUT:${timeoutMs}`)
}

async function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number
): Promise<ReadResult<Uint8Array>> {
  let timeoutHandle: ReturnType<typeof setTimeout> | null = null

  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          void reader.cancel(createReadTimeoutError(timeoutMs))
          reject(createReadTimeoutError(timeoutMs))
        }, timeoutMs)
      }),
    ])
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle)
    }
  }
}

export async function readUploadedFileToBuffer(
  file: Blob,
  options: ReadUploadedFileOptions = {}
): Promise<Buffer> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_UPLOAD_READ_TIMEOUT_MS
  const maxBytes = options.maxBytes
  const reader = file.stream().getReader()
  const chunks: Buffer[] = []
  let totalBytes = 0

  try {
    while (true) {
      const result = await readChunkWithTimeout(reader, timeoutMs)
      if (result.done) {
        break
      }

      const value = result.value
      if (!value || value.byteLength === 0) {
        continue
      }

      totalBytes += value.byteLength
      if (typeof maxBytes === "number" && totalBytes > maxBytes) {
        throw new Error("UPLOAD_FILE_TOO_LARGE_WHILE_READING")
      }

      chunks.push(Buffer.from(value))
    }
  } finally {
    reader.releaseLock()
  }

  return Buffer.concat(chunks, totalBytes)
}
