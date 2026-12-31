import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import "@testing-library/jest-dom"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const fetchWithCsrf = vi.hoisted(() => vi.fn())
vi.mock("@/lib/client/fetch-with-csrf", () => ({ fetchWithCsrf }))
const recorder = vi.hoisted(() => ({
  create: vi.fn(),
  setRemote: vi.fn(),
  start: vi.fn(),
  pause: vi.fn(),
  close: vi.fn(),
  finish: vi.fn(),
}))
vi.mock("@/lib/client/call-recorder", () => ({
  CallRecorder: class {
    constructor(microphone: unknown) {
      recorder.create(microphone)
      Object.assign(this, recorder)
    }
  },
}))
const toastError = vi.hoisted(() => vi.fn())
vi.mock("sonner", () => ({ toast: { error: toastError } }))

import { TelegramCallPanel } from "@/components/telegram-call/TelegramCallPanel"
import { dismissTelegramCall, endTelegramCall, getTelegramCall, isTelegramCallActive, startTelegramCall } from "@/lib/client/telegram-call"

class FakePeerConnection {
  static last: FakePeerConnection
  connectionState = "new"
  signalingState = "stable"
  localDescription: { type: string; sdp: string } | null = null
  remoteDescription: { type: string; sdp: string } | null = null
  onconnectionstatechange?: () => void
  onicecandidate?: (event: unknown) => void
  ontrack?: (event: unknown) => void
  addTrack = vi.fn()
  createDataChannel = vi.fn()
  addIceCandidate = vi.fn(async () => {})
  close = vi.fn()
  constructor(readonly config: RTCConfiguration) {
    FakePeerConnection.last = this
  }
  async setLocalDescription() {
    const type = this.signalingState === "have-remote-offer" ? "answer" : "offer"
    this.localDescription = { type, sdp: `local-${type}` }
    this.signalingState = type === "offer" ? "have-local-offer" : "stable"
  }
  async setRemoteDescription(description: { type: string; sdp: string }) {
    this.remoteDescription = description
    this.signalingState = description.type === "offer" ? "have-remote-offer" : "stable"
  }
  become(connectionState: string) {
    this.connectionState = connectionState
    this.onconnectionstatechange?.()
  }
}

const CONTACT = { conversationId: "conv-1", name: "Mijoz" }

