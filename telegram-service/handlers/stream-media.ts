import type { IncomingMessage, ServerResponse } from 'http'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'
import bigInt from 'big-integer'
import type { TelegramClient } from 'telegram'
import { activeClients } from '../state'
import { describeIncomingDocument } from '../utils/attachment'
import { connectClient } from '../utils/client-connection'
import { updateActivity } from '../utils/connection-manager'
import { toSafeError } from '../utils/error-handler'
import { MEDIA_CHUNK_SIZE, parseMediaLocation, type MediaLocation } from '../utils/media-location'

/** The part of the file a `Range` header asks for, or null for the whole file. */
function parseRange(header: string | undefined, size: number): { start: number; end: number } | null {
  const [, from, to] = header?.match(/^bytes=(\d*)-(\d*)$/) ?? []
  if (!from && !to) return null
  const start = from ? Number(from) : Math.max(size - Number(to), 0)
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1
  return start <= end ? { start, end } : null
}

async function* readBytes(client: TelegramClient, { location }: MediaLocation, start: number, end: number) {
  // Telegram only gives parts that begin at a multiple of their size.
  let position = start - (start % MEDIA_CHUNK_SIZE)
  for await (const chunk of client.iterDownload({
    file: location,
    offset: bigInt(position),
    requestSize: MEDIA_CHUNK_SIZE,
  })) {
    const bytes = chunk.subarray(Math.max(start - position, 0), end + 1 - position)
    position += chunk.length
    if (bytes.length > 0) yield bytes
    if (position > end) return
  }
}

/** Passes a file from Telegram to the CRM while it is being downloaded, so nobody waits for the whole file. */
export async function handleStreamMedia(req: IncomingMessage, res: ServerResponse, query: URLSearchParams) {
  try {
    const channelAccountId = query.get('channelAccountId') ?? ''
    const file = parseMediaLocation(query.get('fileId') ?? '')
    const client = activeClients.get(channelAccountId)
    if (!client) throw new Error(`Client not found: ${channelAccountId}`)
    updateActivity(channelAccountId)
    if (!client.connected) await connectClient(client)

    const mimeType = file.isPhoto
      ? 'image/jpeg'
      : describeIncomingDocument(file.id, undefined, query.get('mediaType') ?? undefined).mimeType
    const range = file.size ? parseRange(req.headers.range, file.size) : null
    const start = range?.start ?? 0
    const end = range?.end ?? (file.size ? file.size - 1 : Infinity)

    const bytes = readBytes(client, file, start, end)
    // The headers wait for the first part: a refused file still gets a proper error answer.
    const first = await bytes.next()
    if (first.done) throw new Error('Telegram returned an empty file')

    res.writeHead(range ? 206 : 200, {
      'Content-Type': mimeType,
      ...(file.size ? { 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 } : {}),
      ...(range ? { 'Content-Range': `bytes ${start}-${end}/${file.size}` } : {}),
    })
    res.write(first.value)
    await pipeline(Readable.from(bytes), res)
  } catch (error) {
    // Too late for an answer: the viewer left, or the download broke in the middle.
    if (res.headersSent) {
      res.destroy()
      return
    }
    const { code, message } = toSafeError(error)
    res.writeHead(code === 'FILE_REFERENCE_EXPIRED' ? 410 : 502, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: message, code }))
  }
}
