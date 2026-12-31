"use client"

import Link from "next/link"
import { CalendarDays, Mail, MapPin, Phone, UserRound } from "lucide-react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { useWorkspaceSettings } from "@/lib/client/hooks/use-workspace-settings"
import { formatUzDate } from "@/lib/shared/uz-date"
import type { CustomerProfile } from "@/lib/types/customer-profile"

function initials(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .join("")
    .slice(0, 2)
    .toUpperCase() || "M"
}

function formatDate(value: string): string {
  return formatUzDate(value, { year: true })
}

export function CustomerProfileHeader({ profile }: { profile: CustomerProfile }) {
  const { isEnabled } = useWorkspaceSettings()
  // Universitet/dastur faqat ta'lim moduli yoqilgan workspace'larda ko'rsatiladi
  const location = isEnabled("education")
    ? [profile.university?.name, profile.program?.name].filter(Boolean).join(" / ")
    : ""

  return (
    <section className="rounded-xl border border-border bg-neutral-50 p-4 shadow-sm dark:bg-neutral-900">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar className="h-20 w-20 shrink-0 border border-border bg-neutral-200 text-xl dark:bg-neutral-800">
            {profile.avatarUrl ? <AvatarImage src={profile.avatarUrl} alt={profile.name} /> : null}
            <AvatarFallback>{initials(profile.name)}</AvatarFallback>
          </Avatar>

          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-semibold tracking-normal text-neutral-950 dark:text-neutral-50">
                {profile.name}
              </h1>
              <Badge variant="secondary">{profile.primaryStage}</Badge>
              {profile.archivedAt && profile.primaryStage !== "Arxivlangan" ? (
                <Badge variant="outline">Arxivlangan</Badge>
              ) : null}
            </div>
            <div className="text-sm font-medium text-neutral-500 dark:text-neutral-400">
              CRMFY ID: <span className="font-mono text-neutral-800 dark:text-neutral-200">{profile.crmfyId}</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-neutral-500 dark:text-neutral-400">
              {profile.email ? (
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5" />
                  {profile.email}
                </span>
              ) : null}
              {profile.phone ? (
                <span className="inline-flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" />
                  {profile.phone}
                </span>
              ) : null}
              {location ? (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  {location}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" />
                {formatDate(profile.createdAt)}
              </span>
            </div>
          </div>
        </div>

        <Button asChild className={cn("self-start lg:self-center")}>
          <Link href="/contacts">
            <UserRound className="h-4 w-4" />
            Mijozlar
          </Link>
        </Button>
      </div>
    </section>
  )
}
