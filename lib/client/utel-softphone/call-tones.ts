"use client"

import { isGloballyMuted } from "@/lib/client/sound-manager"

export type UtelCallToneKind = "ringback" | "ringtone"

interface ActiveToneLoop {
  kind: UtelCallToneKind
  intervalId: number
  stopBurst: (() => void) | null
}

interface ToneSpec {
  frequencies: readonly number[]
  burstMs: number
  intervalMs: number
  volume: number
}

const toneSpecs = {
  ringback: {
    frequencies: [425],
    burstMs: 1000,
    intervalMs: 4000,
    volume: 0.1,
  },
  ringtone: {
    frequencies: [440, 480],
    burstMs: 1200,
    intervalMs: 3000,
    volume: 0.12,
  },
} as const satisfies Record<UtelCallToneKind, ToneSpec>

let audioContext: AudioContext | null = null
let activeToneLoop: ActiveToneLoop | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null

  if (!audioContext) {
    const AudioContextCtor =
      window.AudioContext ??
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext

    if (!AudioContextCtor) return null
    audioContext = new AudioContextCtor()
  }

  return audioContext
}

function resumeAudioContext(ctx: AudioContext): void {
  if (ctx.state === "suspended") {
    ctx.resume().catch(() => {})
  }
}

function playToneBurst(spec: ToneSpec): () => void {
  const ctx = getAudioContext()
  if (!ctx) return () => {}

  resumeAudioContext(ctx)

  const oscillators: OscillatorNode[] = []
  const gains: GainNode[] = []
  const now = ctx.currentTime
  const durationSeconds = spec.burstMs / 1000
  const attackSeconds = 0.03
  const releaseSeconds = 0.12

  spec.frequencies.forEach((frequency) => {
    const oscillator = ctx.createOscillator()
    const gain = ctx.createGain()

    oscillator.type = "sine"
    oscillator.frequency.setValueAtTime(frequency, now)
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(spec.volume, now + attackSeconds)
    gain.gain.setValueAtTime(spec.volume, now + Math.max(attackSeconds, durationSeconds - releaseSeconds))
    gain.gain.exponentialRampToValueAtTime(0.001, now + durationSeconds)

    oscillator.connect(gain)
    gain.connect(ctx.destination)
    oscillator.start(now)
    oscillator.stop(now + durationSeconds + 0.02)

    oscillators.push(oscillator)
    gains.push(gain)
  })

  return () => {
    const stopAt = ctx.currentTime + 0.02
    gains.forEach((gain) => {
      gain.gain.cancelScheduledValues(ctx.currentTime)
      gain.gain.setValueAtTime(Math.max(gain.gain.value, 0.001), ctx.currentTime)
      gain.gain.exponentialRampToValueAtTime(0.001, stopAt)
    })
    oscillators.forEach((oscillator) => {
      try {
        oscillator.stop(stopAt + 0.02)
      } catch {
        // Oscillator may already be stopped by its scheduled end time.
      }
    })
  }
}

export function primeUtelCallAudio(): void {
  const ctx = getAudioContext()
  if (ctx) resumeAudioContext(ctx)
}

export function startUtelCallTone(kind: UtelCallToneKind): void {
  if (typeof window === "undefined") return
  if (isGloballyMuted()) return
  if (activeToneLoop?.kind === kind) return

  stopUtelCallTone()

  const spec = toneSpecs[kind]
  const loop: ActiveToneLoop = {
    kind,
    intervalId: 0,
    stopBurst: null,
  }

  const play = () => {
    loop.stopBurst?.()
    loop.stopBurst = playToneBurst(spec)
  }

  activeToneLoop = loop
  play()
  loop.intervalId = window.setInterval(play, spec.intervalMs)
}

export function stopUtelCallTone(): void {
  if (typeof window === "undefined") return
  if (!activeToneLoop) return

  window.clearInterval(activeToneLoop.intervalId)
  activeToneLoop.stopBurst?.()
  activeToneLoop = null
}
