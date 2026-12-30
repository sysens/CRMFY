"use client"

import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { useWorkspaceSettings } from "@/lib/client/hooks/use-workspace-settings"
import { formatCurrencyValue } from "@/lib/currency"
import { formatUzDate } from "@/lib/shared/uz-date"
import type {
  CustomerProfile,
  CustomerProfileApplication,
  CustomerProfileCustomField,
  CustomerProfileDeal,
  CustomerProfileLead,
  CustomerProfileNamedRef,
} from "@/lib/types/customer-profile"

function text(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === "") {
    return "—"
  }

  return String(value)
}

function formatDate(value: string | null): string {
  if (!value) return "—"
  return formatUzDate(value, { year: true })
}

function formatMoney(cents: number, currency: string): string {
  return formatCurrencyValue(cents / 100, currency, { maximumFractionDigits: 0 })
}

function refName(ref: CustomerProfileNamedRef | null): string {
  return ref?.name || "—"
}

function InfoGrid({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {rows.map((row) => (
        <div key={row.label} className="rounded-md border border-border/70 bg-neutral-50 px-3 py-2 dark:bg-neutral-950">
          <div className="text-xs font-medium text-neutral-500 dark:text-neutral-400">{row.label}</div>
          <div className="mt-1 min-w-0 truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">{row.value}</div>
        </div>
      ))}
    </div>
  )
}

function TimelineRow({
  title,
  meta,
  badge,
}: {
  title: string
  meta: string
  badge: string
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/70 px-3 py-2">
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">{title}</div>
        <div className="mt-1 truncate text-xs text-neutral-500 dark:text-neutral-400">{meta}</div>
      </div>
      <Badge variant="outline">{badge}</Badge>
    </div>
  )
}

function customFieldRows(fields: CustomerProfileCustomField[]) {
  return fields.map((field) => ({
    label: field.label,
    value: field.type === "date" && /^\d{4}-\d{2}-\d{2}$/.test(field.value ?? "") ? formatDate(field.value) : text(field.value),
  }))
}

function leadTitle(lead: CustomerProfileLead): string {
  return lead.title || lead.name || lead.phone || lead.email || lead.id
}

function dealTitle(deal: CustomerProfileDeal): string {
  return `${deal.title} · ${formatMoney(deal.valueCents, deal.currency)}`
}

function applicationTitle(application: CustomerProfileApplication): string {
  return `${application.university.name || "Universitet"} · ${application.program.name || "Dastur"}`
}

export function CustomerMainTab({ profile }: { profile: CustomerProfile }) {
  const { isEnabled } = useWorkspaceSettings()
  // Ta'lim moduli (universitet/fakultet/dastur, arizalar) o'chiq bo'lsa ko'rsatilmaydi
  const educationEnabled = isEnabled("education")
  const visibleApplications = educationEnabled ? profile.applications : []

  const personalRows = [
    { label: "Ism", value: profile.name },
    { label: "Telefon", value: text(profile.phone) },
    { label: "Email", value: text(profile.email) },
    { label: "Mas'ul", value: profile.owner?.name || profile.owner?.email || "—" },
    { label: "Manba", value: refName(profile.leadSource) },
    { label: "Bosqich", value: profile.primaryStage },
    { label: "Xizmat turi", value: profile.serviceType?.name || "—" },
    { label: "Yaratilgan", value: formatDate(profile.createdAt) },
  ]

  const educationRows = [
    { label: "Universitet", value: refName(profile.university) },
    { label: "Fakultet", value: refName(profile.faculty) },
    { label: "Dastur", value: refName(profile.program) },
    { label: "Daraja", value: profile.program?.degree || "—" },
  ]

  const customRows = customFieldRows(profile.customFields)
  // `files` ichida fayli bor CRM hujjatlari ham bor — ular `documents`da allaqachon sanalgan
  const uploadedFilesCount = profile.files.filter((file) => file.sourceType !== "document").length

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="space-y-4">
        <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
          <CardHeader>
            <CardTitle className="text-base">Asosiy ma'lumotlar</CardTitle>
          </CardHeader>
          <CardContent>
            <InfoGrid rows={personalRows} />
          </CardContent>
        </Card>

        {educationEnabled ? (
          <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
            <CardHeader>
              <CardTitle className="text-base">Ta'lim ma'lumotlari</CardTitle>
            </CardHeader>
            <CardContent>
              <InfoGrid rows={educationRows} />
            </CardContent>
          </Card>
        ) : null}

        {customRows.length ? (
          <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
            <CardHeader>
              <CardTitle className="text-base">Maxsus maydonlar</CardTitle>
            </CardHeader>
            <CardContent>
              <InfoGrid rows={customRows} />
            </CardContent>
          </Card>
        ) : null}
      </div>

      <div className="space-y-4">
        <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
          <CardHeader>
            <CardTitle className="text-base">Hisob</CardTitle>
          </CardHeader>
          <CardContent>
            <InfoGrid
              rows={[
                { label: "Lidlar", value: String(profile.stats.leads) },
                { label: "Bitimlar", value: String(profile.stats.deals) },
                ...(educationEnabled ? [{ label: "Arizalar", value: String(profile.stats.applications) }] : []),
                { label: "Hujjatlar", value: String(profile.stats.documents + uploadedFilesCount) },
              ]}
            />
          </CardContent>
        </Card>

        <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
          <CardHeader>
            <CardTitle className="text-base">Oxirgi jarayonlar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {profile.deals.slice(0, 4).map((deal) => (
              <TimelineRow key={deal.id} title={dealTitle(deal)} meta={deal.pipeline.name || "Voronka"} badge={deal.stage.name || "Bosqich"} />
            ))}
            {visibleApplications.slice(0, 4).map((application) => (
              <TimelineRow key={application.id} title={applicationTitle(application)} meta={formatDate(application.createdAt)} badge={application.statusLabel} />
            ))}
            {profile.leads.slice(0, 4).map((lead) => (
              <TimelineRow key={lead.id} title={leadTitle(lead)} meta={formatDate(lead.createdAt)} badge={lead.statusLabel} />
            ))}
            {!profile.deals.length && !visibleApplications.length && !profile.leads.length ? (
              <div className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400">
                Jarayonlar yo'q
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
