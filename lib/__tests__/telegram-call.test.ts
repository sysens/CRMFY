import { createDiffieHellman, createHash, getDiffieHellman, randomBytes } from "node:crypto"
import { createSocket, type RemoteInfo, type Socket } from "node:dgram"
import { EventEmitter } from "node:events"
import { connect } from "node:net"
import type * as http from "node:http"
import bigInt from "big-integer"
import { Api, type TelegramClient } from "telegram"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { handleCall, handleCallSignal } from "../../telegram-service/handlers/call"
import { activeClients } from "../../telegram-service/state"
import type { CallCandidate } from "../../telegram-service/utils/call-relay"
import { CallSignaling } from "../../telegram-service/utils/call-signaling"

vi.mock("../../telegram-service/config", () => ({ API_ID: 1, API_HASH: "hash", prisma: {} }))

describe("call signalling", () => {
  function connect(options: { drop?: (index: number) => boolean } = {}) {
    const key = randomBytes(256)
    const received: Record<"caller" | "callee", string[]> = { caller: [], callee: [] }
    let sentCount = 0
    const deliver = (to: () => CallSignaling, inbox: string[]) => (packet: Buffer) => {
      if (options.drop?.(sentCount++)) return
      inbox.push(...to().receive(packet).map(String))
    }
    const caller: CallSignaling = new CallSignaling(key, true, deliver(() => callee, received.callee))
    const callee: CallSignaling = new CallSignaling(key, false, deliver(() => caller, received.caller))
    return { caller, callee, received }
  }

  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it("carries messages both ways, each of them once", () => {
    const { caller, callee, received } = connect()
    caller.send(Buffer.from("offer"))
    callee.send(Buffer.from("answer"))
    caller.send(Buffer.from("candidate"))
    vi.advanceTimersByTime(60_000)
    expect(received).toEqual({ callee: ["offer", "candidate"], caller: ["answer"] })
  })

  it("repeats what was lost on the way until it arrives", () => {
    const { caller, received } = connect({ drop: (index) => index < 2 })
    caller.send(Buffer.from("offer"))
    expect(received.callee).toEqual([])
    vi.advanceTimersByTime(10_000)
    expect(received.callee).toEqual(["offer"])
  })

  it("does not accept a changed, repeated or foreign packet", () => {
    const packets: Buffer[] = []
    const key = randomBytes(256)
    new CallSignaling(key, true, (packet) => packets.push(packet)).send(Buffer.from("offer"))
    const [packet] = packets
    const callee = new CallSignaling(key, false, () => {})
    const changed = Buffer.from(packet)
    changed[changed.length - 1] ^= 1

    expect(callee.receive(changed)).toEqual([])
    expect(new CallSignaling(randomBytes(256), false, () => {}).receive(packet)).toEqual([])
    expect(new CallSignaling(key, true, () => {}).receive(packet)).toEqual([])
    expect(callee.receive(packet).map(String)).toEqual(["offer"])
    expect(callee.receive(packet)).toEqual([])
    expect(callee.receive(Buffer.alloc(3))).toEqual([])
  })
})

