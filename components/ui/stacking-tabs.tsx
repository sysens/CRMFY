"use client"

import { motion } from "motion/react"
import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export interface StackingTabItem<T extends string> {
  icon?: ReactNode
  label: string
  value: T
}

interface StackingTabsProps<T extends string> {
  activeValue: T
  className?: string
  items: StackingTabItem<T>[]
  onValueChange: (value: T) => void
}

export function StackingTabs<T extends string>({
  activeValue,
  className,
  items,
  onValueChange,
}: StackingTabsProps<T>) {
  return (
    <div className={cn("flex items-center gap-x-2 overflow-x-auto py-1", className)} role="tablist">
      {items.map((item, index) => {
        const active = item.value === activeValue

        return (
          <motion.button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            initial={{ x: -84 * index }}
            animate={{ x: 0 }}
            transition={{
              duration: 0.55,
              ease: "circInOut",
              delay: 0.05 * index,
              type: "spring",
            }}
            style={{ zIndex: 100 - index }}
            onClick={() => onValueChange(item.value)}
            className={cn(
              "inline-flex h-10 items-center gap-2 rounded-3xl px-4 text-sm font-semibold no-underline shadow-sm backdrop-blur-xl transition-colors duration-300",
              active
                ? "border border-neutral-950 bg-neutral-950 text-neutral-50 dark:border-neutral-50 dark:bg-neutral-50 dark:text-neutral-950"
                : "border border-neutral-200/70 bg-neutral-200/35 text-neutral-700 hover:bg-neutral-950 hover:text-neutral-50 dark:border-neutral-800/80 dark:bg-neutral-900/65 dark:text-neutral-300 dark:hover:bg-neutral-50 dark:hover:text-neutral-950"
            )}
          >
            {item.icon}
            {item.label}
          </motion.button>
        )
      })}
    </div>
  )
}
