import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { useEffect } from "react"
import { SWRConfig } from "swr"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import "@testing-library/jest-dom"

const LOCK_KEY = "crmfy:utel-softphone-lock"

const sip = vi.hoisted(() => {
  class Session {
    remoteIdentity = { uri: { user: "998901112233" as string | undefined } }
  }
  class Inviter extends Session {}
  type Delegate = Partial<
    Record<"onCallCreated" | "onCallReceived" | "onCallAnswered" | "onCallHangup", (session: Session) => void>
  > &
    Partial<Record<"onRegistered" | "onUnregistered" | "onServerDisconnect", () => void>>
  class SessionManager {
    static created: SessionManager[] = []
    /** Serverning REGISTER'ga javobi; register() o'zi so'rov yuborilganda tugaydi */
    static reply: "onRegistered" | "onUnregistered" | null = "onRegistered"
    delegate: Delegate | undefined
    connected = false
    connect = vi.fn(async () => {
      this.connected = true
    })
    disconnect = vi.fn(async () => {
      this.connected = false
    })
    register = vi.fn(async () => {
      if (SessionManager.reply) this.delegate?.[SessionManager.reply]?.()
    })
    unregister = vi.fn(async () => {})
    isConnected = () => this.connected
    call = vi.fn(async () => {
      this.delegate?.onCallCreated?.(new Inviter())
    })
    answer = vi.fn(async (session: Session) => this.delegate?.onCallAnswered?.(session))
    decline = vi.fn(async (session: Session) => this.delegate?.onCallHangup?.(session))
    hangup = vi.fn(async (session: Session) => this.delegate?.onCallHangup?.(session))

    constructor(_server: string, options: { delegate: Delegate }) {
      this.delegate = options.delegate
      SessionManager.created.push(this)
    }

    /** sip.js tartibi: avval onCallCreated, keyin onCallReceived */
    ring(caller?: string) {
      const session = new Session()
      session.remoteIdentity.uri.user = caller
      this.delegate?.onCallCreated?.(session)
      this.delegate?.onCallReceived?.(session)
      return session
    }
  }
  return { SessionManager, Inviter }
})

const tones = vi.hoisted(() => ({
  primeUtelCallAudio: vi.fn(),
  startUtelCallTone: vi.fn(),
  stopUtelCallTone: vi.fn(),
}))

vi.mock("sip.js", () => ({ Inviter: sip.Inviter, Web: { SessionManager: sip.SessionManager } }))
vi.mock("@/lib/client/utel-softphone/call-tones", () => tones)
vi.mock("@/lib/client/sound-manager", () => ({
  playNotificationSound: vi.fn(),
  showBrowserNotification: vi.fn(),
}))

import { UtelSoftphoneProvider, useUtelSoftphone } from "@/components/utel/UtelSoftphoneProvider"
import { showBrowserNotification } from "@/lib/client/sound-manager"

// Node 25+ o'zining localStorage'i jsdom'nikini yopib qo'yadi
const storage = new Map<string, string>()
let softphone: ReturnType<typeof useUtelSoftphone>
function Probe() {
  const value = useUtelSoftphone()
  useEffect(() => {
    softphone = value
  }, [value])
  return null
}

const enabledConfig = {
  enabled: true,
  wsUri: "wss://pbx.test/ws",
  domain: "pbx.test",
  extension: "100",
  sipUsername: "100",
  sipPassword: "test",
  displayName: "Operator",
}
let config: object
const getUserMedia = vi.fn()

function mount() {
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <UtelSoftphoneProvider>
        <Probe />
      </UtelSoftphoneProvider>
    </SWRConfig>
  )
}

beforeEach(async () => {
  vi.clearAllMocks()
  sip.SessionManager.created = []
  sip.SessionManager.reply = "onRegistered"
  config = enabledConfig
  getUserMedia.mockResolvedValue({ getTracks: () => [] })
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia } })
  storage.clear()
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ data: config })))
  )
  mount()
  await act(async () => void (await softphone.start()))
})