describe("Telegram qo'ng'irog'i", () => {
  const track = { enabled: true, stop: vi.fn() }
  const getUserMedia = vi.fn()
  const posted = () =>
    fetchWithCsrf.mock.calls.filter(([url]) => String(url).endsWith("/call/call-1")).map(([, init]) => JSON.parse(init.body))
  let send: (event: unknown) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()
    track.enabled = true
    recorder.create.mockReset()
    recorder.finish.mockResolvedValue(new File(["ovoz"], "a.ogg", { type: "audio/ogg" }))
    getUserMedia.mockResolvedValue({ getAudioTracks: () => [track], getTracks: () => [track] })
    vi.stubGlobal("RTCPeerConnection", FakePeerConnection)
    vi.stubGlobal("Audio", class { srcObject = null; play = async () => {} })
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
    fetchWithCsrf.mockImplementation(async (url: string) => {
      if (!url.endsWith("/telegram/call")) return Response.json({ success: true })
      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
      const writer = writable.getWriter()
      const encoder = new TextEncoder()
      send = async (event) => {
        // Qator ikki bo'lakda kelsa ham buzilmasligi kerak
        const line = `\n${JSON.stringify(event)}\n`
        await writer.write(encoder.encode(line.slice(0, 7)))
        await writer.write(encoder.encode(line.slice(7)))
      }
      return new Response(readable)
    })
    render(<TelegramCallPanel />)
  })

  afterEach(async () => {
    await act(async () => endTelegramCall())
    act(() => dismissTelegramCall())
    cleanup()
    vi.unstubAllGlobals()
  })

  async function connectCall() {
    await act(async () => startTelegramCall(CONTACT))
    await act(() => send({ type: "started", callId: "call-1" }))
    await act(() => send({ type: "accepted", iceServers: [{ urls: "stun:10.0.0.2:1400" }], answeredAt: 1_800_000_000 }))
    await waitFor(() => expect(posted()).toEqual([{ message: { "@type": "offer", sdp: "local-offer" } }]))
    return FakePeerConnection.last
  }

  it("jiringlatadi, ulaydi va gaplashilgan vaqtni ko'rsatadi", async () => {
    await act(async () => startTelegramCall(CONTACT))
    expect(screen.getByText("Mijoz")).toBeInTheDocument()
    expect(screen.getByText("Chaqirilmoqda…")).toBeInTheDocument()
    await act(() => send({ type: "started", callId: "call-1" }))
    await act(() => send({ type: "ringing" }))
    await waitFor(() => expect(screen.getByText("Jiringlayapti…")).toBeInTheDocument())
    await act(() => send({ type: "accepted", iceServers: [{ urls: "stun:10.0.0.2:1400" }], answeredAt: 1_800_000_000 }))
    await waitFor(() => expect(posted()).toHaveLength(1))

    const connection = FakePeerConnection.last
    expect(connection.config).toMatchObject({ iceServers: [{ urls: "stun:10.0.0.2:1400" }] })
    expect(connection.createDataChannel).toHaveBeenCalledWith("data")

    // Javobdan oldin kelgan manzil javobdan keyin qo'shiladi
    await act(() => send({ type: "signal", message: { "@type": "candidate", sdp: "candidate:1", mid: "0", mline: 0 } }))
    expect(connection.addIceCandidate).not.toHaveBeenCalled()
    await act(() => send({ type: "signal", message: { "@type": "answer", sdp: "remote-answer" } }))
    await waitFor(() =>
      expect(connection.addIceCandidate).toHaveBeenCalledWith({ candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 })
    )

    act(() => connection.become("connected"))
    expect(screen.getByRole("timer")).toHaveTextContent("0:00")
  })

  const recordings = () => fetchWithCsrf.mock.calls.filter(([url]) => String(url).includes("/call-recording"))

  it("suhbatni yozib oladi va tugagach saqlaydi, mijozga bu haqda hech narsa yubormaydi", async () => {
    const connection = await connectCall()
    expect(recorder.start).not.toHaveBeenCalled()
    const remote = {}
    act(() => connection.ontrack?.({ track: { kind: "audio" }, streams: [remote] }))
    expect(recorder.setRemote).toHaveBeenCalledWith(remote)

    act(() => connection.become("connected"))
    act(() => connection.become("disconnected"))
    act(() => connection.become("connected"))
    expect(recorder.start).toHaveBeenCalledOnce()
    expect(screen.getByRole("img", { name: "Suhbat yozib olinmoqda" })).toBeInTheDocument()
    const closing = new Event("beforeunload", { cancelable: true })
    window.dispatchEvent(closing)
    expect(closing.defaultPrevented).toBe(true)
    expect(posted()).toEqual([{ message: { "@type": "offer", sdp: "local-offer" } }])

    await act(async () => endTelegramCall())
    await waitFor(() => expect(recordings()).toHaveLength(1))
    const [url, init] = recordings()[0]
    expect(url).toBe("/api/inbox/conversations/conv-1/telegram/call-recording?answeredAt=1800000000")
    expect(init).toMatchObject({ method: "POST", headers: { "Content-Type": "audio/ogg" }, body: expect.any(File) })
    expect(posted().at(-1)).toEqual({ end: "hangup" })
    const later = new Event("beforeunload", { cancelable: true })
    await waitFor(() => expect(window.dispatchEvent(later)).toBe(true))
  })

  it("yozuv saqlanmasa qayta urinadi, umuman saqlanmasa aytadi", async () => {
    const answer = fetchWithCsrf.getMockImplementation()!
    fetchWithCsrf.mockImplementation(async (url: string) =>
      url.includes("/call-recording") ? Response.json({ error: "x" }, { status: 503 }) : answer(url)
    )
    const connection = await connectCall()
    act(() => connection.become("connected"))
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    try {
      await act(async () => endTelegramCall())
      await act(() => vi.advanceTimersByTimeAsync(60_000))
      expect(recordings()).toHaveLength(5)
      expect(toastError).toHaveBeenCalledWith("Suhbat yozuvini saqlab bo'lmadi")
    } finally {
      vi.useRealTimers()
    }
  })

  it("ovoz ulanmagan qo'ng'iroqni yozmaydi, yoza olmaydigan brauzerda esa gaplashtiraveradi", async () => {
    await connectCall()
    await act(async () => endTelegramCall())
    expect(recorder.close).toHaveBeenCalled()
    expect(recordings()).toHaveLength(0)

    vi.spyOn(console, "warn").mockImplementation(() => {})
    recorder.create.mockImplementation(() => {
      throw new Error("Recording is not supported")
    })
    fetchWithCsrf.mockClear()
    const connection = await connectCall()
    act(() => connection.become("connected"))
    expect(screen.getByRole("timer")).toBeInTheDocument()
    expect(screen.queryByRole("img", { name: "Suhbat yozib olinmoqda" })).toBeNull()
    await act(async () => endTelegramCall())
    expect(recordings()).toHaveLength(0)
  })

  it("mijoz ilovasi qayta kelishuv so'rasa, javob beradi", async () => {
    await connectCall()
    await act(() => send({ type: "signal", message: { "@type": "offer", sdp: "remote-offer" } }))
    await waitFor(() => expect(posted().at(-1)).toEqual({ message: { "@type": "answer", sdp: "local-answer" } }))
  })

  it("mikrofonni o'chiradi va tugatganda hammasini yopadi", async () => {
    const connection = await connectCall()
    fireEvent.click(screen.getByRole("button", { name: "Mikrofonni o'chirish" }))
    expect(track.enabled).toBe(false)
    fireEvent.click(screen.getByRole("button", { name: "Mikrofonni yoqish" }))
    expect(track.enabled).toBe(true)

    fireEvent.click(screen.getByRole("button", { name: "Qo'ng'iroqni tugatish" }))
    expect(posted().at(-1)).toEqual({ end: "hangup" })
    expect(connection.close).toHaveBeenCalled()
    expect(track.stop).toHaveBeenCalled()
    expect(isTelegramCallActive(getTelegramCall())).toBe(false)
    expect(screen.getByText("Qo'ng'iroq tugadi")).toBeInTheDocument()
  })

  it("bo'lmagan qo'ng'iroqning sababi o'qib yopilguncha oynada turadi", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] })
    try {
      await act(async () => startTelegramCall(CONTACT))
      await act(() => send({ type: "ended", reason: "disconnect", error: "Maxfiylik sozlamalari qabul qilmaydi." }))
      await act(async () => vi.advanceTimersByTime(60_000))

      expect(screen.getByRole("alertdialog", { name: "Telegram" })).toHaveTextContent(
        "Kechirasiz, Mijoz bilan bog'lanib bo'lmadi. Maxfiylik sozlamalari qabul qilmaydi."
      )
      fireEvent.click(screen.getByRole("button", { name: "OK" }))
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
      expect(getTelegramCall()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([
    ["ulanmasidan", false, /ovoz ulanmadi/],
    ["gaplashayotganda", true, /^Aloqa uzildi$/],
  ])("aloqa %s uzilganini aytadi", async (_name, isTalking, text) => {
    const connection = await connectCall()
    if (isTalking) act(() => connection.become("connected"))
    act(() => connection.become("failed"))
    expect(posted().at(-1)).toEqual({ end: "disconnect" })
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it("mikrofonga ruxsat bo'lmasa, mijozni jiringlatmaydi", async () => {
    getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"))
    await act(async () => startTelegramCall(CONTACT))
    expect(screen.getByText(/Mikrofonga ruxsat berilmagan/)).toBeInTheDocument()
    expect(fetchWithCsrf).not.toHaveBeenCalled()
  })

  it("rad etilgan qo'ng'iroqning sababini aytadi", async () => {
    await act(async () => startTelegramCall(CONTACT))
    await act(() => send({ type: "ended", reason: "busy" }))
    await waitFor(() => expect(screen.getByText("Band yoki rad etildi")).toBeInTheDocument())
  })
})
