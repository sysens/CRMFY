"use client"

import { toast } from "sonner"

import { CallRecorder } from "@/lib/client/call-recorder"
import { fetchWithCsrf } from "@/lib/client/fetch-with-csrf"

/**
 * Telegram orqali ovozli qo'ng'iroq. Ovoz brauzer bilan mijozning telefoni o'rtasida WebRTC orqali
 * boradi; server jiringlatadi, ulanish xabarlarini va kerak bo'lsa, shifrlangan ovozni o'tkazadi
 * (telegram-service/handlers/call.ts).
 * Holat modulda turadi: boshqa sahifaga o'tilganda qo'ng'iroq uzilmaydi.
 */

export interface CallContact {
  conversationId: string
  name: string
  avatarUrl?: string
}

export interface TelegramCallState {
  phase: "starting" | "calling" | "ringing" | "connecting" | "talking" | "ended"
  contact: CallContact
  isMuted: boolean
  isRecording?: boolean
  /** Suhbat boshlangan vaqt */
  talkingSince?: number
  /** Tugagan qo'ng'iroqning sababi */
  outcome?: string
  /** Qo'ng'iroq nega bo'lmagani: foydalanuvchi o'qib yopguncha oynada turadi */
  error?: string
}

type CallResult = { outcome: string } | { error: string }
type EndReason = "busy" | "missed" | "hangup" | "disconnect"
type SignalMessage =
  | { "@type": "offer" | "answer"; sdp: string }
  | { "@type": "candidate"; sdp: string; mid: string; mline: number }
type CallEvent =
  | { type: "started"; callId: string }
  | { type: "ringing" }
  | { type: "accepted"; iceServers: RTCIceServer[]; answeredAt: number }
  | { type: "signal"; message: SignalMessage }
  | { type: "ended"; reason: EndReason; error?: string }

const CONNECT_TIMEOUT_MS = 45_000
/** Natija o'qib olinguncha oyna shuncha turadi */
const RESULT_SHOWN_MS = 4_000
/** shortcut: suhbatning birinchi 50 daqiqasi yoziladi, undan uzuni 10 MB lik yuklash chegarasiga sig'maydi */
const MAX_RECORDING_MS = 50 * 60 * 1000
const SAVE_ATTEMPTS = 5
const CONNECTION_LOST = "Aloqa uzildi"
const NOT_CONNECTED = "Telefon ko'tarildi, lekin ovoz ulanmadi. Internetni tekshirib, qayta urinib ko'ring."

const OUTCOMES: Record<EndReason, string> = {
  busy: "Band yoki rad etildi",
  missed: "Javob bermadi",
  hangup: "Qo'ng'iroq tugadi",
  disconnect: CONNECTION_LOST,
}

let state: TelegramCallState | null = null
let current: TelegramCall | null = null
const listeners = new Set<() => void>()

function setState(next: TelegramCallState | null) {
  state = next
  listeners.forEach((listener) => listener())
}

export function subscribeToTelegramCall(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const getTelegramCall = (): TelegramCallState | null => state

export function isTelegramCallActive(call: TelegramCallState | null): boolean {
  return call !== null && call.phase !== "ended"
}

export function startTelegramCall(contact: CallContact): void {
  if (isTelegramCallActive(state)) return
  current = new TelegramCall(contact)
  void current.run()
}

export function endTelegramCall(): void {
  current?.hangUp()
}

/** Tugagan qo'ng'iroqning xabarini yopadi */
export function dismissTelegramCall(): void {
  if (!isTelegramCallActive(state)) setState(null)
}

export function toggleTelegramCallMute(): void {
  current?.toggleMute()
}

function describeStartError(error: unknown): string {
  const { name, message } = error as { name?: string; message?: string }
  if (name === "NotAllowedError") return "Mikrofonga ruxsat berilmagan. Brauzer sozlamasidan ruxsat bering"
  if (name === "NotFoundError") return "Mikrofon topilmadi"
  return message || CONNECTION_LOST
}

/** Sahifa yopilsa, saqlanmagan yozuv yo'qoladi: brauzer avval so'raydi */
const keepPage = (event: BeforeUnloadEvent) => event.preventDefault()

async function saveRecording(recorder: CallRecorder, url: string): Promise<void> {
  try {
    const body = await recorder.finish()
    for (let attempt = 1; ; attempt += 1) {
      const response = await fetchWithCsrf(url, { method: "POST", headers: { "Content-Type": body.type }, body }).catch(() => null)
      if (response?.ok) return
      if (attempt === SAVE_ATTEMPTS) throw new Error("The recording was not accepted")
      await new Promise((resolve) => setTimeout(resolve, attempt * 3_000))
    }
  } catch (error) {
    console.error("[telegram-call] Recording was not saved:", error)
    toast.error("Suhbat yozuvini saqlab bo'lmadi")
  } finally {
    window.removeEventListener("beforeunload", keepPage)
  }
}

/** Javobni qatorma-qator o'qiydi; bo'sh qatorlar aloqa uzilmasligi uchun yuboriladi */
async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<CallEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let rest = ""
  while (true) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (rest + decoder.decode(value, { stream: true })).split("\n")
    rest = lines.pop() ?? ""
    for (const line of lines) if (line) yield JSON.parse(line) as CallEvent
  }
}