afterEach(async () => {
  cleanup()
  // unmount'dagi asinxron uzilish tugab, lock bo'shatilsin
  await vi.waitFor(() => expect(storage.has(LOCK_KEY)).toBe(false))
  vi.unstubAllGlobals()
})

it("declines a second incoming call and keeps control of the live one", async () => {
  const [manager] = sip.SessionManager.created
  let first!: object
  act(() => void (first = manager!.ring()))
  fireEvent.click(screen.getByRole("button", { name: "Javob berish" }))
  await waitFor(() => expect(softphone.status).toBe("in-call"))
  tones.startUtelCallTone.mockClear()

  let second!: object
  await act(async () => void (second = manager!.ring()))

  expect(manager!.decline).toHaveBeenCalledWith(second)
  expect(tones.startUtelCallTone).not.toHaveBeenCalled()
  expect(softphone.status).toBe("in-call")

  await act(() => softphone.hangup())
  expect(manager!.hangup).toHaveBeenCalledWith(first)
})

it("closes the old registration before reconnecting and still owns the tab lock", async () => {
  const [old] = sip.SessionManager.created
  old!.connected = false

  await act(async () => void (await Promise.all([softphone.start(), softphone.start()])))

  expect(sip.SessionManager.created).toHaveLength(2)
  expect(old!.unregister).toHaveBeenCalledTimes(1)
  expect(old!.disconnect).toHaveBeenCalledTimes(1)
  expect(old!.delegate).toBeUndefined()
  expect(softphone.status).toBe("ready")
  expect(storage.has(LOCK_KEY)).toBe(true)
})

it("keeps the call on screen when the registration reply arrives after dialing", async () => {
  const [manager] = sip.SessionManager.created
  await act(() => softphone.call("901112233"))
  act(() => manager!.delegate?.onRegistered?.())

  expect(softphone.status).toBe("calling")
})

it("redials over the same registration right after a call ended", async () => {
  const [manager] = sip.SessionManager.created
  await act(() => softphone.call("901112233"))
  await act(() => softphone.hangup())
  await act(async () => {
    const session = manager!.ring()
    manager!.delegate?.onCallHangup?.(session)
  })
  expect(softphone.status).toBe("ended")

  await act(() => softphone.call("901112233"))

  expect(sip.SessionManager.created).toHaveLength(1)
  expect(manager!.call).toHaveBeenCalledTimes(2)
  expect(softphone.status).toBe("calling")
})

it.each([
  ["hung up", () => softphone.hangup(), "ready"],
  ["switched off", () => softphone.stop(), "offline"],
] as const)("shows no error when an outgoing call is %s before it was sent", async (_name, end, status) => {
  const [manager] = sip.SessionManager.created
  // sip.js: INVITE yuborilmasdan bekor qilingan qo'ng'iroqda call() keyinroq xato bilan tugaydi
  let failCall!: (error: Error) => void
  manager!.call.mockImplementationOnce(() => {
    manager!.delegate?.onCallCreated?.(new sip.Inviter())
    return new Promise<void>((_resolve, reject) => (failCall = reject))
  })
  let calling!: Promise<void>
  await act(async () => void (calling = softphone.call("901112233")))
  expect(softphone.status).toBe("calling")

  await act(async () => {
    await end()
    failCall(new DOMException("closed", "InvalidStateError"))
    await calling
  })

  expect(softphone.status).toBe(status)
  expect(softphone.error).toBeNull()
})

it("reports a rejected registration and frees the tab lock", async () => {
  await act(() => softphone.stop())
  sip.SessionManager.reply = "onUnregistered"

  await act(async () => expect(await softphone.start()).toBe(false))

  expect(softphone.status).toBe("failed")
  expect(screen.getByRole("alert")).toHaveTextContent("SIP login va parolni tekshiring")
  expect(sip.SessionManager.created[1]!.disconnect).toHaveBeenCalled()
  expect(storage.has(LOCK_KEY)).toBe(false)
})

