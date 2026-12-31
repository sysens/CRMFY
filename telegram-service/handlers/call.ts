import { checkPrime, createDiffieHellman, createHash, randomInt, randomUUID, type DiffieHellman } from 'node:crypto'
import type * as http from 'node:http'
import { promisify } from 'node:util'
import { gunzipSync } from 'node:zlib'
import bigInt from 'big-integer'
import { Api, type TelegramClient } from 'telegram'
import { Raw } from 'telegram/events'
import { readBigIntFromBuffer } from 'telegram/Helpers'
import { CallRelay, type CallCandidate, type Reflector } from '../utils/call-relay'
import { CallSignaling } from '../utils/call-signaling'
import { getConnectedClient, resolveInputPeer } from '../utils/client-connection'
import { toSafeError } from '../utils/error-handler'
import { logger } from '../utils/logger'
import { normalizeChatId } from '../utils/utils'

/**
 * Outgoing voice calls. The browser of the operator talks to the customer's phone over WebRTC, directly or
 * through Telegram's relays (utils/call-relay.ts); this service rings, agrees on the key and passes the
 * encrypted set-up messages both ways.
 */

type EndReason = 'busy' | 'missed' | 'hangup' | 'disconnect'

interface IceServer {
  urls: string
  username?: string
  credential?: string
}

/** A WebRTC description or address, as the browser and Telegram's apps send it. */
type SetupMessage = { '@type': 'offer' | 'answer'; sdp: string } | CallCandidate

/** What the CRM reads line by line while a call lives (lib/client/telegram-call.ts). */
type CallEvent =
  | { type: 'started'; callId: string }
  | { type: 'ringing' }
  /** answeredAt: Unix seconds by Telegram's clock; the chat's own entry about this call is dated later */
  | { type: 'accepted'; iceServers: IceServer[]; answeredAt: number }
  | { type: 'signal'; message: SetupMessage }
  | { type: 'ended'; reason: EndReason; error?: string }

/** Plain WebRTC with the browser's own offers and answers; iPhone, Android and desktop apps all speak it. */
const PROTOCOL = new Api.PhoneCallProtocol({
  udpP2p: true,
  udpReflector: true,
  minLayer: 65,
  maxLayer: 92,
  libraryVersions: ['10.0.0'],
})

const KEY_BYTES = 256
/** Nobody's phone has reported the call: it is off or without internet. */
const DEVICE_TIMEOUT_MS = 20_000
const RING_TIMEOUT_MS = 90_000
const KEEP_ALIVE_MS = 15_000

const DISCARD_REASONS = {
  busy: Api.PhoneCallDiscardReasonBusy,
  missed: Api.PhoneCallDiscardReasonMissed,
  hangup: Api.PhoneCallDiscardReasonHangup,
  disconnect: Api.PhoneCallDiscardReasonDisconnect,
}

const CALL_REFUSALS: ReadonlyArray<[string, string]> = [
  ['USER_PRIVACY_RESTRICTED', "Mijozning maxfiylik sozlamalari qo'ng'iroqni qabul qilmaydi."],
  ['PARTICIPANT_VERSION_OUTDATED', "Mijozning Telegram ilovasi eskirgan, unga qo'ng'iroq qilib bo'lmaydi."],
  ['CALL_PROTOCOL', "Mijozning Telegram ilovasi bu qo'ng'iroqni qo'llab-quvvatlamaydi."],
]

const activeCalls = new Map<string, OutgoingCall>()
const checkedPrimes = new Set<string>()

/** A forged prime would let a server read the call, so Telegram asks every app to check it. */
async function assertSafePrime(prime: Buffer): Promise<void> {
  const id = prime.toString('hex')
  if (checkedPrimes.has(id)) return
  const isPrime = promisify<Buffer, boolean>(checkPrime)
  const half = Buffer.from((BigInt(`0x${id}`) >> 1n).toString(16).padStart(KEY_BYTES * 2, '0'), 'hex')
  if (prime.length !== KEY_BYTES || prime[0] < 0x80 || !(await isPrime(prime)) || !(await isPrime(half))) {
    throw new Error('Unsafe Diffie-Hellman prime')
  }
  checkedPrimes.add(id)
}

