import { Api } from 'telegram'
import type { SendFileInterface } from 'telegram/client/uploads'
import { downloadAttachment } from './attachment'
import { parseMediaLocation } from './media-location'

type OutgoingFile = Pick<SendFileInterface, 'file' | 'voiceNote' | 'attributes'>

const OPUS_SAMPLE_RATE = 48_000
/** 100 bars of 5 bits, as Telegram wants them. */
const WAVEFORM_TAG = /WAVEFORM=([A-Za-z0-9+/]{84})/

/** Length and bars of a voice message; the CRM's recorder writes the bars into the comments of the file. */
export function readVoiceNote(file: Buffer): { duration: number; waveform?: Buffer } {
  // The last page of an Ogg file tells how many samples there are.
  const lastPage = file.lastIndexOf('OggS')
  const samples = lastPage >= 0 && lastPage + 14 <= file.length ? Number(file.readBigInt64LE(lastPage + 6)) : 0
  const waveform = file.subarray(0, 4096).toString('latin1').match(WAVEFORM_TAG)?.[1]
  return {
    duration: Math.max(1, Math.round(samples / OPUS_SAMPLE_RATE)),
    waveform: waveform ? Buffer.from(waveform, 'base64') : undefined,
  }
}

/** What sendFile() needs for a file of the CRM, or for a sticker or GIF that Telegram already has (`tg://`). */
export async function getOutgoingFile(url: string): Promise<OutgoingFile> {
  if (url.startsWith('tg://')) {
    const { location } = parseMediaLocation(url.replace(/^tg:\/\/[^/]+\//, ''))
    return { file: new Api.InputMediaDocument({ id: new Api.InputDocument(location) }) }
  }

  const file = await downloadAttachment(url)
  if (!file.buffer || !/\.ogg$/i.test(file.name)) return { file }
  return {
    file,
    voiceNote: true,
    attributes: [new Api.DocumentAttributeAudio({ voice: true, ...readVoiceNote(file.buffer) })],
  }
}

/** The text the CRM writes for a location: on Telegram it goes out as a real point on the map. */
const LOCATION_TEXT = /^Joylashuv: https:\/\/www\.google\.com\/maps\?q=(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/

export function getOutgoingLocation(text: string | undefined): Api.InputMediaGeoPoint | null {
  const [, lat, long] = text?.trim().match(LOCATION_TEXT) ?? []
  if (!lat || Math.abs(Number(lat)) > 90 || Math.abs(Number(long)) > 180) return null
  return new Api.InputMediaGeoPoint({ geoPoint: new Api.InputGeoPoint({ lat: Number(lat), long: Number(long) }) })
}