class TelegramCall {
  private readonly request = new AbortController()
  private readonly audio = new Audio()
  private readonly url: string
  private microphone: MediaStream | undefined
  private connection: RTCPeerConnection | undefined
  private callId = ""
  private candidates: RTCIceCandidateInit[] = []
  private connectTimer = 0
  private recorder: CallRecorder | undefined
  private recordingTimer = 0
  private answeredAt = 0
  private isEnded = false

  constructor(contact: CallContact) {
    this.url = `/api/inbox/conversations/${contact.conversationId}/telegram/call`
    setState({ phase: "starting", contact, isMuted: false })
  }

  async run(): Promise<void> {
    window.addEventListener("pagehide", this.handlePageHide)
    try {
      // Avval mikrofon: ruxsat berilmagan bo'lsa, mijoz behuda jiringlamasin
      if (!navigator.mediaDevices) throw new Error("Bu brauzerda qo'ng'iroq qilib bo'lmaydi")
      this.microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      if (this.isEnded) return this.release()
      this.update({ phase: "calling" })

      const response = await fetchWithCsrf(this.url, { method: "POST", signal: this.request.signal })
      if (!response.ok || !response.body) {
        const answer = (await response.json().catch(() => ({}))) as { error?: string }
        throw new Error(answer.error || CONNECTION_LOST)
      }
      for await (const event of readEvents(response.body)) {
        await this.handleEvent(event).catch(() => this.dropConnection())
      }
      this.finish({ outcome: CONNECTION_LOST })
    } catch (error) {
      this.finish({ error: describeStartError(error) })
    }
  }

  hangUp(result: CallResult = { outcome: OUTCOMES.hangup }, reason: "hangup" | "disconnect" = "hangup"): void {
    if (this.isEnded) return
    // So'rovning uzilishi ham qo'ng'iroqni tugatadi; bu esa sababini aytadi
    this.post({ end: reason })
    this.finish(result)
  }

  private dropConnection(): void {
    this.hangUp(state?.talkingSince ? { outcome: CONNECTION_LOST } : { error: NOT_CONNECTED }, "disconnect")
  }

  toggleMute(): void {
    if (!state || this.isEnded) return
    const isMuted = !state.isMuted
    this.microphone?.getAudioTracks().forEach((track) => (track.enabled = !isMuted))
    this.update({ isMuted })
  }

  private readonly handlePageHide = () => this.hangUp()

  private update(changes: Partial<TelegramCallState>): void {
    if (state && !this.isEnded) setState({ ...state, ...changes })
  }

  private async handleEvent(event: CallEvent): Promise<void> {
    if (this.isEnded) return
    if (event.type === "started") this.callId = event.callId
    else if (event.type === "ringing") this.update({ phase: "ringing" })
    else if (event.type === "accepted") await this.connect(event)
    else if (event.type === "signal") await this.handleSignal(event.message)
    else if (event.type === "ended") this.finish(event.error ? { error: event.error } : { outcome: OUTCOMES[event.reason] })
  }