/** The customer's side: answers the requests the way Telegram and the customer's app do. */
function fakeTelegram(options: { onRing?: "accept" | "decline" | "silent" | Error; reflectorPort?: number } = {}) {
  const prime = getDiffieHellman("modp14").getPrime()
  const customer = createDiffieHellman(prime, 2)
  customer.generateKeys()
  const ids = { id: bigInt(77), accessHash: bigInt(88), date: 0, adminId: bigInt(1), participantId: bigInt(42) }
  const requests: { className: string }[] = []
  const handlers = new Set<(update: unknown) => void>()
  const update = (phoneCall: Api.TypePhoneCall) => handlers.forEach((handler) => handler(new Api.UpdatePhoneCall({ phoneCall })))
  let gAHash = Buffer.alloc(0)
  let signaling: CallSignaling | undefined
  const customerReceived: unknown[] = []

  const client = {
    connected: true,
    getInputEntity: vi.fn(async () => new Api.InputPeerUser({ userId: bigInt(42), accessHash: bigInt(7) })),
    addEventHandler: (handler: (update: unknown) => void) => handlers.add(handler),
    removeEventHandler: (handler: (update: unknown) => void) => handlers.delete(handler),
    invoke: vi.fn(async (request: Api.AnyRequest) => {
      requests.push(request)
      if (request instanceof Api.messages.GetDhConfig) {
        return new Api.messages.DhConfig({ g: 2, p: prime, version: 1, random: Buffer.alloc(0) })
      }
      if (request instanceof Api.phone.RequestCall) {
        if (options.onRing instanceof Error) throw options.onRing
        gAHash = request.gAHash
        const { protocol } = request
        setTimeout(() => {
          if (options.onRing === "silent") return
          update(new Api.PhoneCallWaiting({ ...ids, protocol, receiveDate: 1 }))
          if (options.onRing === "decline") {
            update(new Api.PhoneCallDiscarded({ id: ids.id, reason: new Api.PhoneCallDiscardReasonBusy() }))
          } else {
            update(new Api.PhoneCallAccepted({ ...ids, protocol, gB: customer.getPublicKey() }))
          }
        }, 5)
        return new Api.phone.PhoneCall({ phoneCall: new Api.PhoneCallWaiting({ ...ids, protocol }), users: [] })
      }
      if (request instanceof Api.phone.ConfirmCall) {
        expect(createHash("sha256").update(request.gA).digest().equals(gAHash)).toBe(true)
        const key = customer.computeSecret(request.gA)
        const fingerprint = createHash("sha1").update(key).digest().readBigInt64LE(12)
        expect(request.keyFingerprint.toString()).toBe(fingerprint.toString())
        signaling = new CallSignaling(key, false, (data) =>
          handlers.forEach((handler) => handler(new Api.UpdatePhoneCallSignalingData({ phoneCallId: ids.id, data })))
        )
        const phoneCall = new Api.PhoneCall({
          ...ids,
          p2pAllowed: false,
          gAOrB: customer.getPublicKey(),
          keyFingerprint: request.keyFingerprint,
          protocol: request.protocol,
          startDate: 1_800_000_000,
          connections: [
            new Api.PhoneConnection({ tcp: true, id: bigInt(1), ip: "127.0.0.1", ipv6: "", port: 1, peerTag: PEER_TAG }),
            ...(options.reflectorPort
              ? [new Api.PhoneConnection({ id: bigInt(9), ip: "127.0.0.1", ipv6: "", port: options.reflectorPort, peerTag: PEER_TAG })]
              : []),
            new Api.PhoneConnectionWebrtc({ turn: true, stun: true, id: bigInt(2), ip: "turn.example.com", ipv6: "::1", port: 1400, username: "u", password: "p" }),
          ],
        })
        return new Api.phone.PhoneCall({ phoneCall, users: [] })
      }
      if (request instanceof Api.phone.SendSignalingData) {
        customerReceived.push(...signaling!.receive(request.data).map((data) => JSON.parse(String(data))))
      }
      return true
    }),
  }
  activeClients.set("acc-1", client as unknown as TelegramClient)
  return {
    requests: (type: string) => requests.filter(({ className }) => className === type),
    customerReceived,
    sendFromCustomer: (message: unknown) => signaling!.send(Buffer.from(JSON.stringify(message))),
    handlers,
  }
}

function openCall() {
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false,
    events: [] as Record<string, unknown>[],
    writeHead: vi.fn(),
    write(line: string) {
      if (line.trim()) this.events.push(JSON.parse(line))
    },
    end() {
      this.writableEnded = true
      this.emit("close")
    },
  })
  const done = handleCall(res as unknown as http.ServerResponse, new URLSearchParams({ channelAccountId: "acc-1", chatId: "42" }))
  const last = () => res.events.at(-1)
  const types = () => res.events.map(({ type }) => type)
  return { res, done, last, types }
}

