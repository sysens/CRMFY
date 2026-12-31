import { CustomFile } from 'telegram/client/uploads'

// GramJS uploads files from memory only below 20 MB; the CRM accepts smaller files than that.
const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024 - 1
const DOWNLOAD_TIMEOUT_MS = 15_000

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The CRM keeps the original name in Content-Disposition; the URL only has a simplified one. */
function getAttachmentName(url: string, contentDisposition: string | null): string {
  const encoded = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const plain = contentDisposition?.match(/filename="([^"]+)"/i)?.[1]
  return (encoded && decode(encoded)) || plain || decode(new URL(url).pathname.split('/').pop() ?? '') || 'file'
}

/**
 * Downloads an outgoing attachment so that it can be uploaded under its own name. A plain URL would
 * be fetched by Telegram's servers, which refuse many document types and lose the file name.
 */
export async function downloadAttachment(url: string): Promise<CustomFile> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) {
    throw new Error(`Attachment download failed with status ${response.status}`)
  }
  if (Number(response.headers.get('content-length')) > MAX_ATTACHMENT_SIZE) {
    throw new Error('FILE_TOO_LARGE: attachment exceeds the 20 MB limit')
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  if (buffer.length > MAX_ATTACHMENT_SIZE) {
    throw new Error('FILE_TOO_LARGE: attachment exceeds the 20 MB limit')
  }
  return new CustomFile(getAttachmentName(url, response.headers.get('content-disposition')), buffer.length, '', buffer)
}

/** Same header format as buildContentDisposition in the CRM's lib/server/storage.ts. */
function buildContentDisposition(fileName: string, type: 'inline' | 'attachment'): string {
  const ascii = fileName.replace(/[^\x20-\x7E]|["\\]/g, '_')
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  )
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`
}

/** Our names for media that looks unlike its MIME type, see getDocumentMediaType(). */
const OWN_MEDIA_TYPES = new Map([
  ['video_note', 'video/mp4'],
  ['animation', 'video/mp4'],
  ['video_sticker', 'video/webm'],
])

/** Storage name and headers for an incoming document; both inputs come from the sender. */
export function describeIncomingDocument(
  documentId: string,
  originalName: string | undefined,
  mediaType: string | undefined
): { fileName: string; mimeType: string; contentDisposition?: string } {
  const declared = OWN_MEDIA_TYPES.get(mediaType ?? '') ?? (mediaType ?? '').toLowerCase()
  // Types a browser would run as a page from the storage domain are kept as plain files.
  const isSafeType = /^[a-z]+\/[a-z0-9.+-]+$/.test(declared) && !/html|javascript|svg|[/+]xml/.test(declared)
  const mimeType = isSafeType ? declared : 'application/octet-stream'

  const name = [...(originalName?.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/\p{C}/gu, '').trim()].slice(-100).join('')
  // extractMediaInfo() uses document_<id> when the sender gave no name.
  if (!name || name === `document_${documentId}`) return { fileName: `document_${documentId}`, mimeType }

  return {
    fileName: `document_${documentId}_${name.replace(/[^\p{L}\p{N}._-]+/gu, '_')}`,
    mimeType,
    contentDisposition: buildContentDisposition(
      name,
      /^(image|audio|video)\/|^application\/pdf$/.test(mimeType) ? 'inline' : 'attachment'
    ),
  }
}
