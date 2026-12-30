"use client"

import { useCallback, useMemo, useState } from "react"
import { Delete, Mic, MicOff, Phone, PhoneOff, Power, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

import { useUtelSoftphone } from "./UtelSoftphoneProvider"

const dialButtons = [
  { value: "1", letters: "" },
  { value: "2", letters: "ABC" },
  { value: "3", letters: "DEF" },
  { value: "4", letters: "GHI" },
  { value: "5", letters: "JKL" },
  { value: "6", letters: "MNO" },
  { value: "7", letters: "PQRS" },
  { value: "8", letters: "TUV" },
  { value: "9", letters: "WXYZ" },
  { value: "*", letters: "" },
  { value: "0", letters: "+" },
  { value: "#", letters: "" },
] as const

const activeCallStatuses = new Set(["calling", "in-call"])

function sanitizeDialValue(value: string): string {
  const compact = value.replace(/\s+/g, "")
  const digits = compact.replace(/[^\d*#]/g, "")
  if (compact.startsWith("+")) {
    return `+${digits}`
  }
  return digits
}

export function UtelDialpad() {
  const softphone = useUtelSoftphone()
  const [dialValue, setDialValue] = useState("")

  const isActiveCall = activeCallStatuses.has(softphone.status)
  const hasDialDigits = /\d/.test(dialValue)
  const canCall = useMemo(
    () =>
      hasDialDigits &&
      !["connecting", "calling", "ringing", "in-call"].includes(softphone.status),
    [hasDialDigits, softphone.status],
  )
  const canSendDtmf = softphone.status === "in-call"

  const appendDigit = useCallback(
    (digit: string) => {
      if (canSendDtmf) {
        void softphone.sendDtmf(digit)
        return
      }
      setDialValue((current) => sanitizeDialValue(`${current}${digit}`))
    },
    [canSendDtmf, softphone],
  )

  const removeLast = useCallback(() => {
    setDialValue((current) => current.slice(0, -1))
  }, [])

  const startCall = useCallback(() => {
    if (!canCall) return
    void softphone.call(dialValue)
  }, [canCall, dialValue, softphone])

  return (
    <div className="mt-3 rounded-lg border border-border bg-white/80 p-2 shadow-inner dark:bg-neutral-900/70">
      <div className="flex items-center gap-2">
        <Input
          value={dialValue}
          onChange={(event) => setDialValue(sanitizeDialValue(event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              startCall()
            }
          }}
          inputMode="tel"
          placeholder="+998"
          className="h-10 rounded-md border-neutral-300 bg-white text-lg font-semibold tracking-normal dark:border-neutral-700 dark:bg-neutral-950"
        />
      </div>

      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {dialButtons.map((button) => (
          <button
            key={button.value}
            type="button"
            className="flex h-11 items-center justify-center gap-1 rounded-md border border-neutral-200 bg-neutral-50 text-lg font-semibold text-neutral-950 transition hover:bg-neutral-100 active:scale-[0.98] dark:border-neutral-800 dark:bg-neutral-950 dark:text-white dark:hover:bg-neutral-900"
            onClick={() => appendDigit(button.value)}
            aria-label={button.letters ? `${button.value} ${button.letters}` : button.value}
          >
            <span>{button.value}</span>
            {button.letters ? (
              <span className="mt-1 text-[10px] font-medium text-neutral-500">{button.letters}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        <Button
          type="button"
          variant="outline"
          className="h-9 rounded-md"
          onClick={removeLast}
          disabled={!dialValue || canSendDtmf}
          title="Oxirgi belgini o'chirish"
          aria-label="Oxirgi belgini o'chirish"
        >
          <Delete className="h-4 w-4" />
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-9 rounded-md text-lg"
          onClick={() => setDialValue((current) => sanitizeDialValue(`+${current}`))}
          disabled={canSendDtmf || dialValue.includes("+")}
          title="Plus qo'shish"
          aria-label="Plus qo'shish"
        >
          +
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-9 rounded-md"
          onClick={() => setDialValue("")}
          disabled={!dialValue || canSendDtmf}
          title="Tozalash"
          aria-label="Tozalash"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="mt-2 grid grid-cols-[2.75rem_1fr_2.75rem] gap-2">
        <Button
          type="button"
          size="icon"
          variant="outline"
          className={cn(
            "h-10 rounded-md",
            softphone.muted && "border-primary/60 bg-primary/10 text-primary-strong",
          )}
          disabled={softphone.status !== "in-call"}
          onClick={() => softphone.toggleMute()}
          title={softphone.muted ? "Mikrofonni yoqish" : "Mikrofonni o'chirish"}
          aria-label={softphone.muted ? "Mikrofonni yoqish" : "Mikrofonni o'chirish"}
        >
          {softphone.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </Button>

        {isActiveCall ? (
          <Button
            type="button"
            className="h-10 rounded-md bg-red-600 text-white hover:bg-red-700"
            onClick={() => void softphone.hangup()}
          >
            <PhoneOff className="mr-2 h-4 w-4" />
            Tugatish
          </Button>
        ) : (
          <Button
            type="button"
            className="h-10 rounded-md bg-emerald-500 text-white hover:bg-emerald-600"
            disabled={!canCall}
            onClick={startCall}
          >
            <Phone className="mr-2 h-4 w-4" />
            Qo&apos;ng&apos;iroq
          </Button>
        )}

        <Button
          type="button"
          size="icon"
          variant="outline"
          className="h-10 rounded-md"
          disabled={isActiveCall}
          onClick={() => void softphone.stop()}
          title="Telefonni o'chirish"
          aria-label="Telefonni o'chirish"
        >
          <Power className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