  private async connect({ iceServers, answeredAt }: Extract<CallEvent, { type: "accepted" }>): Promise<void> {
    this.update({ phase: "connecting" })
    this.answeredAt = answeredAt
    try {
      this.recorder = new CallRecorder(this.microphone!)
    } catch (error) {
      // Yoza olmaydigan brauzerda ham gaplashish mumkin
      console.warn("[telegram-call] The call will not be recorded:", error)
    }
    const connection = new RTCPeerConnection({
      iceServers,
      bundlePolicy: "max-bundle",
      rtcpMuxPolicy: "require",
    })
    this.connection = connection
    this.connectTimer = window.setTimeout(() => this.dropConnection(), CONNECT_TIMEOUT_MS)

    connection.onicecandidate = ({ candidate }) => {
      if (!candidate?.candidate) return
      this.post({
        message: {
          "@type": "candidate",
          sdp: candidate.candidate,
          mid: candidate.sdpMid ?? "0",
          mline: candidate.sdpMLineIndex ?? 0,
        },
      })
    }
    connection.ontrack = ({ track, streams }) => {
      if (track.kind !== "audio") return
      const stream = streams[0] ?? new MediaStream([track])
      this.audio.srcObject = stream
      void this.audio.play().catch(() => {})
      this.recorder?.setRemote(stream)
    }
    connection.onconnectionstatechange = () => {
      if (connection.connectionState === "connected") {
        window.clearTimeout(this.connectTimer)
        this.update({ phase: "talking", talkingSince: state?.talkingSince ?? Date.now() })
        this.startRecording()
      } else if (connection.connectionState === "failed") {
        this.dropConnection()
      }
    }

    // Telegram ilovalari shu kanalni kutadi
    connection.createDataChannel("data")
    for (const track of this.microphone!.getAudioTracks()) connection.addTrack(track, this.microphone!)
    await this.sendDescription(connection)
  }

  private startRecording(): void {
    // Aloqa tiklanganda ham "connected" keladi: yozuv davom etaveradi
    if (!this.recorder || this.recordingTimer) return
    this.recorder.start()
    window.addEventListener("beforeunload", keepPage)
    this.recordingTimer = window.setTimeout(() => {
      this.recorder?.pause()
      this.update({ isRecording: false })
    }, MAX_RECORDING_MS)
    this.update({ isRecording: true })
  }

  private async sendDescription(connection: RTCPeerConnection): Promise<void> {
    await connection.setLocalDescription()
    const { type, sdp } = connection.localDescription!
    this.post({ message: { "@type": type as "offer" | "answer", sdp } })
  }

  private async handleSignal(message: SignalMessage): Promise<void> {
    const { connection } = this
    if (!connection) return
    if (message["@type"] === "candidate") {
      this.candidates.push({ candidate: message.sdp, sdpMid: message.mid, sdpMLineIndex: message.mline })
    } else if (message["@type"] === "offer") {
      await connection.setRemoteDescription({ type: "offer", sdp: message.sdp })
      await this.sendDescription(connection)
    } else if (message["@type"] === "answer" && connection.signalingState === "have-local-offer") {
      await connection.setRemoteDescription({ type: "answer", sdp: message.sdp })
    }
    if (!connection.remoteDescription) return
    // Telegram o'z serverlarining brauzer tushunmaydigan manzillarini ham yuboradi: ular tashlab ketiladi
    for (const candidate of this.candidates.splice(0)) await connection.addIceCandidate(candidate).catch(() => {})
  }

  private post(body: { message: SignalMessage } | { end: "hangup" | "disconnect" }): void {
    if (!this.callId) return
    void fetchWithCsrf(`${this.url}/${this.callId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => {})
  }

  private finish(result: CallResult): void {
    if (this.isEnded) return
    this.update({ phase: "ended", ...result })
    this.isEnded = true
    this.release()
    if ("error" in result) return
    const ended = state
    window.setTimeout(() => {
      if (state === ended) setState(null)
    }, RESULT_SHOWN_MS)
  }

  private release(): void {
    window.removeEventListener("pagehide", this.handlePageHide)
    window.clearTimeout(this.connectTimer)
    window.clearTimeout(this.recordingTimer)
    if (this.recordingTimer) void saveRecording(this.recorder!, `${this.url}-recording?answeredAt=${this.answeredAt}`)
    else this.recorder?.close()
    this.request.abort()
    this.connection?.close()
    this.microphone?.getTracks().forEach((track) => track.stop())
    this.audio.srcObject = null
  }
}
