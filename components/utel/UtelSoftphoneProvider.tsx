"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react"
import useSWR from "swr"

import {
  acquireUtelSoftphoneLock,
  refreshUtelSoftphoneLock,
  releaseUtelSoftphoneLock,
} from "@/lib/client/utel-softphone/tab-lock"
import type {
  UtelSoftphoneConfig,
  UtelSoftphoneContextValue,
  UtelSoftphoneStatus,
} from "@/lib/client/utel-softphone/types"
import {
  primeUtelCallAudio,
  startUtelCallTone,
  stopUtelCallTone,
} from "@/lib/client/utel-softphone/call-tones"
import {
  createUtelSoftphoneTabId,
  normalizeUtelDialTarget,
  readUtelSoftphoneConfig,
  softphoneDisabledMessage,
  UTEL_SOFTPHONE_CONFIG_URL,
} from "@/lib/client/utel-softphone/client"
import { playNotificationSound, showBrowserNotification } from "@/lib/client/sound-manager"

import { UtelSoftphonePanel } from "./UtelSoftphonePanel"

type SipJsModule = typeof import("sip.js")
type SipSessionManager = InstanceType<SipJsModule["Web"]["SessionManager"]>
type SipSession = Parameters<SipSessionManager["hangup"]>[0]

const REGISTRATION_ERROR = "UTEL telefonni ro'yxatdan o'tkazmadi. Extension uchun SIP login va parolni tekshiring."
const CONNECTION_LOST_ERROR =
  "UTEL serveri bilan aloqa uzildi. Internetni tekshiring; telefon o'zi ulanmasa, \"Qayta ulash\" tugmasini bosing."
const MICROPHONE_ERROR = "Mikrofon ochilmadi. Mikrofon ulanganini va brauzerda unga ruxsat berilganini tekshiring."

const UtelSoftphoneContext = createContext<UtelSoftphoneContextValue | null>(null)