function assertSafePublicKey(value: Buffer, prime: Buffer): void {
  const [key, p] = [value, prime].map((bytes) => BigInt(`0x${bytes.toString('hex')}`))
  const margin = 1n << BigInt(KEY_BYTES * 8 - 64)
  if (key < margin || key > p - margin) throw new Error('Unsafe Diffie-Hellman key')
}

const padKey = (value: Buffer) => Buffer.concat([Buffer.alloc(Math.max(0, KEY_BYTES - value.length)), value])

function toIceServers(connections: Api.TypePhoneConnection[]): IceServer[] {
  return connections.flatMap((connection) => {
    if (!(connection instanceof Api.PhoneConnectionWebrtc)) return []
    const { username, password: credential, port } = connection
    // The place of an address may hold a host name.
    const hosts = [connection.ip, connection.ipv6].filter(Boolean).map((host) => (host.includes(':') ? `[${host}]` : host))
    return [...new Set(hosts)].flatMap((host) => [
      ...(connection.stun ? [{ urls: `stun:${host}:${port}` }] : []),
      ...(connection.turn ? [{ urls: `turn:${host}:${port}`, username, credential }] : []),
    ])
  })
}

/** Both apps number the relays by the order of their ids; the ones over TCP count but are not used. */
function toReflectors(connections: Api.TypePhoneConnection[]): Reflector[] {
  const all = connections.filter((connection) => connection instanceof Api.PhoneConnection)
  const ids = [...new Set(all.map(({ id }) => id.toString()))].sort((a, b) => bigInt(a).compare(bigInt(b)))
  return all
    .filter(({ tcp, ip, peerTag }) => !tcp && ip && peerTag.length === 16)
    .map(({ id, ip: host, port, peerTag }) => ({ id: ids.indexOf(id.toString()) + 1, host, port, peerTag }))
}

/** Telegram did not allow the two to see each other's address: only addresses on relays may leave. */
function hideAddresses(message: SetupMessage): SetupMessage | null {
  if (message['@type'] !== 'candidate') {
    const sdp = message.sdp.replace(/^a=candidate:.*\r?\n/gm, '').replace(/^c=IN IP\d \S+/gm, 'c=IN IP4 0.0.0.0')
    return { ...message, sdp }
  }
  return / typ relay\b/.test(message.sdp) ? { ...message, sdp: message.sdp.replace(/ raddr \S+ rport \d+/, '') } : null
}

function toEndReason(reason: Api.TypePhoneCallDiscardReason | undefined): EndReason {
  if (reason instanceof Api.PhoneCallDiscardReasonBusy) return 'busy'
  if (reason instanceof Api.PhoneCallDiscardReasonMissed) return 'missed'
  if (reason instanceof Api.PhoneCallDiscardReasonDisconnect) return 'disconnect'
  return 'hangup'
}

function parseSignal(data: Buffer): SetupMessage | null {
  try {
    const isGzip = data[0] === 0x1f && data[1] === 0x8b
    return JSON.parse((isGzip ? gunzipSync(data, { maxOutputLength: 1_000_000 }) : data).toString('utf8'))
  } catch {
    return null
  }
}

class OutgoingCall {
  readonly id = randomUUID()
  private readonly builder = new Raw({ types: [Api.UpdatePhoneCall, Api.UpdatePhoneCallSignalingData] })
  private readonly dh: DiffieHellman
  private peer: Api.InputPhoneCall | undefined
  private signaling: CallSignaling | undefined
  private relay: CallRelay | undefined
  private isDirectAllowed = false
  private earlyUpdates: Api.TypeUpdate[] = []
  private timeout: NodeJS.Timeout | undefined
  private startedAt: number | undefined
  private isEnded = false

  constructor(
    private readonly client: TelegramClient,
    readonly channelAccountId: string,
    private readonly prime: Buffer,
    generator: number,
    private readonly emit: (event: CallEvent) => void
  ) {
    this.dh = createDiffieHellman(prime, generator)
    this.dh.generateKeys()
  }

