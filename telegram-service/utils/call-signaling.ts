import { createCipheriv, createHash, timingSafeEqual } from 'node:crypto'

/**
 * The encrypted channel two Telegram apps set a call up through (tgcalls, library version 10.0.0):
 * every message is numbered, acknowledged by the other side and repeated until it is.
 */

const NEEDS_ACK = 0x40000000
const COUNTER_MASK = 0x3fffffff
const TYPE_CUSTOM = 127
const TYPE_EMPTY = 0xfe
const TYPE_ACK = 0xff

const MIN_PACKET_SIZE = 21
const MAX_INCOMING_PACKET_SIZE = 128 * 1024
const MAX_PACKET_SIZE = 16 * 1024
/** A packet this much older than the newest one is a repeat, not a late arrival. */
const COUNTER_WINDOW = 64
const RESEND_INTERVAL_MS = 4_000

const sha256 = (...parts: Buffer[]) => createHash('sha256').update(Buffer.concat(parts)).digest()

function header(seq: number, type: number): Buffer {
  const bytes = Buffer.alloc(5)
  bytes.writeUInt32BE(seq >>> 0)
  bytes[4] = type
  return bytes
}

/** Remembers which counters were seen; false for a repeated or a much too old one. */
class SeenCounters {
  private readonly seen = new Set<number>()
  private largest = 0

  add(counter: number): boolean {
    if (this.seen.has(counter) || counter + COUNTER_WINDOW <= this.largest) return false
    this.seen.add(counter)
    this.largest = Math.max(this.largest, counter)
    for (const old of this.seen) if (old + COUNTER_WINDOW <= this.largest) this.seen.delete(old)
    return true
  }
}

export class CallSignaling {
  private counter = 0
  private readonly unacknowledged = new Map<number, Buffer>()
  private readonly packets = new SeenCounters()
  private readonly messages = new SeenCounters()
  private resendTimer: NodeJS.Timeout | undefined

  constructor(
    private readonly key: Buffer,
    private readonly isCaller: boolean,
    private readonly transmit: (packet: Buffer) => void
  ) {}

  send(message: Buffer): void {
    this.counter += 1
    const length = Buffer.alloc(4)
    length.writeUInt32BE(message.length)
    this.unacknowledged.set(this.counter, Buffer.concat([header(this.counter | NEEDS_ACK, TYPE_CUSTOM), length, message]))
    this.flush([], true)
  }

  /** The new messages of a packet; empty for a broken, foreign or repeated one. */
  receive(packet: Buffer): Buffer[] {
    if (packet.length < MIN_PACKET_SIZE || packet.length > MAX_INCOMING_PACKET_SIZE) return []
    const messageKey = packet.subarray(0, 16)
    const offset = this.keyOffset(!this.isCaller)
    const plain = this.applyCipher(packet.subarray(16), messageKey, offset)
    if (!timingSafeEqual(this.messageKey(plain, offset), messageKey)) return []
    if (!this.packets.add(plain.readUInt32BE(0) & COUNTER_MASK)) return []

    const received: Buffer[] = []
    const acks: Buffer[] = []
    let position = 0
    while (position + 5 <= plain.length) {
      const seq = plain.readUInt32BE(position)
      const type = plain[position + 4]
      const counter = seq & COUNTER_MASK
      position += 5
      if (type === TYPE_ACK) this.unacknowledged.delete(counter)
      if (type === TYPE_ACK || type === TYPE_EMPTY) continue
      // Only messages of old library versions have other types; their length is unknown here.
      if (type !== TYPE_CUSTOM || position + 4 > plain.length) break
      const end = position + 4 + plain.readUInt32BE(position)
      if (end > plain.length) break
      if (this.messages.add(counter)) received.push(plain.subarray(position + 4, end))
      if (seq & NEEDS_ACK) acks.push(header(seq, TYPE_ACK))
      position = end
    }
    if (acks.length > 0) this.flush(acks, false)
    return received
  }

  close(): void {
    clearTimeout(this.resendTimer)
    this.unacknowledged.clear()
  }

  /** One packet with the acknowledgements and, if asked, everything the other side has not confirmed yet. */
  private flush(acks: Buffer[], withUnacknowledged: boolean): void {
    this.counter += 1
    const parts = [header(this.counter, TYPE_EMPTY), ...acks]
    let size = 16 + parts.reduce((total, { length }) => total + length, 0)
    if (withUnacknowledged) {
      for (const message of this.unacknowledged.values()) {
        size += message.length
        if (size > MAX_PACKET_SIZE) break
        parts.push(message)
      }
    }
    const plain = Buffer.concat(parts)
    const offset = this.keyOffset(this.isCaller)
    const messageKey = this.messageKey(plain, offset)
    this.transmit(Buffer.concat([messageKey, this.applyCipher(plain, messageKey, offset)]))

    clearTimeout(this.resendTimer)
    if (this.unacknowledged.size > 0) this.resendTimer = setTimeout(() => this.flush([], true), RESEND_INTERVAL_MS)
  }

  private keyOffset(isFromCaller: boolean): number {
    return isFromCaller ? 128 : 136
  }

  private messageKey(plain: Buffer, offset: number): Buffer {
    return sha256(this.key.subarray(offset + 88, offset + 120), plain).subarray(8, 24)
  }

  /** AES-CTR: the same operation encrypts and decrypts. */
  private applyCipher(data: Buffer, messageKey: Buffer, offset: number): Buffer {
    const a = sha256(messageKey, this.key.subarray(offset, offset + 36))
    const b = sha256(this.key.subarray(offset + 40, offset + 76), messageKey)
    const aesKey = Buffer.concat([a.subarray(0, 8), b.subarray(8, 24), a.subarray(24, 32)])
    const iv = Buffer.concat([b.subarray(0, 4), a.subarray(8, 16), b.subarray(24, 28)])
    return createCipheriv('aes-256-ctr', aesKey, iv).update(data)
  }
}
