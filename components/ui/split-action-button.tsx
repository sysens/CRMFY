"use client"

import { ArrowLeft, MoreHorizontal } from "lucide-react"
import { AnimatePresence, motion, type Transition } from "motion/react"
import { useState, type ReactNode } from "react"

import { cn } from "@/lib/utils"

const SPRING: Transition = {
  type: "spring",
  bounce: 0.45,
  duration: 0.72,
}

export interface SplitActionButtonItem {
  icon?: ReactNode
  label: string
  onClick: () => void
}

interface SplitActionButtonProps {
  className?: string
  items: SplitActionButtonItem[]
  mainIcon?: ReactNode
  mainLabel?: string
}

export function SplitActionButton({
  className,
  items,
  mainIcon = <MoreHorizontal className="h-4 w-4" />,
  mainLabel = "Amallar",
}: SplitActionButtonProps) {
  const [open, setOpen] = useState(false)

  return (
    <div className={cn("relative flex min-h-8 min-w-28 items-center justify-center font-semibold", className)}>
      <motion.button
        type="button"
        layout
        transition={SPRING}
        onClick={() => setOpen(true)}
        className="absolute z-10 inline-flex h-8 items-center gap-2 rounded-full bg-neutral-200 px-3 text-xs font-semibold tracking-tight text-neutral-800 shadow-sm dark:bg-neutral-800 dark:text-neutral-200"
        initial={false}
        animate={{
          scaleX: open ? 1.35 : 1,
          scaleY: open ? 0.9 : 1,
          opacity: open ? 0 : 1,
          filter: open ? "blur(8px)" : "blur(0px)",
          pointerEvents: open ? "none" : "auto",
        }}
      >
        {mainIcon}
        {mainLabel}
      </motion.button>

      <AnimatePresence>
        {open ? (
          <motion.div
            layout
            transition={SPRING}
            className="absolute right-0 z-20 flex w-max max-w-[calc(100vw-2rem)] origin-right flex-wrap items-center justify-end gap-1.5 rounded-2xl bg-popover"
            initial={{ opacity: 0, scaleX: 0.2, scaleY: 0.9, filter: "blur(8px)" }}
            animate={{ opacity: 1, scaleX: 1, scaleY: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, scaleX: 0.2, scaleY: 0.9, filter: "blur(8px)" }}
          >
            <motion.button
              type="button"
              aria-label="Amallarni yopish"
              onClick={() => setOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
              whileTap={{ scale: 0.92 }}
            >
              <ArrowLeft className="h-4 w-4" />
            </motion.button>

            {items.map((item) => (
              <motion.button
                type="button"
                key={item.label}
                onClick={() => {
                  setOpen(false)
                  item.onClick()
                }}
                className="inline-flex h-8 items-center gap-2 rounded-full bg-neutral-200 px-3 text-xs font-semibold tracking-tight text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200"
                whileTap={{ scale: 0.94 }}
              >
                {item.icon}
                {item.label}
              </motion.button>
            ))}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