  async start(userId: Api.InputPeerUser): Promise<void> {
    this.client.addEventHandler(this.handleUpdate, this.builder)
    const { phoneCall } = await this.client.invoke(
      new Api.phone.RequestCall({
        userId: new Api.InputUser({ userId: userId.userId, accessHash: userId.accessHash }),
        randomId: randomInt(1, 0x7fffffff),
        gAHash: createHash('sha256').update(this.publicKey()).digest(),
        protocol: PROTOCOL,
      })
    )
    if (!(phoneCall instanceof Api.PhoneCallWaiting)) throw new Error('Unexpected answer to a call request')
    this.peer = new Api.InputPhoneCall({ id: phoneCall.id, accessHash: phoneCall.accessHash })
    // The operator hung up while Telegram was still answering.
    if (this.isEnded) return this.discard('missed')
    this.waitFor(DEVICE_TIMEOUT_MS)
    this.handleCall(phoneCall)
    this.earlyUpdates.splice(0).forEach(this.handleUpdate)
  }

  signal(message: SetupMessage): void {
    if (message['@type'] !== 'candidate') this.relay?.setBrowserDescription(message.sdp)
    const allowed = this.isDirectAllowed ? message : hideAddresses(message)
    if (allowed) this.sendToPhone(allowed)
  }

  end(reason: EndReason, error?: string): void {
    if (this.isEnded) return
    this.finish(reason, error)
    this.discard(this.startedAt === undefined ? 'missed' : reason)
  }

  private sendToPhone(message: SetupMessage): void {
    this.signaling?.send(Buffer.from(JSON.stringify(message)))
  }

  private handleSignal(message: SetupMessage): void {
    const isTaken =
      message['@type'] === 'candidate' &&
      this.relay?.takePhoneAddress(message, (candidate) => {
        if (!this.isEnded) this.emit({ type: 'signal', message: candidate })
      })
    if (!isTaken) this.emit({ type: 'signal', message })
  }

  private publicKey(): Buffer {
    return padKey(this.dh.getPublicKey())
  }

  private waitFor(ms: number): void {
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => this.end('missed'), ms)
  }

  private readonly handleUpdate = (update: Api.TypeUpdate): void => {
    if (!this.peer) {
      this.earlyUpdates.push(update)
      return
    }
    if (update instanceof Api.UpdatePhoneCallSignalingData) {
      if (!update.phoneCallId.equals(this.peer.id)) return
      for (const data of this.signaling?.receive(update.data) ?? []) {
        const message = parseSignal(data)
        if (message) this.handleSignal(message)
      }
    } else if (update instanceof Api.UpdatePhoneCall && update.phoneCall.id.equals(this.peer.id)) {
      this.handleCall(update.phoneCall)
    }
  }

  private handleCall(call: Api.TypePhoneCall): void {
    if (this.isEnded) return
    if (call instanceof Api.PhoneCallWaiting && call.receiveDate) {
      this.waitFor(RING_TIMEOUT_MS)
      this.emit({ type: 'ringing' })
    } else if (call instanceof Api.PhoneCallAccepted) {
      this.confirm(call).catch((error: unknown) => {
        logger.error(`Call ${this.id} could not be confirmed:`, error)
        this.end('disconnect', describeCallError(error))
      })
    } else if (call instanceof Api.PhoneCallDiscarded) {
      this.finish(toEndReason(call.reason))
    }
  }

  private async confirm({ gB }: Api.PhoneCallAccepted): Promise<void> {
    if (this.signaling || !this.peer) return
    clearTimeout(this.timeout)
    assertSafePublicKey(gB, this.prime)
    const key = padKey(this.dh.computeSecret(gB))
    const { peer } = this
    this.signaling = new CallSignaling(key, true, (data) => {
      this.client.invoke(new Api.phone.SendSignalingData({ peer, data })).catch((error: unknown) => {
        logger.warn(`Call ${this.id}: a set-up message was not delivered:`, error instanceof Error ? error.message : error)
      })
    })
    const { phoneCall } = await this.client.invoke(
      new Api.phone.ConfirmCall({
        peer,
        gA: this.publicKey(),
        keyFingerprint: readBigIntFromBuffer(createHash('sha1').update(key).digest().subarray(-8), true, true),
        protocol: PROTOCOL,
      })
    )
    if (this.isEnded) return
    if (!(phoneCall instanceof Api.PhoneCall)) throw new Error('Unexpected answer to a call confirmation')
    this.startedAt = Date.now()
    this.isDirectAllowed = phoneCall.p2pAllowed === true
    const iceServers = toIceServers(phoneCall.connections)
    const reflectors = toReflectors(phoneCall.connections)
    logger.info(
      `Call ${this.id} accepted: direct ${this.isDirectAllowed}, relays ${reflectors.length} of ${phoneCall.connections.length}, STUN/TURN ${iceServers.length}`
    )
    this.emit({ type: 'accepted', iceServers, answeredAt: phoneCall.startDate })
    this.relay = new CallRelay(reflectors, (candidate) => this.sendToPhone(candidate))
  }

  private finish(reason: EndReason, error?: string): void {
    if (this.isEnded) return
    this.isEnded = true
    clearTimeout(this.timeout)
    this.signaling?.close()
    this.relay?.close()
    if (this.relay) logger.info(`Call ${this.id} ended (${reason}):`, this.relay.stats)
    this.client.removeEventHandler(this.handleUpdate, this.builder)
    activeCalls.delete(this.id)
    this.emit({ type: 'ended', reason, error })
  }

  private discard(reason: EndReason): void {
    if (!this.peer) return
    this.client
      .invoke(
        new Api.phone.DiscardCall({
          peer: this.peer,
          duration: this.startedAt === undefined ? 0 : Math.round((Date.now() - this.startedAt) / 1000),
          reason: new DISCARD_REASONS[reason](),
          connectionId: bigInt.zero,
        })
      )
      .catch((error: unknown) => {
        logger.warn(`Call ${this.id} could not be ended:`, error instanceof Error ? error.message : error)
      })
  }
}

