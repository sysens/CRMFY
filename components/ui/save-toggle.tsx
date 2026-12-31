"use client"

import { CheckCircle2, Loader2 } from "lucide-react"
import { AnimatePresence, motion, MotionConfig } from "motion/react"
import { useEffect, useState } from "react"

import { cn } from "@/lib/utils"

type ButtonStatus = "idle" | "loading" | "success" | "saved"
type Size = "sm" | "md"

const SIZE_CONFIG: Record<Size, { circle: number; height: number; idle: number; saved: number; text: string }> = {
  sm: { circle: 40, height: 40, idle: 96, saved: 112, text: "text-sm" },
  md: { circle: 48, height: 48, idle: 116, saved: 132, text: "text-base" },
}

interface SaveToggleProps {
  className?: string
  disabled?: boolean
  idleText?: string
  loading?: boolean
  onClick?: () => Promise<void> | void
  savedText?: string
  size?: Size
}

export function SaveToggle({
  className,
  disabled = false,
  idleText = "Saqlash",
  loading = false,
  onClick,
  savedText = "Saqlandi",
  size = "sm",
}: SaveToggleProps) {
  const [localStatus, setLocalStatus] = useState<ButtonStatus>("idle")
  const status: ButtonStatus = loading ? "loading" : localStatus
  const cfg = SIZE_CONFIG[size]
  const stableWidth = Math.max(cfg.idle, cfg.saved)
  const isCircle = status === "loading" || status === "success"

  // Effekt taymerni o'zi tozalaydi: tugma yopilgandan keyin holat o'zgarmaydi.
  useEffect(() => {
    if (localStatus !== "success" && localStatus !== "saved") return
    const [next, delay] = localStatus === "success" ? (["saved", 650] as const) : (["idle", 1550] as const)
    const timer = window.setTimeout(() => setLocalStatus(next), delay)
    return () => window.clearTimeout(timer)
  }, [localStatus])

  const handleClick = async () => {
    if (disabled || loading || localStatus === "loading") return
    setLocalStatus("loading")
    try {
      await onClick?.()
      setLocalStatus("success")
    } catch {
      setLocalStatus("idle")
    }
  }

  return (
    <MotionConfig transition={{ type: "spring", stiffness: 360, damping: 28, mass: 0.9 }}>
      <motion.button
        type="button"
        onClick={() => void handleClick()}
        disabled={disabled}
        initial={false}
        animate={{
          width: isCircle ? cfg.circle : stableWidth,
          height: cfg.height,
        }}
        className={cn(
          "relative inline-flex cursor-pointer items-center justify-center overflow-hidden rounded-full bg-neutral-200 font-bold tracking-tight text-neutral-900 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-neutral-800 dark:text-neutral-100",
          className
        )}
      >
        <AnimatePresence mode="popLayout">
          {status === "idle" && (
            <motion.span key="idle" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className={cfg.text}>
              {idleText}
            </motion.span>
          )}
          {status === "loading" && (
            <motion.span key="loading" initial={{ opacity: 0, scale: 0.75, filter: "blur(3px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, scale: 0.75, filter: "blur(3px)" }}>
              <Loader2 className="h-5 w-5 animate-spin" />
            </motion.span>
          )}
          {(status === "success" || status === "saved") && (
            <motion.span key="success" className="inline-flex items-center gap-2" initial={{ opacity: 0, scale: 0.75, filter: "blur(3px)" }} animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }} exit={{ opacity: 0, y: 10 }}>
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              {status === "saved" ? <span className={cfg.text}>{savedText}</span> : null}
            </motion.span>
          )}
        </AnimatePresence>
      </motion.button>
    </MotionConfig>
  )
}
