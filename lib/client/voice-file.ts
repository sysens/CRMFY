/** Brauzer yozgan ovozni (WebM yoki Ogg ichidagi Opus) Telegram'ning ovozli xabar fayliga aylantiradi. */

const OPUS_SAMPLE_RATE = 48_000
const WAVEFORM_BARS = 100
const PACKETS_PER_PAGE = 50

const RECORDER_TYPES = ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus']

/** Brauzer yoza oladigan, createVoiceFile o'qiy oladigan tur */
export function findRecorderType(): string {
  const type = RECORDER_TYPES.find((type) => window.MediaRecorder?.isTypeSupported(type))
  if (!type) throw new Error('Recording is not supported')
  return type
}

interface OpusStream {
  head: Uint8Array
  packets: Uint8Array[]
}

const ascii = (text: string) => Uint8Array.from(text, (char) => char.charCodeAt(0))

const startsWith = (bytes: Uint8Array, text: string) => ascii(text).every((code, index) => bytes[index] === code)

// ---- WebM (Chrome, Edge, Safari) ----

const EBML_CONTAINERS = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]) // Segment, Cluster, Tracks, TrackEntry, BlockGroup
const EBML_CODEC_PRIVATE = 0x63a2
const EBML_BLOCKS = new Set([0xa3, 0xa1]) // SimpleBlock, Block
const BLOCK_HEADER_BYTES = 4 // yo'lak raqami, vaqt (2 bayt), belgilar

function readWebm(bytes: Uint8Array): OpusStream {
  let position = 0
  const readNumber = (keepsMarker: boolean) => {
    const length = Math.clz32(bytes[position]) - 23
    let value = keepsMarker ? bytes[position] : bytes[position] & (0xff >> length)
    for (let index = 1; index < length; index += 1) value = value * 256 + bytes[position + index]
    position += length
    return value
  }

  const stream: OpusStream = { head: new Uint8Array(), packets: [] }
  while (position < bytes.length) {
    const id = readNumber(true)
    const size = readNumber(false)
    // Jonli yozuvda bo'limlarning uzunligi noma'lum: ichiga kirib, ketma-ket o'qiladi
    if (EBML_CONTAINERS.has(id)) continue
    const body = bytes.subarray(position, position + size)
    if (id === EBML_CODEC_PRIVATE) stream.head = body
    if (EBML_BLOCKS.has(id)) stream.packets.push(body.subarray(BLOCK_HEADER_BYTES))
    position += size
  }
  return stream
}

// ---- Ogg (Firefox) ----

function readOgg(bytes: Uint8Array): OpusStream {
  const packets: Uint8Array[] = []
  let parts: Uint8Array[] = []
  let position = 0
  while (position + 27 <= bytes.length) {
    const segmentCount = bytes[position + 26]
    const segments = bytes.subarray(position + 27, position + 27 + segmentCount)
    position += 27 + segmentCount
    for (const size of segments) {
      parts.push(bytes.subarray(position, position + size))
      position += size
      if (size === 255) continue
      packets.push(concat(parts))
      parts = []
    }
  }
  const [head, , ...audio] = packets
  return { head, packets: audio }
}

// ---- Yozish ----

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
  let position = 0
  for (const part of parts) {
    result.set(part, position)
    position += part.length
  }
  return result
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index << 24
  for (let bit = 0; bit < 8; bit += 1) value = (value << 1) ^ (value & 0x80000000 ? 0x04c11db7 : 0)
  return value
})

function oggPage(packets: Uint8Array[], options: { flags: number; granule: number; sequence: number }): Uint8Array {
  const segments = packets.flatMap(({ length }) => [...Array<number>(Math.floor(length / 255)).fill(255), length % 255])
  const page = concat([ascii('OggS'), new Uint8Array(23), Uint8Array.from(segments), ...packets])
  const view = new DataView(page.buffer)
  page[5] = options.flags
  view.setBigInt64(6, BigInt(options.granule), true)
  view.setUint32(14, 1, true)
  view.setUint32(18, options.sequence, true)
  page[26] = segments.length
  view.setUint32(22, page.reduce((crc, byte) => ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ byte) & 0xff]) >>> 0, 0), true)
  return page
}

/** Paketdagi tovushning uzunligi (48 kHz namunalarda), RFC 6716 bo'yicha */
function countSamples(packet: Uint8Array): number {
  const config = packet[0] >> 3
  const frameMs = config < 12 ? [10, 20, 40, 60][config & 3] : config < 16 ? [10, 20][config & 1] : [2.5, 5, 10, 20][config & 3]
  const frameCount = [1, 2, 2, packet[1] & 63][packet[0] & 3]
  return (frameMs * frameCount * OPUS_SAMPLE_RATE) / 1000
}

/** Tovush balandligidan (0–1) Telegram to'lqini: har biri 5 bitli 100 ta ustun */
export function encodeWaveform(levels: number[]): string {
  const loudest = Math.max(...levels, 0.01)
  const bytes = new Uint8Array(Math.ceil((WAVEFORM_BARS * 5) / 8))
  for (let bar = 0; bar < WAVEFORM_BARS; bar += 1) {
    const from = Math.floor((bar * levels.length) / WAVEFORM_BARS)
    const to = Math.max(from + 1, Math.floor(((bar + 1) * levels.length) / WAVEFORM_BARS))
    const height = Math.round((Math.max(...levels.slice(from, to), 0) / loudest) * 31)
    const bit = bar * 5
    const shifted = height << (bit % 8)
    bytes[bit >> 3] |= shifted
    if (shifted > 0xff) bytes[(bit >> 3) + 1] |= shifted >> 8
  }
  return btoa(String.fromCharCode(...bytes))
}

export function createVoiceFile(recording: Uint8Array, levels: number[]): File {
  const { head, packets } = startsWith(recording, 'OggS') ? readOgg(recording) : readWebm(recording)
  if (!startsWith(head, 'OpusHead') || packets.length === 0) throw new Error('No Opus audio in the recording')

  const uint32 = (value: number) => new Uint8Array(Uint32Array.of(value).buffer)
  const vendor = ascii('CRMFY')
  const comment = ascii(`WAVEFORM=${encodeWaveform(levels)}`)
  const tags = concat([ascii('OpusTags'), uint32(vendor.length), vendor, uint32(1), uint32(comment.length), comment])

  const pages = [
    oggPage([head], { flags: 2, granule: 0, sequence: 0 }),
    oggPage([tags], { flags: 0, granule: 0, sequence: 1 }),
  ]
  let granule = 0
  for (let index = 0; index < packets.length; index += PACKETS_PER_PAGE) {
    const group = packets.slice(index, index + PACKETS_PER_PAGE)
    granule += group.reduce((total, packet) => total + countSamples(packet), 0)
    const isLast = index + PACKETS_PER_PAGE >= packets.length
    pages.push(oggPage(group, { flags: isLast ? 4 : 0, granule, sequence: pages.length }))
  }
  return new File([concat(pages)], 'ovozli-xabar.ogg', { type: 'audio/ogg' })
}
