import bigInt from 'big-integer'
import { Api } from 'telegram'
import { toByteCount } from './utils'

/** The largest part Telegram gives at once: the fewer the parts, the faster the file arrives. */
export const MEDIA_CHUNK_SIZE = 512 * 1024

export interface MediaLocation {
  id: string
  isPhoto: boolean
  location: Api.InputPhotoFileLocation | Api.InputDocumentFileLocation
  /** Size of a document in bytes; ids saved before the size was part of them do not have it. */
  size?: number
}

/** Reads an id made by extractMediaInfo(): photo_<id>_<hash>_<ref>_<size letter> or <id>_<hash>_<ref>_<bytes>. `thumb` is a document's still preview. */
export function parseMediaLocation(fileId: string, thumb = ''): MediaLocation {
  const isPhoto = fileId.startsWith('photo_')
  const [id, accessHash, reference, size] = fileId.replace(/^photo_/, '').split('_')
  const fileReference = Buffer.from(reference ?? '', 'base64')
  if (!/^-?\d+$/.test(id) || !/^-?\d+$/.test(accessHash ?? '') || fileReference.length === 0) {
    throw new Error(`Invalid fileId format: ${fileId}`)
  }

  const file = { id: bigInt(id), accessHash: bigInt(accessHash), fileReference }
  return isPhoto
    ? // Photos saved before the size was part of the id are asked for in the usual one.
      { id, isPhoto, location: new Api.InputPhotoFileLocation({ ...file, thumbSize: size ?? 'y' }) }
    : {
        id,
        isPhoto,
        location: new Api.InputDocumentFileLocation({ ...file, thumbSize: thumb }),
        size: thumb ? undefined : toByteCount(size),
      }
}
