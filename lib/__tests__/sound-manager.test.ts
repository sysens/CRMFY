import { beforeEach, describe, expect, it, vi } from "vitest"

class MemoryStorage implements Storage {
  private readonly store = new Map<string, string>()

  get length(): number {
    return this.store.size
  }

  clear(): void {
    this.store.clear()
  }

  getItem(key: string): string | null {
    return this.store.get(key) ?? null
  }

  key(index: number): string | null {
    return [...this.store.keys()][index] ?? null
  }

  removeItem(key: string): void {
    this.store.delete(key)
  }

  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

class NotificationMock {
  static permission: NotificationPermission = "granted"
  static instances: NotificationMock[] = []

  onclick: ((this: Notification, ev: Event) => void) | null = null

  constructor(
    public readonly title: string,
    public readonly options?: NotificationOptions
  ) {
    NotificationMock.instances.push(this)
  }

  close(): void {}

  static requestPermission(): Promise<NotificationPermission> {
    return Promise.resolve(NotificationMock.permission)
  }
}

class ThrowingAudioContext {
  constructor() {
    throw new Error("AudioContext should not be created when muted")
  }
}

function setupBrowserEnvironment() {
  const storage = new MemoryStorage()
  const windowStub = {
    localStorage: storage,
    dispatchEvent: vi.fn(),
    focus: vi.fn(),
    AudioContext: ThrowingAudioContext as typeof AudioContext,
  } as Window & typeof globalThis
  Object.assign(windowStub, {
    Notification: NotificationMock as typeof Notification,
  })

  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: windowStub,
  })
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: storage,
  })
  Object.defineProperty(globalThis, "Notification", {
    configurable: true,
    value: NotificationMock,
  })

  NotificationMock.instances = []
}

describe("sound manager", () => {
  beforeEach(() => {
    vi.resetModules()
    setupBrowserEnvironment()
  })

  it("suppresses browser notifications when global mute is enabled", async () => {
    const soundManager = await import("@/lib/client/sound-manager")

    soundManager.setGlobalMute(true)
    soundManager.showBrowserNotification("Yangi xabar", "Matn", undefined, "conv-1")

    expect(NotificationMock.instances).toHaveLength(0)
  })

  it("suppresses per-conversation notification sound and browser notice", async () => {
    const soundManager = await import("@/lib/client/sound-manager")

    soundManager.toggleConversationMute("conv-99")

    expect(soundManager.isConversationMuted("conv-99")).toBe(true)
    expect(() => soundManager.playNotificationSound("conv-99")).not.toThrow()

    soundManager.showBrowserNotification("Yangi xabar", "Matn", undefined, "conv-99")

    expect(NotificationMock.instances).toHaveLength(0)
  })

  it("shows browser notification for active conversations when not muted", async () => {
    const soundManager = await import("@/lib/client/sound-manager")

    soundManager.showBrowserNotification("Yangi xabar", "Matn", undefined, "conv-1")

    expect(NotificationMock.instances).toHaveLength(1)
    expect(NotificationMock.instances[0]?.title).toBe("Yangi xabar")
  })

  it("asks for the notification permission on the first click, not on load", async () => {
    const page = new EventTarget()
    Object.assign(window, {
      addEventListener: page.addEventListener.bind(page),
      removeEventListener: page.removeEventListener.bind(page),
    })
    const request = vi.spyOn(NotificationMock, "requestPermission")
    const soundManager = await import("@/lib/client/sound-manager")

    NotificationMock.permission = "default"
    const stop = soundManager.requestNotificationPermission()
    soundManager.requestNotificationPermission()()
    expect(request).not.toHaveBeenCalled()

    page.dispatchEvent(new Event("click"))
    page.dispatchEvent(new Event("click"))
    expect(request).toHaveBeenCalledTimes(1)
    stop()

    NotificationMock.permission = "granted"
    soundManager.requestNotificationPermission()
    page.dispatchEvent(new Event("click"))
    expect(request).toHaveBeenCalledTimes(1)
  })
})
