"use client"

import { ExternalLink, FileText } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { siteFileUrl } from "@/lib/client/file-url"
import { formatUzDate } from "@/lib/shared/uz-date"
import type { CustomerProfile } from "@/lib/types/customer-profile"

function formatDate(value: string): string {
  return formatUzDate(value, { year: true })
}

const DOCUMENT_STATUS_LABELS: Record<string, string> = {
  created: "Yaratilgan",
  sent_for_signature: "Imzolashga yuborilgan",
  viewed: "Mijoz ko'rgan",
  recipient_signed: "Mijoz imzolagan",
  completed: "Imzolangan",
}

export function CustomerDocumentsTab({ profile }: { profile: CustomerProfile }) {
  // CRM hujjatlari quyidagi ro'yxatda chiqadi, ikki marta ko'rsatilmaydi
  const uploadedFiles = profile.files.filter((file) => file.sourceType !== "document")

  return (
    <div className="space-y-4">
      <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
        <CardHeader>
          <CardTitle className="text-base">Maxsus maydon fayllari</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {uploadedFiles.map((file) => (
            <div key={`${file.sourceType}-${file.id}`} className="flex items-center justify-between gap-3 rounded-md border border-border/70 px-3 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <FileText className="h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">{file.fileName}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                    <span>{file.label}</span>
                    <Badge variant="outline">{file.sourceLabel}</Badge>
                    <span>{formatDate(file.createdAt)}</span>
                  </div>
                </div>
              </div>
              <Button asChild variant="ghost" size="icon-sm">
                <a href={siteFileUrl(file.url)} target="_blank" rel="noreferrer" aria-label={`${file.fileName}ni ochish`}>
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            </div>
          ))}
          {!uploadedFiles.length ? (
            <div className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400 md:col-span-2">
              Maxsus maydonlarga fayl yuklanmagan
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="rounded-xl border-border bg-neutral-50 shadow-sm dark:bg-neutral-900">
        <CardHeader>
          <CardTitle className="text-base">CRM hujjatlari</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {profile.documents.map((document) => (
            <div key={document.id} className="flex items-center justify-between gap-3 rounded-md border border-border/70 px-3 py-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-neutral-950 dark:text-neutral-50">{document.title}</div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                  <Badge variant="outline">{DOCUMENT_STATUS_LABELS[document.status] ?? document.status}</Badge>
                  <span>{document.fileName || "Fayl yo'q"}</span>
                  <span>{formatDate(document.createdAt)}</span>
                </div>
              </div>
              {document.fileUrl || document.publicUrl ? (
                <Button asChild variant="ghost" size="icon-sm">
                  <a href={siteFileUrl(document.fileUrl || document.publicUrl || "#")} target="_blank" rel="noreferrer" aria-label={`${document.title}ni ochish`}>
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </Button>
              ) : null}
            </div>
          ))}
          {!profile.documents.length ? (
            <div className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-neutral-500 dark:text-neutral-400 md:col-span-2">
              CRM hujjatlari topilmadi
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
}
