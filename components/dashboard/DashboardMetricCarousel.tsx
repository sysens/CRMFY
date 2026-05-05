'use client'

import { useMemo, useState, type MouseEvent } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, MoreHorizontal, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface DashboardMetricCard {
  id: string
  title: string
  value: string
  subtitle?: string
  detail: string
  colorClassName: string
  icon: LucideIcon
  onOpen?: () => void
}

interface DashboardMetricCarouselProps {
  cards: DashboardMetricCard[]
  defaultActiveId?: string
}

function getInitialActiveId(cards: DashboardMetricCard[], defaultActiveId?: string) {
  if (defaultActiveId && cards.some((card) => card.id === defaultActiveId)) {
    return defaultActiveId
  }

  return null
}

export function DashboardMetricCarousel({ cards, defaultActiveId }: DashboardMetricCarouselProps) {
  const [activeId, setActiveId] = useState<string | null>(() => getInitialActiveId(cards, defaultActiveId))

  const activeCard = useMemo(
    () => (activeId ? cards.find((card) => card.id === activeId) ?? null : null),
    [activeId, cards]
  )
  const compactCards = activeCard ? cards.filter((card) => card.id !== activeCard.id) : cards

  if (cards.length === 0) {
    return null
  }

  const resetToGrid = () => {
    if (activeCard) setActiveId(null)
  }

  const keepActiveState = (event: MouseEvent<HTMLElement>) => {
    event.stopPropagation()
  }

  return (
    <section
      className="h-[260px] w-full max-w-[420px] select-none overflow-hidden"
      onClick={resetToGrid}
    >
      <div className="flex h-full w-full flex-col gap-3">
        <AnimatePresence mode="popLayout">
          {activeCard ? (
            <motion.article
              key={activeCard.id}
              layoutId={activeCard.id}
              onClick={keepActiveState}
              className={cn(
                'relative flex h-[140px] w-full flex-col justify-between overflow-hidden rounded-[28px] p-5 text-white shadow-xl',
                activeCard.colorClassName
              )}
              transition={{ type: 'spring', bounce: 0.18, duration: 0.58 }}
            >
              <div className="relative flex items-start justify-between gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-md">
                  <activeCard.icon className="h-8 w-8" />
                </div>

                {activeCard.onOpen ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      activeCard.onOpen?.()
                    }}
                    className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-bold text-white backdrop-blur-md transition-colors hover:bg-white/25"
                  >
                    Ko&apos;rish
                    <ArrowUpRight className="h-4 w-4" />
                  </button>
                ) : (
                  <div className="rounded-full bg-white/15 px-4 py-2 text-sm font-bold text-white/80 backdrop-blur-md">
                    Statistika
                  </div>
                )}
              </div>

              <div className="relative flex min-w-0 items-end justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="truncate text-2xl font-semibold leading-tight tracking-tight">
                    {activeCard.title}
                  </h3>
                  <div className="mt-2 flex items-end gap-3">
                    <p className="text-3xl font-black leading-none tracking-tight">
                      {activeCard.value}
                    </p>
                    {activeCard.subtitle ? (
                      <p className="pb-0.5 text-base font-bold text-white/70">
                        {activeCard.subtitle}
                      </p>
                    ) : null}
                  </div>
                  <p className="mt-2 truncate text-xs font-bold text-white/75">
                    {activeCard.detail}
                  </p>
                </div>
              </div>
            </motion.article>
          ) : null}
        </AnimatePresence>

        <motion.div
          layout
          className={cn(
            'grid gap-3 transition-all duration-500',
            activeCard ? 'grid-cols-3' : 'h-full grid-cols-2 grid-rows-2'
          )}
        >
          {compactCards.map((card) => (
            <motion.button
              key={card.id}
              type="button"
              layoutId={card.id}
              onClick={(event) => {
                event.stopPropagation()
                setActiveId(card.id)
              }}
              transition={{ type: 'spring', bounce: 0.18, duration: 0.58 }}
              className={cn(
                'relative flex flex-col justify-between overflow-hidden rounded-[24px] p-4 text-left text-white shadow-lg outline-none transition-transform hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                activeCard ? 'h-[108px]' : 'h-full',
                card.colorClassName
              )}
              aria-label={`${card.title} metrikasini ochish`}
            >
              <div className="relative flex items-start justify-between">
                <card.icon className={cn('shrink-0', activeCard ? 'h-5 w-5' : 'h-7 w-7')} />
                <span className="rounded-full bg-white/15 p-1.5">
                  <MoreHorizontal className="h-4 w-4" />
                </span>
              </div>

              <div className="relative min-w-0">
                <h4
                  className={cn(
                    'truncate font-semibold leading-tight text-white/90',
                    activeCard ? 'text-xs' : 'text-sm'
                  )}
                >
                  {card.title}
                </h4>
                <p
                  className={cn(
                    'mt-1 truncate font-black leading-none',
                    activeCard ? 'text-sm' : 'text-lg'
                  )}
                >
                  {card.value}
                </p>
                {card.subtitle ? (
                  <p className="mt-1 truncate text-xs font-bold text-white/60">
                    {card.subtitle}
                  </p>
                ) : null}
              </div>
            </motion.button>
          ))}
        </motion.div>
      </div>
    </section>
  )
}
