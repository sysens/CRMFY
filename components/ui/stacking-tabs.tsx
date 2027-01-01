"use client"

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
    <div className={cn("flex gap-5 overflow-x-auto", className)} role="tablist">
      {items.map((item) => {
        const active = item.value === activeValue

        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onValueChange(item.value)}
            className={cn(
              "flex h-11 shrink-0 items-center gap-2 border-b-2 text-sm font-medium transition-colors",
              active
                ? "border-primary text-primary-strong"
                : "border-transparent text-neutral-500 hover:text-neutral-950 dark:text-neutral-400 dark:hover:text-neutral-50"
            )}
          >
            {item.icon}
            {item.label}
          </button>
        )
      })}
    </div>
  )
}