const PEER_TAG = Buffer.from("00112233445566778899aabb00000000", "hex")

/** Telegram's relay: remembers who said hello and hands each packet to the one whose tag it carries. */
async function startReflector() {
  const members = new Map<string, RemoteInfo>()
  const socket = createSocket("udp4")
  socket.on("message", (packet, from) => {
    const tag = packet.toString("hex", 0, 16)
    if (packet.subarray(16, 28).equals(Buffer.alloc(12, 0xff))) {
      members.set(tag, from)
      socket.send(Buffer.concat([packet.subarray(0, 16), Buffer.alloc(24, 0xff)]), from.port, from.address)
      return
    }
    const to = members.get(tag)
    if (to) socket.send(packet, to.port, to.address)
  })
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve))
  return { socket, port: socket.address().port }
}

/** A UDP socket that remembers what it got. */
async function openSocket() {
  const socket = createSocket("udp4")
  const got: Buffer[] = []
  socket.on("message", (packet) => got.push(packet))
  await new Promise<void>((resolve) => socket.bind(0, resolve))
  return { socket, got }
}

/** A STUN message: `type`, an id of 12 letters, and the user name if there is one. */
function stun(type: number, id: string, user = "") {
  const head = Buffer.alloc(8)
  head.writeUInt16BE(type)
  head.writeUInt32BE(0x2112a442, 4)
  return Buffer.concat([head, Buffer.from(id), Buffer.from(user)])
}

const signalQuery = (callId: unknown, channelAccountId = "acc-1") => new URLSearchParams({ callId: String(callId), channelAccountId })

