/**
 * Sound Manager – Chat notification sounds & mute control.
 *
 * Provides:
 *  - Global mute toggle (persisted in localStorage)
 *  - Per-conversation mute (persisted in localStorage)
 *  - Notification sound playback
 */

const STORAGE_KEY_GLOBAL_MUTE = "crmfy:sound:globalMute"
const STORAGE_KEY_MUTED_CONVERSATIONS = "crmfy:sound:mutedConversations"
const GLOBAL_MUTE_EVENT = "crmfy:mute-changed"
const CONVERSATION_MUTE_EVENT = "crmfy:conversation-mute-changed"

interface GlobalMuteChangedDetail {
  muted: boolean
}

interface ConversationMuteChangedDetail {
  conversationId: string
  muted: boolean
}

let audioElement: HTMLAudioElement | null = null

function ensureAudio(): HTMLAudioElement {
  if (!audioElement && typeof window !== "undefined") {
    audioElement = new Audio("/sounds/notification.mp3")
    audioElement.volume = 0.5
  }
  return audioElement!
}

/* ------------------------------------------------------------------ */
/*  Global mute                                                        */
/* ------------------------------------------------------------------ */

export function isGloballyMuted(): boolean {
  if (typeof window === "undefined") return false
  return localStorage.getItem(STORAGE_KEY_GLOBAL_MUTE) === "true"
}

export function setGlobalMute(muted: boolean): void {
  if (typeof window === "undefined") return
  localStorage.setItem(STORAGE_KEY_GLOBAL_MUTE, String(muted))
  window.dispatchEvent(
    new CustomEvent<GlobalMuteChangedDetail>(GLOBAL_MUTE_EVENT, { detail: { muted } })
  )
}

export function toggleGlobalMute(): boolean {
  const next = !isGloballyMuted()
  setGlobalMute(next)
  return next
}

/* ------------------------------------------------------------------ */
/*  Per-conversation mute                                              */
/* ------------------------------------------------------------------ */

function getMutedConversations(): Set<string> {
  if (typeof window === "undefined") return new Set()
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MUTED_CONVERSATIONS)
    if (!raw) return new Set()
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) return new Set(parsed as string[])
    return new Set()
  } catch {
    return new Set()
  }
}

function saveMutedConversations(ids: Set<string>): void {
  if (typeof window === "undefined") return
  localStorage.setItem(STORAGE_KEY_MUTED_CONVERSATIONS, JSON.stringify([...ids]))
}

export function isConversationMuted(conversationId: string): boolean {
  return getMutedConversations().has(conversationId)
}

export function toggleConversationMute(conversationId: string): boolean {
  const set = getMutedConversations()
  const wasMuted = set.has(conversationId)
  if (wasMuted) {
    set.delete(conversationId)
  } else {
    set.add(conversationId)
  }
  saveMutedConversations(set)
  const muted = !wasMuted

  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent<ConversationMuteChangedDetail>(CONVERSATION_MUTE_EVENT, {
        detail: { conversationId, muted },
      })
    )
  }

  return muted
}

export function subscribeToGlobalMute(onChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }

  const handler: EventListener = () => {
    onChange()
  }

  window.addEventListener(GLOBAL_MUTE_EVENT, handler)
  return () => {
    window.removeEventListener(GLOBAL_MUTE_EVENT, handler)
  }
}

export function subscribeToConversationMute(
  conversationId: string,
  onChange: () => void
): () => void {
  if (typeof window === "undefined") {
    return () => {}
  }

  const handler: EventListener = (event) => {
    const customEvent = event as CustomEvent<ConversationMuteChangedDetail>
    if (customEvent.detail?.conversationId === conversationId) {
      onChange()
    }
  }

  window.addEventListener(CONVERSATION_MUTE_EVENT, handler)
  return () => {
    window.removeEventListener(CONVERSATION_MUTE_EVENT, handler)
  }
}

/* ------------------------------------------------------------------ */
/*  Playback via Web Audio API (no file dependency)                    */
/* ------------------------------------------------------------------ */

let audioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  if (!audioCtx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!Ctor) return null
    audioCtx = new Ctor()
  }
  return audioCtx
}

/** Play a pleasant two-tone notification chime */
function playChime(): void {
  const ctx = getAudioContext()
  if (!ctx) return

  // Resume context if suspended (autoplay policy)
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {})
  }

  const now = ctx.currentTime
  const volume = 0.15

  // Two-note chime: C5 then E5
  const frequencies = [523.25, 659.25]
  frequencies.forEach((freq, i) => {
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = "sine"
    osc.frequency.setValueAtTime(freq, now + i * 0.15)

    gain.gain.setValueAtTime(0, now + i * 0.15)
    gain.gain.linearRampToValueAtTime(volume, now + i * 0.15 + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.15 + 0.3)

    osc.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now + i * 0.15)
    osc.stop(now + i * 0.15 + 0.35)
  })
}

export function playNotificationSound(conversationId?: string): void {
  if (typeof window === "undefined") return
  if (isGloballyMuted()) return
  if (conversationId && isConversationMuted(conversationId)) return

  try {
    playChime()
  } catch {
    /* Ignore playback failures */
  }
}

/* ------------------------------------------------------------------ */
/*  Browser notifications                                              */
/* ------------------------------------------------------------------ */

/** Firefox va Safari bu so'rovni faqat foydalanuvchi bosgan paytda qabul qiladi, shuning uchun birinchi bosishni kutadi. */
export function requestNotificationPermission(): () => void {
  if (typeof window === "undefined") return () => {}
  if (!("Notification" in window)) return () => {}
  if (Notification.permission !== "default") return () => {}

  const ask = () => {
    Notification.requestPermission().catch(() => {})
  }
  window.addEventListener("click", ask, { capture: true, once: true })
  return () => window.removeEventListener("click", ask, { capture: true })
}

export function showBrowserNotification(
  title: string,
  body: string,
  onClick?: () => void,
  conversationId?: string
): void {
  if (typeof window === "undefined") return
  if (!("Notification" in window)) return
  if (Notification.permission !== "granted") return
  if (isGloballyMuted()) return
  if (conversationId && isConversationMuted(conversationId)) return

  const notification = new Notification(title, {
    body,
    icon: "/logo.svg",
    tag: "crmfy-message",
  })

  if (onClick) {
    notification.onclick = () => {
      window.focus()
      onClick()
      notification.close()
    }
  }

  setTimeout(() => notification.close(), 5000)
}
