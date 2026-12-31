import { randomInt } from 'node:crypto'
import { createSocket, type Socket } from 'node:dgram'
import { createServer, type Server, type Socket as TcpSocket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { logger } from './logger'

/**
 * When a direct connection is not allowed, Telegram's apps meet at Telegram's own relays ("reflectors"),
 * which a browser cannot talk to. This bridge can: it takes plain WebRTC packets from the browser and
 * passes them on with the relay's tags, and back. The sound stays encrypted between the browser and the phone.
 * The browser may come over UDP or TCP: VPN and privacy extensions often leave WebRTC only the second.
 *
 * A relay packet: 16 bytes of tag (12 of the call, 4 of the receiver), 4 of the sender, 4 of length, the data.
 */

export interface Reflector {
  /** Position among the relays of the call, counted from 1; both apps number them the same way. */
  id: number
  host: string
  port: number
  peerTag: Buffer
}

export interface CallCandidate {
  '@type': 'candidate'
  sdp: string
  mid: string
  mline: number
}

const CALL_TAG_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = 24
/** Fills the place of the sender in the packets the relay itself sends and gets. */
const SERVICE_MARK = Buffer.alloc(12, 0xff)
const HELLO_BODY = Buffer.concat([SERVICE_MARK, Buffer.from([0xfe, 0xff, 0xff, 0xff, 0, 0, 0, 0, 0, 0, 0, 123])])
const FIRST_HELLO_INTERVAL_MS = 500
const HELLO_INTERVAL_MS = 10_000

const STUN_MAGIC = 0x2112a442
const STUN_REQUEST = 0x0001
const STUN_ANSWERS = [0x0101, 0x0111]
const MAX_OPEN_REQUESTS = 256
/** A phone has one address per relay and network; more than this is not a phone. */
const MAX_PHONE_ADDRESSES = 32

const MAX_TCP_CONNECTIONS = 16
const MAX_TCP_BACKLOG = 64 * 1024
const TCP_IDLE_MS = 30_000

type Transport = 'udp' | 'tcp'
type OnDoorOpen = (transport: Transport, port: number) => void

const PHONE_ADDRESS = /^candidate:\S+ 1 udp (\d+) reflector-(\d+)-(\d+)\.reflector \d+ /i

const stunType = (data: Buffer) => (data.length >= 20 && data.readUInt32BE(4) === STUN_MAGIC ? data.readUInt16BE(0) : 0)
const stunId = (data: Buffer) => data.toString('latin1', 8, 20)

// shortcut: offers the machine's own addresses, so in a bridged Docker network or behind NAT browsers cannot
// reach it; add a setting for the public address and a published port range when it is deployed there.
// The loopback address is for a browser on this machine whose VPN extension sends all the rest to a proxy.
function ownAddresses(): string[] {
  return Object.values(networkInterfaces()).flatMap((addresses) =>
    (addresses ?? []).filter(({ family }) => family === 'IPv4').map(({ address }) => address)
  )
}

export class CallRelay {
  /** How far a call got: the first thing to look at when one does not connect. */
  readonly stats = { readyRelays: 0, fromPhone: 0, fromBrowser: 0, browserTransport: 'none' }
  private readonly links = new Map<number, ReflectorLink>()
  private browserUser = ''

  constructor(
    reflectors: readonly Reflector[],
    /** Our address on a relay, for the phone. */
    onReady: (candidate: CallCandidate) => void
  ) {
    for (const reflector of reflectors) {
      const link = new ReflectorLink(reflector, this.stats, (tag) => {
        this.stats.readyRelays += 1
        const address = `reflector-${reflector.id}-${tag}.reflector ${reflector.port}`
        onReady({ '@type': 'candidate', sdp: `candidate:${reflector.id} 1 udp 41885695 ${address} typ relay generation 0`, mid: '0', mline: 0 })
      })
      this.links.set(reflector.id, link)
    }
  }

  /** The browser's offer or answer names the user its packets come from. */
  setBrowserDescription(sdp: string): void {
    this.browserUser = sdp.match(/^a=ice-ufrag:(\S+)/m)?.[1] ?? this.browserUser
  }

  /** Whether it is the phone's address on a relay; if so, the browser gets addresses of this bridge instead. */
  takePhoneAddress(candidate: CallCandidate, toBrowser: (candidate: CallCandidate) => void): boolean {
    if (!candidate.sdp.includes('.reflector ')) return false
    const [, priority, id, tag] = candidate.sdp.match(PHONE_ADDRESS) ?? []
    this.links.get(Number(id))?.addPhone(Number(tag), () => this.browserUser, (transport, port) => {
      ownAddresses().forEach((host, index) => {
        // TCP is the second choice: a lost packet delays all the sound after it.
        const address =
          transport === 'udp'
            ? `candidate:${id}${index} 1 udp ${priority} ${host} ${port} typ host`
            : `candidate:${id}${index}9 1 tcp ${Number(priority) >>> 1} ${host} ${port} typ host tcptype passive`
        toBrowser({ ...candidate, sdp: `${address} generation 0` })
      })
    })
    return true
  }

  close(): void {
    this.links.forEach((link) => link.close())
  }
}

/** One relay, with a door for the browser per address the phone has there. */
class ReflectorLink {
  private readonly socket: Socket = createSocket('udp4')
  private readonly tag = randomInt(1, 0xffffffff)
  private readonly doors = new Map<number, BrowserDoor>()
  private timer: NodeJS.Timeout | undefined
  private isReady = false
  private isClosed = false

  constructor(
    private readonly reflector: Reflector,
    private readonly stats: CallRelay['stats'],
    private readonly onReady: (tag: number) => void
  ) {
    this.socket.on('error', (error) => logger.warn(`Call relay ${reflector.id}:`, error.message))
    this.socket.on('message', this.handlePacket)
    this.sayHello()
  }

  addPhone(tag: number, browserUser: () => string, onOpen: OnDoorOpen): void {
    if (this.isClosed || !tag || tag > 0xffffffff || this.doors.has(tag) || this.doors.size >= MAX_PHONE_ADDRESSES) return
    const sendToPhone = (data: Buffer, transport: Transport) => {
      this.stats.fromBrowser += 1
      this.stats.browserTransport = transport
      const header = Buffer.alloc(HEADER_BYTES)
      this.reflector.peerTag.copy(header, 0, 0, CALL_TAG_BYTES)
      header.writeUInt32LE(tag, CALL_TAG_BYTES)
      header.writeUInt32LE(this.tag, TAG_BYTES)
      header.writeUInt32BE(data.length, TAG_BYTES + 4)
      this.send(Buffer.concat([header, data, Buffer.alloc((4 - (data.length % 4)) % 4)]))
    }
    this.doors.set(tag, new BrowserDoor(browserUser, sendToPhone, onOpen))
  }

  close(): void {
    this.isClosed = true
    clearTimeout(this.timer)
    this.doors.forEach((door) => door.close())
    this.socket.close()
  }

  private send(packet: Buffer): void {
    if (!this.isClosed) this.socket.send(packet, this.reflector.port, this.reflector.host)
  }

  private sayHello(): void {
    const ownTag = Buffer.from(this.reflector.peerTag)
    ownTag.writeUInt32LE(this.tag, CALL_TAG_BYTES)
    this.send(Buffer.concat([ownTag, HELLO_BODY]))
    this.timer = setTimeout(() => this.sayHello(), this.isReady ? HELLO_INTERVAL_MS : FIRST_HELLO_INTERVAL_MS)
  }

  private readonly handlePacket = (packet: Buffer, from: { address: string; port: number }): void => {
    const { host, port, peerTag } = this.reflector
    if (from.address !== host || from.port !== port || packet.length < TAG_BYTES) return
    if (!packet.subarray(0, CALL_TAG_BYTES).equals(peerTag.subarray(0, CALL_TAG_BYTES))) return
    if (!this.isReady) {
      this.isReady = true
      this.onReady(this.tag)
    }
    if (packet.length <= HEADER_BYTES || packet.subarray(TAG_BYTES, TAG_BYTES + SERVICE_MARK.length).equals(SERVICE_MARK)) return
    const end = HEADER_BYTES + packet.readUInt32BE(TAG_BYTES + 4)
    if (end > packet.length) return
    this.stats.fromPhone += 1
    this.doors.get(packet.readUInt32LE(TAG_BYTES))?.sendToBrowser(packet.subarray(HEADER_BYTES, end))
  }
}

/** Where a packet of the browser came from, and the way back to it. */
interface BrowserPath {
  address: string
  transport: Transport
  send(data: Buffer): void
}

class BrowserDoor {
  private readonly udp: Socket = createSocket('udp4')
  private readonly tcp: Server = createServer((socket) => this.acceptTcp(socket))
  private readonly tcpSockets = new Set<TcpSocket>()
  private readonly browsers = new Set<string>()
  /** Which of the browser's paths asked: the answer must return the same way. */
  private readonly requests = new Map<string, BrowserPath>()
  private lastPath: BrowserPath | undefined
  private isClosed = false

  constructor(
    private readonly browserUser: () => string,
    private readonly sendToPhone: (data: Buffer, transport: Transport) => void,
    onOpen: OnDoorOpen
  ) {
    const warn = (error: Error) => logger.warn('Call relay for the browser:', error.message)
    this.udp.on('error', warn)
    this.udp.on('message', (data, { address, port }) => {
      this.handlePacket(data, { address: `${address}:${port}`, transport: 'udp', send: (answer) => this.udp.send(answer, port, address) })
    })
    this.udp.bind(0, () => {
      if (!this.isClosed) onOpen('udp', this.udp.address().port)
    })
    this.tcp.on('error', warn)
    this.tcp.maxConnections = MAX_TCP_CONNECTIONS
    this.tcp.listen(0, '0.0.0.0', () => {
      const address = this.tcp.address()
      if (address && typeof address === 'object') onOpen('tcp', address.port)
    })
  }

  sendToBrowser(data: Buffer): void {
    const path = (STUN_ANSWERS.includes(stunType(data)) && this.requests.get(stunId(data))) || this.lastPath
    if (path && !this.isClosed) path.send(data)
  }

  close(): void {
    this.isClosed = true
    this.udp.close()
    this.tcp.close()
    this.tcpSockets.forEach((socket) => socket.destroy())
  }

  /** Over TCP each packet has its length in front (RFC 4571). */
  private acceptTcp(socket: TcpSocket): void {
    const path: BrowserPath = {
      address: `tcp ${socket.remoteAddress}:${socket.remotePort}`,
      transport: 'tcp',
      send: (data) => {
        // Late sound is useless: when the browser cannot keep up, it is dropped as UDP would do.
        if (socket.destroyed || socket.writableLength > MAX_TCP_BACKLOG) return
        const length = Buffer.alloc(2)
        length.writeUInt16BE(data.length)
        socket.write(Buffer.concat([length, data]))
      },
    }
    let rest: Buffer = Buffer.alloc(0)
    this.tcpSockets.add(socket)
    socket.setNoDelay(true)
    socket.setTimeout(TCP_IDLE_MS, () => socket.destroy())
    socket.on('error', () => socket.destroy())
    socket.on('close', () => this.tcpSockets.delete(socket))
    socket.on('data', (chunk) => {
      // A string only comes after `setEncoding`
      rest = Buffer.concat([rest, chunk as Buffer])
      while (rest.length >= 2 && rest.length >= 2 + rest.readUInt16BE(0)) {
        const end = 2 + rest.readUInt16BE(0)
        // A stranger is cut off at the first packet.
        if (!this.handlePacket(rest.subarray(2, end), path)) return void socket.destroy()
        rest = rest.subarray(end)
      }
    })
  }

  private handlePacket(data: Buffer, path: BrowserPath): boolean {
    if (this.isClosed) return false
    const isRequest = stunType(data) === STUN_REQUEST
    if (!this.browsers.has(path.address)) {
      // The port is open to the network: only who knows the user name of this call's browser gets in.
      const user = this.browserUser()
      if (!isRequest || !user || !data.includes(`:${user}`)) return false
      this.browsers.add(path.address)
    }
    if (isRequest) {
      this.requests.set(stunId(data), path)
      if (this.requests.size > MAX_OPEN_REQUESTS) this.requests.delete(this.requests.keys().next().value!)
    }
    // The sound tells which path the browser chose; it keeps checking the others too.
    if (!this.lastPath || stunType(data) === 0) this.lastPath = path
    this.sendToPhone(data, path.transport)
    return true
  }
}
