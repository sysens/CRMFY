import bigInt from 'big-integer'
import { Api } from 'telegram'
import { getConnectedClient } from '../utils/client-connection'
import { getDocumentFileId, getDocumentMediaType } from '../utils/utils'

/** A sticker or GIF the operator can pick; `fileId` is what a message is sent and shown with. */
interface CatalogFile {
  fileId: string
  mediaType: string
  emoji?: string
  /** Size letter of the still preview, see handlers/stream-media.ts */
  thumb?: string
  width?: number
  height?: number
}

/** Telegram's own bot that every official app searches GIFs with. */
const GIF_SEARCH_BOT = 'gif'

function toCatalogFile(document: Api.TypeDocument): CatalogFile[] {
  if (!(document instanceof Api.Document)) return []
  const thumbs = (document.thumbs ?? []).filter((thumb) => thumb instanceof Api.PhotoSize)
  const sticker = document.attributes.find((attribute) => attribute instanceof Api.DocumentAttributeSticker)
  const size = document.attributes.find(
    (attribute) => attribute instanceof Api.DocumentAttributeVideo || attribute instanceof Api.DocumentAttributeImageSize
  )
  return [
    {
      fileId: getDocumentFileId(document),
      mediaType: getDocumentMediaType(document),
      emoji: sticker?.alt || undefined,
      thumb: (thumbs.find((thumb) => thumb.type === 'm') ?? thumbs.at(-1))?.type,
      width: size?.w,
      height: size?.h,
    },
  ]
}

export async function getStickers(query: URLSearchParams) {
  const client = await getConnectedClient(query.get('channelAccountId') ?? '')
  const setId = query.get('setId')

  if (setId) {
    const result = await client.invoke(
      new Api.messages.GetStickerSet({
        stickerset: new Api.InputStickerSetID({ id: bigInt(setId), accessHash: bigInt(query.get('accessHash') ?? '0') }),
        hash: 0,
      })
    )
    return { stickers: result instanceof Api.messages.StickerSet ? result.documents.flatMap(toCatalogFile) : [] }
  }

  const [favorites, recent, all] = await Promise.all([
    client.invoke(new Api.messages.GetFavedStickers({ hash: bigInt.zero })),
    client.invoke(new Api.messages.GetRecentStickers({ hash: bigInt.zero })),
    client.invoke(new Api.messages.GetAllStickers({ hash: bigInt.zero })),
  ])
  return {
    favorites: favorites instanceof Api.messages.FavedStickers ? favorites.stickers.flatMap(toCatalogFile) : [],
    recent: recent instanceof Api.messages.RecentStickers ? recent.stickers.flatMap(toCatalogFile) : [],
    sets: (all instanceof Api.messages.AllStickers ? all.sets : []).map(({ id, accessHash, title, count }) => ({
      id: id.toString(),
      accessHash: accessHash.toString(),
      title,
      count,
    })),
  }
}

/** The account's saved GIFs and popular ones, or what the search finds. */
export async function getGifs(query: URLSearchParams) {
  const client = await getConnectedClient(query.get('channelAccountId') ?? '')
  const search = query.get('q') ?? ''
  const offset = query.get('offset') ?? ''

  const [saved, found] = await Promise.all([
    search || offset ? null : client.invoke(new Api.messages.GetSavedGifs({ hash: bigInt.zero })),
    client.invoke(new Api.messages.GetInlineBotResults({ bot: GIF_SEARCH_BOT, peer: 'me', query: search, offset })),
  ])
  return {
    gifs: [
      ...(saved instanceof Api.messages.SavedGifs ? saved.gifs : []),
      ...found.results.flatMap((result) =>
        result instanceof Api.BotInlineMediaResult && result.document ? [result.document] : []
      ),
    ].flatMap(toCatalogFile),
    nextOffset: found.nextOffset || null,
  }
}
