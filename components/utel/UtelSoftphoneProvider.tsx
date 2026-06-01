"use client"

import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react"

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
} from "@/lib/client/utel-softphone/client"
import { playNotificationSound, showBrowserNotification } from "@/lib/client/sound-manager"

import { UtelSoftphonePanel } from "./UtelSoftphonePanel"

type SipJsModule = typeof import("sip.js")
type SipSimpleUser = InstanceType<SipJsModule["Web"]["SimpleUser"]>

const UtelSoftphoneContext = createContext<UtelSoftphoneContextValue | null>(null)

export function UtelSoftphoneProvider({ children }: { children: React.ReactNode }) {
  const tabId = useMemo(createUtelSoftphoneTabId, [])
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const simpleUserRef = useRef<SipSimpleUser | null>(null)
  const configRef = useRef<UtelSoftphoneConfig | null>(null)
  const pendingOutgoingCallRef = useRef(false)
  const heartbeatRef = useRef<number | null>(null)
  const readyResetRef = useRef<number | null>(null)

  const [status, setStatus] = useState<UtelSoftphoneStatus>("offline")
  const [config, setConfig] = useState<UtelSoftphoneConfig | null>(null)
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

  const beginHeartbeat = useCallback(() => {
    stopHeartbeat()
    heartbeatRef.current = window.setInterval(() => {
      const refreshed = refreshUtelSoftphoneLock(tabId)
      if (!refreshed) {
        setError("Softphone boshqa tabda yoqildi. Bu tabdagi ulanish to'xtatildi.")
        void simpleUserRef.current?.disconnect()
        simpleUserRef.current = null
        stopHeartbeat()
        setStatus("failed")
      }
    }, 5_000)
  }, [stopHeartbeat, tabId])

  const disconnectCurrent = useCallback(async () => {
    clearReadyReset()
    stopHeartbeat()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    const user = simpleUserRef.current
    simpleUserRef.current = null
    if (user) {
      user.delegate = undefined
      try {
        await user.unregister()
      } catch {
        // already unregistered or server closed
      }
      try {
        await user.disconnect()
      } catch {
        // already disconnected
      }
    }
    releaseUtelSoftphoneLock(tabId)
  }, [clearReadyReset, stopHeartbeat, tabId])

  const start = useCallback(async (): Promise<boolean> => {
    if (simpleUserRef.current && (status === "ready" || status === "ringing" || status === "in-call")) {
      return true
    }

    setStatus("connecting")
    setError(null)
    primeUtelCallAudio()

    let currentConfig: UtelSoftphoneConfig
    try {
      currentConfig = await readUtelSoftphoneConfig()
    } catch (err) {
      setError(err instanceof Error ? err.message : "UTEL softphone sozlamasi olinmadi")
      setStatus("failed")
      return false
    }
    configRef.current = currentConfig
    setConfig(currentConfig)

    if (!currentConfig.enabled) {
      setError(softphoneDisabledMessage(currentConfig))
      setStatus("failed")
      return false
    }

    if (!acquireUtelSoftphoneLock(tabId)) {
      setError("Bu user softphone boshqa tabda yoqilgan.")
      setStatus("failed")
      return false
    }

    try {
      const sipModule = await import("sip.js")
      const simpleUser = new sipModule.Web.SimpleUser(currentConfig.wsUri, {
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
          onCallCreated: () => {
            clearReadyReset()
            if (pendingOutgoingCallRef.current) {
              setStatus("calling")
            }
          },
          onCallReceived: () => {
            clearReadyReset()
            pendingOutgoingCallRef.current = false
            setActiveNumber("Kiruvchi qo'ng'iroq")
            setStatus("ringing")
            startUtelCallTone("ringtone")
            playNotificationSound()
            showBrowserNotification(
              "Kiruvchi qo'ng'iroq",
              `UTEL extension ${currentConfig.extension}`,
            )
          },
          onCallAnswered: () => {
            clearReadyReset()
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            setStatus("in-call")
          },
          onCallHangup: () => {
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            setStatus("ended")
            setActiveNumber(null)
            setMuted(false)
            readyResetRef.current = window.setTimeout(() => {
              if (simpleUserRef.current) setStatus("ready")
            }, 1600)
          },
          onRegistered: () => setStatus("ready"),
          onUnregistered: () => {
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            setStatus("offline")
          },
          onServerDisconnect: (err) => {
            stopUtelCallTone()
            pendingOutgoingCallRef.current = false
            if (err) setError(err.message)
            setStatus("failed")
          },
        },
      })

      simpleUserRef.current = simpleUser
      await simpleUser.connect()
      await simpleUser.register()
      beginHeartbeat()
      setStatus("ready")
      return true
    } catch (err) {
      await disconnectCurrent()
      setError(err instanceof Error ? err.message : "UTEL softphone ulanishida xatolik")
      setStatus("failed")
      return false
    }
  }, [beginHeartbeat, clearReadyReset, disconnectCurrent, status, tabId])

  const stop = useCallback(async () => {
    await disconnectCurrent()
    setError(null)
    setActiveNumber(null)
    setMuted(false)
    setStatus("offline")
  }, [disconnectCurrent])

  const dismiss = useCallback(() => {
    stopUtelCallTone()
    setError(null)
    setActiveNumber(null)
    if (status === "failed" || status === "ended") {
      setStatus("offline")
    }
  }, [status])

  const call = useCallback(async (phoneNumber: string) => {
    const ready = await start()
    if (!ready) return
    const enabledConfig = configRef.current
    const user = simpleUserRef.current
    const target = normalizeUtelDialTarget(phoneNumber)
    if (!enabledConfig?.enabled || !user || !target) {
      setError("Qo'ng'iroq uchun raqam topilmadi")
      setStatus("failed")
      return
    }

    clearReadyReset()
    pendingOutgoingCallRef.current = true
    setActiveNumber(target)
    setStatus("calling")
    startUtelCallTone("ringback")
    try {
      await user.call(`sip:${target}@${enabledConfig.domain}`)
    } catch (err) {
      stopUtelCallTone()
      pendingOutgoingCallRef.current = false
      setError(err instanceof Error ? err.message : "Qo'ng'iroq boshlanmadi")
      setStatus("failed")
    }
  }, [clearReadyReset, start])

  const sendDtmf = useCallback(async (tone: string) => {
    if (!/^[0-9*#]$/.test(tone)) return
    const user = simpleUserRef.current
    if (!user || status !== "in-call") return
    try {
      await user.sendDTMF(tone)
    } catch (err) {
      setError(err instanceof Error ? err.message : "DTMF yuborilmadi")
    }
  }, [status])

  const toggleMute = useCallback(() => {
    const user = simpleUserRef.current
    if (!user || status !== "in-call") return
    if (muted) {
      user.unmute()
      setMuted(false)
      return
    }
    user.mute()
    setMuted(true)
  }, [muted, status])

  const answer = useCallback(async () => {
    clearReadyReset()
    stopUtelCallTone()
    await simpleUserRef.current?.answer()
  }, [clearReadyReset])

  const reject = useCallback(async () => {
    clearReadyReset()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    await simpleUserRef.current?.decline()
    setActiveNumber(null)
    setMuted(false)
    setStatus(simpleUserRef.current ? "ready" : "offline")
  }, [clearReadyReset])

  const hangup = useCallback(async () => {
    clearReadyReset()
    stopUtelCallTone()
    pendingOutgoingCallRef.current = false
    await simpleUserRef.current?.hangup()
    setActiveNumber(null)
    setMuted(false)
    setStatus(simpleUserRef.current ? "ready" : "offline")
  }, [clearReadyReset])

  React.useEffect(() => {
    return () => {
      void disconnectCurrent()
    }
  }, [disconnectCurrent])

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