function describeCallError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return CALL_REFUSALS.find(([code]) => message.includes(code))?.[1] ?? toSafeError(error).message
}

/** Rings the customer. The answer stays open for the whole call; closing it hangs up. */
export async function handleCall(res: http.ServerResponse, query: URLSearchParams): Promise<void> {
  const channelAccountId = query.get('channelAccountId') ?? ''
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform' })
  const keepAlive = setInterval(() => res.write('\n'), KEEP_ALIVE_MS)
  const emit = (event: CallEvent) => {
    if (res.writableEnded) return
    res.write(`${JSON.stringify(event)}\n`)
    if (event.type !== 'ended') return
    clearInterval(keepAlive)
    res.end()
  }

  let isClosed = false
  let call: OutgoingCall | undefined
  res.on('close', () => {
    isClosed = true
    clearInterval(keepAlive)
    call?.end('hangup')
  })

  try {
    if ([...activeCalls.values()].some((other) => other.channelAccountId === channelAccountId)) {
      emit({ type: 'ended', reason: 'busy', error: "Bu Telegram akkauntidan hozir boshqa qo'ng'iroq bo'lyapti." })
      return
    }
    const client = await getConnectedClient(channelAccountId)
    const user = await resolveInputPeer(client, normalizeChatId(query.get('chatId') ?? ''))
    if (!(user instanceof Api.InputPeerUser)) {
      emit({ type: 'ended', reason: 'disconnect', error: "Faqat shaxsiy suhbatdagi odamga qo'ng'iroq qilish mumkin." })
      return
    }
    const config = await client.invoke(new Api.messages.GetDhConfig({ version: 0, randomLength: 0 }))
    if (!(config instanceof Api.messages.DhConfig)) throw new Error('No Diffie-Hellman settings')
    await assertSafePrime(config.p)
    if (isClosed) return

    call = new OutgoingCall(client, channelAccountId, config.p, config.g, emit)
    activeCalls.set(call.id, call)
    emit({ type: 'started', callId: call.id })
    await call.start(user)
  } catch (error) {
    logger.error(`Call from ${channelAccountId} failed:`, error instanceof Error ? error.message : error)
    const message = describeCallError(error)
    if (call) call.end('disconnect', message)
    else emit({ type: 'ended', reason: 'disconnect', error: message })
  }
}

/** A set-up message from the operator's browser, or the end of the call. */
export function handleCallSignal(query: URLSearchParams, body: { message?: SetupMessage; end?: string }): boolean {
  const call = activeCalls.get(query.get('callId') ?? '')
  // The browser hangs up by closing its request too, and that may have arrived first.
  if (!call || call.channelAccountId !== query.get('channelAccountId')) return Boolean(body.end)
  if (body.end) call.end(body.end === 'disconnect' ? 'disconnect' : 'hangup')
  else if (body.message) call.signal(body.message)
  return true
}