export function UtelSoftphoneProvider({ children }: { children: React.ReactNode }) {
  const tabId = useMemo(createUtelSoftphoneTabId, [])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const managerRef = useRef<SipSessionManager | null>(null)
  /** Operator boshqarayotgan yagona qo'ng'iroq; qolgan kiruvchilar rad etiladi. */
  const sessionRef = useRef<SipSession | null>(null)
  const startingRef = useRef<Promise<boolean> | null>(null)
  const configRef = useRef<UtelSoftphoneConfig | null>(null)
  const pendingOutgoingCallRef = useRef(false)
  /** Oxirgi terilgan qo'ng'iroq belgisi; uzilganda tozalanadi, shunda uning kechikkan xatosi ko'rsatilmaydi. */
  const outgoingCallRef = useRef<symbol | null>(null)
  const abortStartRef = useRef<AbortController | null>(null)
  /** Server REGISTER'ni qabul qilganmi; faqat shunda telefon qo'ng'iroq oladi. */
  const registeredRef = useRef(false)
  const heartbeatRef = useRef<number | null>(null)
  const readyResetRef = useRef<number | null>(null)

  const [status, setStatus] = useState<UtelSoftphoneStatus>("offline")
  // Telefon yoqilmasidan oldin ham kerak: extension'i yo'q xodimga telefon tugmasi ko'rsatilmaydi.
  const { data: savedConfig } = useSWR(UTEL_SOFTPHONE_CONFIG_URL, readUtelSoftphoneConfig)
  const [startedConfig, setConfig] = useState<UtelSoftphoneConfig | null>(null)
  const config = startedConfig ?? savedConfig ?? null
  const [error, setError] = useState<string | null>(null)
  const [activeNumber, setActiveNumber] = useState<string | null>(null)
  const [muted, setMuted] = useState(false)

  const clearReadyReset = useCallback(() => {
    if (readyResetRef.current) {
      window.clearTimeout(readyResetRef.current)
      readyResetRef.current = null
    }
  }, [])

  const stopHeartbeat = useCallback(() => {
    if (heartbeatRef.current) {
      window.clearInterval(heartbeatRef.current)
      heartbeatRef.current = null
    }
  }, [])

  const disconnectCurrent = useCallback(async () => {
    abortStartRef.current?.abort()
    abortStartRef.current = null
    registeredRef.current = false
    clearReadyReset()
    stopHeartbeat()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    outgoingCallRef.current = null
    const manager = managerRef.current
    managerRef.current = null
    sessionRef.current = null
    releaseUtelSoftphoneLock(tabId)
    if (manager) {
      manager.delegate = undefined
      try {
        await manager.unregister()
      } catch {
        // already unregistered or server closed
      }
      try {
        await manager.disconnect()
      } catch {
        // already disconnected
      }
    }
  }, [clearReadyReset, stopHeartbeat, tabId])

  const beginHeartbeat = useCallback(() => {
    stopHeartbeat()
    heartbeatRef.current = window.setInterval(() => {
      if (refreshUtelSoftphoneLock(tabId)) return
      setError("Softphone boshqa tabda yoqildi. Bu tabdagi ulanish to'xtatildi.")
      setActiveNumber(null)
      setMuted(false)
      setStatus("failed")
      void disconnectCurrent()
    }, 5_000)
  }, [disconnectCurrent, stopHeartbeat, tabId])

  /** Boshqaruvdagi qo'ng'iroq bo'lmaganda telefonning haqiqiy holati */
  const idleStatus = useCallback((): UtelSoftphoneStatus => {
    if (!managerRef.current) return "offline"
    return registeredRef.current ? "ready" : "failed"
  }, [])

  const connectClient = useCallback(async (): Promise<boolean> => {
    setStatus("connecting")
    setError(null)
    primeUtelCallAudio()
    // Eski ulanish yopilmasa ikkita registratsiya qoladi. Bu tab lock'ini ham bo'shatadi, shuning uchun lock'dan oldin.
    const closing = disconnectCurrent()
    // Ulanish paytida telefon o'chirilsa disconnectCurrent shu signalni bekor qiladi; har await'dan keyin tekshiriladi.
    const abort = new AbortController()
    abortStartRef.current = abort
    const { signal } = abort
    const fail = (message: string): false => {
      if (signal.aborted) return false
      setError(message)
      setStatus("failed")
      void disconnectCurrent()
      return false
    }
    await closing
    if (signal.aborted) return false

    let currentConfig: UtelSoftphoneConfig
    try {
      currentConfig = await readUtelSoftphoneConfig()
    } catch (err) {
      return fail(err instanceof Error ? err.message : "UTEL softphone sozlamasi olinmadi")
    }
    if (signal.aborted) return false
    configRef.current = currentConfig
    setConfig(currentConfig)

    if (!currentConfig.enabled) return fail(softphoneDisabledMessage(currentConfig))
    if (!acquireUtelSoftphoneLock(tabId)) return fail("Bu user softphone boshqa tabda yoqilgan.")
    beginHeartbeat()

    try {
      const sipModule = await import("sip.js")
      if (signal.aborted) return false
      // register() so'rov yuborilganda tugaydi; server javobi faqat delegate orqali keladi (null = qabul qilindi).
      let settleRegistration: (error: string | null) => void = () => {}
      const registration = new Promise<string | null>((resolve) => {
        settleRegistration = resolve
      })
      signal.addEventListener("abort", () => settleRegistration(null))
      const manager: SipSessionManager = new sipModule.Web.SessionManager(currentConfig.wsUri, {
        aor: `sip:${currentConfig.sipUsername}@${currentConfig.domain}`,
        media: {
          constraints: { audio: true, video: false },
          remote: audioRef.current ? { audio: audioRef.current } : undefined,
        },
        userAgentOptions: {
          authorizationUsername: currentConfig.sipUsername,
          authorizationPassword: currentConfig.sipPassword,
          displayName: currentConfig.displayName,
          logBuiltinEnabled: false,
          logConfiguration: false,
          logLevel: "error",
        },
        delegate: {
          onCallCreated: (session) => {
            // Inviter mavjud qo'ng'iroq ustiga faqat PBX transferida (REFER) keladi va uning o'rnini bosadi.
            if (sessionRef.current && !(session instanceof sipModule.Inviter)) return
            sessionRef.current = session
            clearReadyReset()
            if (pendingOutgoingCallRef.current) {
              setStatus("calling")
            }
          },
          onCallReceived: (session) => {
            if (session !== sessionRef.current) {
              manager.decline(session).catch(() => {
                // qo'ng'iroq qiluvchi allaqachon uzgan
              })
              return
            }
            clearReadyReset()
            pendingOutgoingCallRef.current = false
            const caller = session.remoteIdentity.uri.user || null
            setError(null)
            setActiveNumber(caller)
            setStatus("ringing")
            startUtelCallTone("ringtone")
            playNotificationSound()
            showBrowserNotification(
              "Kiruvchi qo'ng'iroq",
              `${caller ?? "Noma'lum raqam"} · UTEL extension ${currentConfig.extension}`,
            )
          },
          onCallAnswered: (session) => {
            if (session !== sessionRef.current) return
            clearReadyReset()
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            setStatus("in-call")
          },
          onCallHangup: (session) => {
            if (session !== sessionRef.current) return
            sessionRef.current = null
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            setActiveNumber(null)
            setMuted(false)
            // Aloqa uzilganda sip.js qo'ng'iroqni ham yopadi; "Telefon tayyor" deb ko'rsatib bo'lmaydi.
            if (!registeredRef.current) {
              setStatus("failed")
              return
            }
            setStatus("ended")
            readyResetRef.current = window.setTimeout(() => setStatus(idleStatus()), 1600)
          },
          onRegistered: () => {
            registeredRef.current = true
            settleRegistration(null)
            setError(null)
            // Registratsiya javobi qo'ng'iroq boshlangandan keyin ham keladi; u qo'ng'iroq holatini bosmasin.
            if (!sessionRef.current) setStatus("ready")
          },
          onUnregistered: () => {
            // Aloqa uzilganda ham chaqiriladi: sababini onServerDisconnect ko'rsatadi, sip.js o'zi qayta ulanadi.
            if (!manager.isConnected()) return
            registeredRef.current = false
            settleRegistration(REGISTRATION_ERROR)
            setError(REGISTRATION_ERROR)
            if (!sessionRef.current) setStatus("failed")
          },
          onServerDisconnect: () => {
            registeredRef.current = false
            settleRegistration(CONNECTION_LOST_ERROR)
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            outgoingCallRef.current = null
            setError(CONNECTION_LOST_ERROR)
            setStatus("failed")
          },
        },
      })

      managerRef.current = manager
      await manager.connect()
      if (signal.aborted) return false
      await manager.register()
      const registrationError = await registration
      if (signal.aborted) return false
      return registrationError ? fail(registrationError) : true
    } catch {
      return fail("UTEL serveriga ulanib bo'lmadi. Internetni tekshirib, qayta urinib ko'ring.")
    }
  }, [beginHeartbeat, clearReadyReset, disconnectCurrent, idleStatus, tabId])

  const start = useCallback(async (): Promise<boolean> => {
    if (startingRef.current) return startingRef.current
    if (managerRef.current?.isConnected()) {
      if (status === "ready" || status === "calling" || status === "ringing" || status === "in-call") return true
      if (status === "ended") {
        clearReadyReset()
        setStatus("ready")
        return true
      }
    }

    const starting = connectClient()
    startingRef.current = starting
    try {
      return await starting
    } finally {
      // stop() dan keyin yangi ulanish boshlangan bo'lishi mumkin
      if (startingRef.current === starting) startingRef.current = null
    }
  }, [clearReadyReset, connectClient, status])

  const stop = useCallback(async () => {
    startingRef.current = null
    setError(null)
    setActiveNumber(null)
    setMuted(false)
    setStatus("offline")
    await disconnectCurrent()
  }, [disconnectCurrent])

  const dismiss = useCallback(() => {
    if (status !== "ended") {
      void stop()
      return
    }
    clearReadyReset()
    setError(null)
    setStatus(idleStatus())
  }, [clearReadyReset, idleStatus, status, stop])

  const call = useCallback(async (phoneNumber: string) => {
    const ready = await start()
    if (!ready) return
    const enabledConfig = configRef.current
    const manager = managerRef.current
    // Ulanish paytida kiruvchi qo'ng'iroq kelgan bo'lishi mumkin
    if (sessionRef.current) return
    const target = normalizeUtelDialTarget(phoneNumber)
    if (!enabledConfig?.enabled || !manager || !target) {
      setError("Qo'ng'iroq uchun raqam topilmadi")
      setStatus(idleStatus())
      return
    }

    clearReadyReset()
    pendingOutgoingCallRef.current = true
    const attempt = Symbol()
    outgoingCallRef.current = attempt
    setError(null)
    setActiveNumber(target)
    setStatus("calling")
    try {
      await manager.call(`sip:${target}@${enabledConfig.domain}`)
    } catch (err) {
      // INVITE ketmasdan (mikrofon ruxsati, ICE) operator uzsa sip.js call() ni xato bilan tugatadi
      if (outgoingCallRef.current !== attempt) return
      stopUtelCallTone()
      pendingOutgoingCallRef.current = false
      // Mikrofon ochilmasa brauzer DOMException beradi; telefonning o'zi ro'yxatda qoladi.
      setError(err instanceof DOMException ? MICROPHONE_ERROR : "Qo'ng'iroq boshlanmadi. Qayta urinib ko'ring.")
      setActiveNumber(null)
      setStatus(idleStatus())
    }
  }, [clearReadyReset, idleStatus, start])

  const sendDtmf = useCallback(async (tone: string) => {
    if (!/^[0-9*#]$/.test(tone)) return
    const manager = managerRef.current
    const session = sessionRef.current
    if (!manager || !session || status !== "in-call") return
    try {
      await manager.sendDTMF(session, tone)
    } catch (err) {
      setError(err instanceof Error ? err.message : "DTMF yuborilmadi")
    }
  }, [status])

  const toggleMute = useCallback(() => {
    const manager = managerRef.current
    const session = sessionRef.current
    if (!manager || !session || status !== "in-call") return
    if (muted) {
      manager.unmute(session)
      setMuted(false)
      return
    }
    manager.mute(session)
    setMuted(true)
  }, [muted, status])

  const answer = useCallback(async () => {
    const manager = managerRef.current
    const session = sessionRef.current
    if (!manager || !session) return
    setError(null)
    try {
      // Mikrofon ochilmasa sip.js mijozni rad etib yuboradi, shuning uchun u javobdan oldin tekshiriladi.
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
    } catch {
      if (sessionRef.current === session) setError(MICROPHONE_ERROR)
      return
    }
    // Ruxsat so'ralayotganda mijoz go'shakni qo'ygan bo'lishi mumkin
    if (sessionRef.current !== session) return
    clearReadyReset()
    stopUtelCallTone()
    try {
      await manager.answer(session)
    } catch {
      // Tugma ikki marta bosilsa ham xato keladi, lekin qo'ng'iroq davom etadi
      if (sessionRef.current !== session) setError("Qo'ng'iroqqa ulanib bo'lmadi.")
    }
  }, [clearReadyReset])

  const reject = useCallback(async () => {
    clearReadyReset()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    if (sessionRef.current) {
      await managerRef.current?.decline(sessionRef.current).catch(() => {
        // qo'ng'iroq qiluvchi allaqachon uzgan
      })
    }
    setActiveNumber(null)
    setMuted(false)
    setStatus(idleStatus())
  }, [clearReadyReset, idleStatus])

  const hangup = useCallback(async () => {
    clearReadyReset()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    outgoingCallRef.current = null
    if (sessionRef.current) {
      await managerRef.current?.hangup(sessionRef.current).catch(() => {
        // qo'ng'iroq allaqachon tugagan
      })
    }
    setActiveNumber(null)
    setMuted(false)
    setStatus(idleStatus())
  }, [clearReadyReset, idleStatus])

  React.useEffect(() => {
    // Sahifa yangilansa tab ID o'zgaradi; eski lock qolsa telefon "boshqa tabda yoqilgan" deb turadi.
    const releaseLock = () => releaseUtelSoftphoneLock(tabId)
    window.addEventListener("pagehide", releaseLock)
    return () => {
      window.removeEventListener("pagehide", releaseLock)
      void disconnectCurrent()
    }
  }, [disconnectCurrent, tabId])

  const value = useMemo<UtelSoftphoneContextValue>(
    () => ({
      status,
      config,
      error,
      activeNumber,
      muted,
      start,
      stop,
      call,
      sendDtmf,
      toggleMute,
      answer,
      reject,
      hangup,
      dismiss,
    }),
    [
      activeNumber,
      answer,
      call,
      config,
      dismiss,
      error,
      hangup,
      muted,
      reject,
      sendDtmf,
      start,
      status,
      stop,
      toggleMute,
    ],
  )

  return (
    <UtelSoftphoneContext.Provider value={value}>
      {children}
      <audio ref={audioRef} autoPlay playsInline className="hidden" />
      <UtelSoftphonePanel />
    </UtelSoftphoneContext.Provider>
  )
}

export function useUtelSoftphone(): UtelSoftphoneContextValue {
  const value = useContext(UtelSoftphoneContext)
  if (!value) {
    throw new Error("useUtelSoftphone must be used inside UtelSoftphoneProvider")
  }
  return value
}