it("does not claim to be ready until the server accepts the registration", async () => {
  await act(() => softphone.stop())
  sip.SessionManager.reply = null
  let started!: Promise<boolean>
  await act(async () => void (started = softphone.start()))
  await waitFor(() => expect(sip.SessionManager.created[1]?.register).toHaveBeenCalled())
  expect(softphone.status).toBe("connecting")

  await act(async () => sip.SessionManager.created[1]!.delegate?.onRegistered?.())

  expect(await started).toBe(true)
  expect(softphone.status).toBe("ready")
})

it("keeps the failure on screen when the connection drops during a call and clears it after reconnecting", async () => {
  const [manager] = sip.SessionManager.created
  let session!: ReturnType<NonNullable<typeof manager>["ring"]>
  act(() => void (session = manager!.ring("901112233")))

  // sip.js tartibi: avval aloqa uzilgani, keyin yopilgan registratsiya va qo'ng'iroq
  act(() => {
    manager!.connected = false
    manager!.delegate?.onServerDisconnect?.()
    manager!.delegate?.onUnregistered?.()
    manager!.delegate?.onCallHangup?.(session)
  })
  expect(softphone.status).toBe("failed")
  expect(screen.getByRole("alert")).toHaveTextContent("aloqa uzildi")

  act(() => {
    manager!.connected = true
    manager!.delegate?.onRegistered?.()
  })
  expect(softphone.status).toBe("ready")
  expect(screen.queryByRole("alert")).toBeNull()
})

it("shows who is calling", () => {
  const [manager] = sip.SessionManager.created
  act(() => void manager!.ring("998901112233"))

  expect(screen.getByRole("dialog")).toHaveTextContent("998901112233")
  expect(showBrowserNotification).toHaveBeenCalledWith("Kiruvchi qo'ng'iroq", expect.stringContaining("998901112233"))
})

it("keeps the customer ringing and explains why when the microphone is blocked", async () => {
  const [manager] = sip.SessionManager.created
  getUserMedia.mockRejectedValue(new DOMException("denied", "NotAllowedError"))
  act(() => void manager!.ring())
  expect(screen.getByRole("dialog")).toHaveTextContent("Noma'lum raqam")

  await act(() => softphone.answer())

  expect(manager!.answer).not.toHaveBeenCalled()
  expect(manager!.decline).not.toHaveBeenCalled()
  expect(softphone.status).toBe("ringing")
  expect(screen.getByRole("alert")).toHaveTextContent("Mikrofon ochilmadi")
})

it("stays off when it is switched off while connecting", async () => {
  await act(() => softphone.stop())
  let release!: () => void
  vi.mocked(fetch).mockImplementationOnce(
    () => new Promise((resolve) => (release = () => resolve(new Response(JSON.stringify({ data: config })))))
  )
  let started!: Promise<boolean>
  await act(async () => void (started = softphone.start()))
  expect(softphone.status).toBe("connecting")

  await act(async () => {
    await softphone.stop()
    release()
    expect(await started).toBe(false)
  })

  expect(softphone.status).toBe("offline")
  expect(softphone.error).toBeNull()
  expect(sip.SessionManager.created).toHaveLength(1)
})

it("really switches the phone off when a failure is closed", async () => {
  const [manager] = sip.SessionManager.created
  act(() => manager!.delegate?.onUnregistered?.())
  expect(softphone.status).toBe("failed")

  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Yopish" })))

  expect(softphone.status).toBe("offline")
  expect(manager!.disconnect).toHaveBeenCalled()
  expect(storage.has(LOCK_KEY)).toBe(false)
})

it("frees the tab lock when the page is reloaded", () => {
  expect(storage.has(LOCK_KEY)).toBe(true)
  window.dispatchEvent(new Event("pagehide"))
  expect(storage.has(LOCK_KEY)).toBe(false)
})

it("offers the phone button only to employees with an extension", async () => {
  await act(() => softphone.stop())
  expect(screen.getByRole("button", { name: "UTEL telefonni yoqish" })).toBeInTheDocument()

  cleanup()
  config = { enabled: false, reason: "mapping_not_found" }
  mount()

  await waitFor(() => expect(softphone.config).toEqual(config))
  expect(screen.queryByRole("button", { name: "UTEL telefonni yoqish" })).toBeNull()
})