describe("telegram-service call", () => {
  afterEach(() => {
    vi.useRealTimers()
    activeClients.clear()
  })

  it("rings, agrees on the key, and passes the set-up messages both ways", async () => {
    const telegram = fakeTelegram()
    const call = openCall()
    await vi.waitFor(() => expect(call.types()).toEqual(["started", "ringing", "accepted"]))

    expect(call.last()).toEqual({
      type: "accepted",
      iceServers: [
        { urls: "stun:turn.example.com:1400" },
        { urls: "turn:turn.example.com:1400", username: "u", credential: "p" },
        { urls: "stun:[::1]:1400" },
        { urls: "turn:[::1]:1400", username: "u", credential: "p" },
      ],
      answeredAt: 1_800_000_000,
    })

    const offer = { "@type": "offer" as const, sdp: "v=0" }
    const { callId } = call.res.events[0]
    expect(handleCallSignal(signalQuery(callId, "acc-2"), { message: offer })).toBe(false)
    expect(handleCallSignal(signalQuery(callId), { message: offer })).toBe(true)
    expect(telegram.customerReceived).toEqual([offer])
    telegram.sendFromCustomer({ "@type": "answer", sdp: "v=1" })
    expect(call.last()).toEqual({ type: "signal", message: { "@type": "answer", sdp: "v=1" } })

    expect(handleCallSignal(signalQuery(callId), { end: "hangup" })).toBe(true)
    expect(call.last()).toEqual({ type: "ended", reason: "hangup" })
    expect(telegram.requests("phone.DiscardCall")).toMatchObject([{ reason: { className: "PhoneCallDiscardReasonHangup" } }])
    expect(telegram.handlers.size).toBe(0)
    expect(handleCallSignal(signalQuery(callId), { message: offer })).toBe(false)
    expect(handleCallSignal(signalQuery(callId), { end: "hangup" })).toBe(true)
  })

  it("bridges the browser and the phone through Telegram's relay when a direct connection is not allowed", async () => {
    const reflector = await startReflector()
    const sockets: Socket[] = [reflector.socket]
    const telegram = fakeTelegram({ reflectorPort: reflector.port })
    const call = openCall()
    try {
      await vi.waitFor(() => expect(call.types()).toContain("accepted"))
      const { callId } = call.res.events[0]
      const signal = (message: object) => handleCallSignal(signalQuery(callId), { message } as never)

      // Nothing that tells the operator's address leaves, except addresses on relays.
      signal({ "@type": "offer", sdp: "v=0\r\nc=IN IP4 192.168.7.7\r\na=ice-ufrag:BRWS\r\na=candidate:1 1 udp 1 192.168.7.7 5 typ host\r\na=mid:0\r\n" })
      signal({ "@type": "candidate", sdp: "candidate:1 1 udp 1 192.168.7.7 5 typ host", mid: "0", mline: 0 })
      signal({ "@type": "candidate", sdp: "candidate:2 1 udp 1 5.5.5.5 6 typ relay raddr 192.168.7.7 rport 5 generation 0", mid: "0", mline: 0 })
      await vi.waitFor(() => expect(telegram.customerReceived).toHaveLength(3))
      expect(JSON.stringify(telegram.customerReceived)).not.toContain("192.168.7.7")
      expect(telegram.customerReceived).toContainEqual({ "@type": "offer", sdp: "v=0\r\nc=IN IP4 0.0.0.0\r\na=ice-ufrag:BRWS\r\na=mid:0\r\n" })
      const ours = telegram.customerReceived.map((message) => (message as { sdp: string }).sdp).find((sdp) => sdp.includes("reflector"))!
      // The relay over TCP is counted too, so this one is the second.
      const [, bridgeTag] = ours.match(new RegExp(`reflector-2-(\\d+)\\.reflector ${reflector.port} typ relay`))!

      const phone = await openSocket()
      sockets.push(phone.socket)
      const phoneTag = 0xfedcba98
      const tagOf = (tag: number) => {
        const bytes = Buffer.from(PEER_TAG)
        bytes.writeUInt32LE(tag, 12)
        return bytes
      }
      phone.socket.send(Buffer.concat([tagOf(phoneTag), Buffer.alloc(24, 0xff)]), reflector.port, "127.0.0.1")
      const sendFromPhone = (data: Buffer) => {
        const numbers = Buffer.alloc(8)
        numbers.writeUInt32LE(phoneTag)
        numbers.writeUInt32BE(data.length, 4)
        phone.socket.send(Buffer.concat([tagOf(Number(bridgeTag)), numbers, data]), reflector.port, "127.0.0.1")
      }
      telegram.sendFromCustomer({ "@type": "candidate", sdp: `candidate:1 1 udp 777 reflector-2-${phoneTag}.reflector ${reflector.port} typ relay generation 0`, mid: "0", mline: 0 })
      const doorFor = (pattern: RegExp) => {
        const sdps = call.res.events.map((event) => (event as { message?: CallCandidate }).message?.sdp ?? "")
        const [found] = sdps.filter((sdp) => pattern.test(sdp))
        expect(found).toBeDefined()
        return Number(found.split(" ")[5])
      }
      const door = await vi.waitFor(() => doorFor(/^candidate:\S+ 1 udp 777 127\.0\.0\.1 \d+ typ host/))
      const tcpDoor = await vi.waitFor(() => doorFor(/^candidate:\S+ 1 tcp 388 127\.0\.0\.1 \d+ typ host tcptype passive/))

      const [first, second, stranger] = [await openSocket(), await openSocket(), await openSocket()]
      sockets.push(first.socket, second.socket, stranger.socket)
      stranger.socket.send(stun(1, "stranger-id-", "PHNE:XXXX"), door, "127.0.0.1")
      stranger.socket.send(Buffer.from("junk"), door, "127.0.0.1")
      first.socket.send(stun(1, "first-id----", "PHNE:BRWS"), door, "127.0.0.1")
      await vi.waitFor(() => expect(phone.got).toHaveLength(2))
      second.socket.send(stun(1, "second-id---", "PHNE:BRWS"), door, "127.0.0.1")
      await vi.waitFor(() => expect(phone.got).toHaveLength(3))
      const [, request] = phone.got
      expect(request.readUInt32LE(16)).toBe(Number(bridgeTag))
      expect(request.subarray(24, 24 + request.readUInt32BE(20))).toEqual(stun(1, "first-id----", "PHNE:BRWS"))
      expect(String(Buffer.concat(phone.got))).not.toContain("stranger")

      // An answer returns to the address that asked, the rest goes where the browser sends sound from.
      second.socket.send(Buffer.from("operator"), door, "127.0.0.1")
      await vi.waitFor(() => expect(phone.got).toHaveLength(4))
      sendFromPhone(stun(0x0101, "first-id----"))
      await vi.waitFor(() => expect(first.got).toEqual([stun(0x0101, "first-id----")]))
      sendFromPhone(Buffer.from("sound"))
      await vi.waitFor(() => expect(second.got.map(String)).toEqual(["sound"]))
      expect(stranger.got).toEqual([])

      // A VPN extension may leave WebRTC only TCP: each packet has its length in front and may come in pieces.
      const framed = (data: Buffer) => Buffer.concat([Buffer.from([data.length >> 8, data.length & 0xff]), data])
      const strangerTcp = connect(tcpDoor, "127.0.0.1")
      const isCutOff = new Promise((resolve) => strangerTcp.on("close", resolve))
      strangerTcp.on("error", () => {}).write(framed(stun(1, "stranger-id-", "PHNE:XXXX")))
      await isCutOff
      const browser = connect(tcpDoor, "127.0.0.1")
      const fromBridge: Buffer[] = []
      browser.on("data", (chunk: Buffer) => fromBridge.push(chunk))
      const packets = Buffer.concat([framed(stun(1, "tcp-id------", "PHNE:BRWS")), framed(Buffer.from("tcp operator"))])
      browser.write(packets.subarray(0, 9))
      await new Promise((resolve) => setTimeout(resolve, 20))
      browser.write(packets.subarray(9))
      await vi.waitFor(() => expect(phone.got).toHaveLength(6))
      sendFromPhone(Buffer.from("tcp sound"))
      await vi.waitFor(() => expect(Buffer.concat(fromBridge)).toEqual(framed(Buffer.from("tcp sound"))))
      const isClosed = new Promise((resolve) => browser.on("close", resolve))
      call.res.emit("close")
      await isClosed
    } finally {
      call.res.emit("close")
      sockets.forEach((socket) => socket.close())
    }
  })

  it("says that the customer declined", async () => {
    const telegram = fakeTelegram({ onRing: "decline" })
    const call = openCall()
    await vi.waitFor(() => expect(call.last()).toEqual({ type: "ended", reason: "busy" }))
    expect(telegram.requests("phone.DiscardCall")).toHaveLength(0)
  })

  it("stops ringing when the operator closes the page or nobody's phone answers", async () => {
    const telegram = fakeTelegram({ onRing: "silent" })
    const closed = openCall()
    await closed.done
    closed.res.emit("close")
    expect(telegram.requests("phone.DiscardCall")).toMatchObject([{ reason: { className: "PhoneCallDiscardReasonMissed" } }])

    vi.useFakeTimers()
    const unanswered = openCall()
    await unanswered.done
    vi.advanceTimersByTime(21_000)
    expect(unanswered.last()).toEqual({ type: "ended", reason: "missed" })
    expect(telegram.requests("phone.DiscardCall")).toHaveLength(2)
  })

  it("explains a refusal and does not let one account make two calls at once", async () => {
    fakeTelegram({ onRing: new Error("403: USER_PRIVACY_RESTRICTED (caused by phone.RequestCall)") })
    const refused = openCall()
    await refused.done
    expect(refused.last()).toMatchObject({ type: "ended", error: expect.stringContaining("maxfiylik") })

    fakeTelegram({ onRing: "silent" })
    const first = openCall()
    await first.done
    const second = openCall()
    await second.done
    expect(second.last()).toMatchObject({ type: "ended", reason: "busy" })
    first.res.emit("close")
  })
})
