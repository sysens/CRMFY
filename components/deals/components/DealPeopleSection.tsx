/**
 * Deal People Section Component
 *
 * Bitim bilan bog'liq shaxslar bo'limi
 */

"use client"

import { User } from "lucide-react"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Separator } from "@/components/ui/separator"
import type { Deal } from "../types"
import { getInitials } from "../utils/formatters"
import {
  DEFAULT_CONTACT_INITIAL,
  DEFAULT_CONTACT_NAME,
  DEFAULT_OWNER_TEXT,
  LABEL_CONTACT,
  LABEL_OWNER,
  LABEL_PEOPLE,
} from "../constants"

interface DealPeopleSectionProps {
  deal: Deal
  onDealUpdate?: () => void
}

export function DealPeopleSection({ deal }: DealPeopleSectionProps) {
  return (
    <Card className="gap-0 rounded-2xl border-neutral-200/70 bg-neutral-50/72 shadow-sm backdrop-blur-xl dark:border-neutral-800/80 dark:bg-neutral-900/62">
      <CardHeader className="border-b border-neutral-200/70 dark:border-neutral-800/80">
        <CardTitle className="text-base text-neutral-950 dark:text-neutral-50">{LABEL_PEOPLE}</CardTitle>
        <CardDescription className="text-neutral-500 dark:text-neutral-400">Kontakt va mas&apos;ul sotuvchi ma&apos;lumotlari.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-5">
        {deal.contact ? (
          <div className="rounded-xl border border-orange-400/20 bg-orange-400/8 p-4">
            <p className="mb-2 text-[10px] font-bold uppercase text-orange-600 dark:text-orange-300">
              {LABEL_CONTACT}
            </p>
            <div className="flex items-center gap-3">
              <div
                className="flex h-9 w-9 items-center justify-center rounded-full bg-neutral-200 text-xs font-bold text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                aria-hidden="true"
              >
                {getInitials(deal.contact.name, DEFAULT_CONTACT_INITIAL)}
              </div>
              <div>
                <p className="text-sm font-bold text-neutral-950 dark:text-neutral-50">
                  {deal.contact.name || DEFAULT_CONTACT_NAME}
                </p>
                {deal.contact.email ? (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">{deal.contact.email}</p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}
        <Separator className="bg-neutral-200/70 dark:bg-neutral-800/80" />
        <div className="flex items-start gap-3 rounded-xl border border-neutral-200/70 bg-neutral-50/70 p-3 dark:border-neutral-800/80 dark:bg-neutral-950/40">
          <User size={18} className="mt-0.5 text-neutral-500 dark:text-neutral-400" aria-hidden="true" />
          <div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{LABEL_OWNER}</p>
            <p className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
              {deal.owner?.name || deal.owner?.email || DEFAULT_OWNER_TEXT}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
