'use client'

import { useId, useState, type FormEvent } from 'react'
import useSWR, { mutate as mutateGlobal } from 'swr'
import { Check, Loader2, Send, ShieldCheck, X } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/client/api'
import { normalizeNumberInput } from '@/lib/currency'
import type { JsonValue } from '@/lib/shared/json'
import { formatUzDate } from '@/lib/shared/uz-date'
import { WORKFLOW_ENTITY_LABELS } from '@/lib/shared/workflow-fields'

interface PendingRequest {
  kind: 'approval' | 'form'
  id: string
  workflowId: string
  workflowName: string
  entityType: string | null
  entityTitle: string | null
  title: string | null
  description: string | null
  targetUserName: string | null
  requestedAt: string
  formSchema: JsonValue | null
}

interface FormField {
  key: string
  label: string
  type: string
  required: boolean
  options: string[]
}

const INPUT_TYPES: ReadonlySet<string> = new Set(['date', 'email', 'tel', 'url'])

/** Forma sxemasi qo'lda yozilgan JSON — tushunarsiz bo'lsa ham javob berish mumkin bo'lishi kerak. */
function getFormFields(schema: JsonValue | null): FormField[] {
  const rawFields = schema && typeof schema === 'object' && !Array.isArray(schema) ? schema.fields : null
  const fields = (Array.isArray(rawFields) ? rawFields : []).flatMap((field): FormField[] => {
    if (!field || typeof field !== 'object' || Array.isArray(field)) return []
    const key = field.key ?? field.id
    if (typeof key !== 'string' || !key) return []
    return [{
      key,
      label: typeof field.label === 'string' ? field.label : key,
      type: typeof field.type === 'string' ? field.type : 'text',
      required: field.required !== false,
      options: Array.isArray(field.options)
        ? field.options.filter((option): option is string => typeof option === 'string' && option !== '')
        : [],
    }]
  })
  return fields.length > 0 ? fields : [{ key: 'comment', label: 'Javob', type: 'textarea', required: true, options: [] }]
}

function PendingRequestItem({ item, onResolved }: { item: PendingRequest; onResolved: () => Promise<unknown> }) {
  const fieldId = useId()
  const [busy, setBusy] = useState(false)
  const fields = item.kind === 'form' ? getFormFields(item.formSchema) : []
  const numberFields = fields.filter((field) => field.type === 'number' && field.options.length === 0)

  const send = async (action: 'approve' | 'reject' | 'submit-form', form: HTMLFormElement) => {
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>
    for (const { key } of numberFields) values[key] = normalizeNumberInput(values[key] ?? '')
    setBusy(true)
    try {
      await api.request(`/api/workflows/${item.workflowId}/${action}`, {
        method: 'POST',
        body: JSON.stringify(
          action === 'submit-form'
            ? { formRequestId: item.id, submission: values }
            : { approvalId: item.id, note: values.note || null }
        ),
      })
      toast.success(
        action === 'approve' ? 'Tasdiqlandi' : action === 'reject' ? 'Rad etildi' : 'Forma yuborildi'
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Xatolik yuz berdi')
    } finally {
      // Hal qilingan so'rov ro'yxatdan yo'qolguncha tugmalar qayta bosilmasin.
      await onResolved().catch(() => undefined)
      setBusy(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const invalid = numberFields.find((field) => !Number.isFinite(Number(normalizeNumberInput(String(values.get(field.key) ?? '')))))
    if (invalid) {
      toast.error(`"${invalid.label}" maydoniga son yozing, masalan: 12,5`)
      return
    }
    void send(item.kind === 'approval' ? 'approve' : 'submit-form', event.currentTarget)
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-border/60 px-3 py-3">
      <div>
        <p className="font-medium">{item.title || item.workflowName}</p>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          {[
            [WORKFLOW_ENTITY_LABELS[item.entityType ?? ''], item.entityTitle].filter(Boolean).join(': '),
            item.workflowName,
            item.targetUserName ? `Mas'ul: ${item.targetUserName}` : null,
            formatUzDate(item.requestedAt, { time: true, year: true }),
          ].filter(Boolean).join(' • ')}
        </p>
        {item.description ? <p className="mt-1 text-sm">{item.description}</p> : null}
      </div>

      {item.kind === 'approval' ? (
        <div className="space-y-1">
          <Label htmlFor={`${fieldId}-note`} className="text-xs">Izoh (ixtiyoriy)</Label>
          <Input id={`${fieldId}-note`} name="note" maxLength={1000} className="h-8 text-sm" />
        </div>
      ) : (
        fields.map((field) => {
          const id = `${fieldId}-${field.key}`
          return (
            <div key={field.key} className="space-y-1">
              <Label htmlFor={id} className="text-xs">{field.label}</Label>
              {field.options.length > 0 ? (
                <Select name={field.key} required={field.required}>
                  <SelectTrigger id={id} className="h-8 text-sm">
                    <SelectValue placeholder="Tanlang" />
                  </SelectTrigger>
                  <SelectContent>
                    {field.options.map((option) => (
                      <SelectItem key={option} value={option}>{option}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : field.type === 'textarea' ? (
                <Textarea id={id} name={field.key} required={field.required} rows={2} className="text-sm" />
              ) : (
                <Input
                  id={id}
                  name={field.key}
                  // type="number" emas: brauzer vergulni indamay tashlab, 12,5 ni 125 qiladi
                  type={INPUT_TYPES.has(field.type) ? field.type : 'text'}
                  inputMode={field.type === 'number' ? 'decimal' : undefined}
                  required={field.required}
                  className="h-8 text-sm"
                />
              )}
            </div>
          )
        })
      )}

      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" />
          ) : item.kind === 'approval' ? (
            <Check className="mr-1 h-4 w-4" />
          ) : (
            <Send className="mr-1 h-4 w-4" />
          )}
          {item.kind === 'approval' ? 'Tasdiqlash' : 'Yuborish'}
        </Button>
        {item.kind === 'approval' ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={(event) => {
              if (event.currentTarget.form) void send('reject', event.currentTarget.form)
            }}
          >
            <X className="mr-1 h-4 w-4" />
            Rad etish
          </Button>
        ) : null}
      </div>
    </form>
  )
}

/** `emptyText` berilmasa, so'rov bo'lmaganda hech narsa ko'rsatilmaydi. */
export function PendingWorkflowRequests({ emptyText, className }: { emptyText?: string; className?: string }) {
  const { data, error, mutate } = useSWR<{ items: PendingRequest[] }, Error>(
    '/api/workflows/pending',
    (url: string) => api.request<{ items: PendingRequest[] }>(url),
    { refreshInterval: 60_000 }
  )
  const items = data?.items ?? []

  if (items.length === 0 && !error && !emptyText) return null

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          Javobingizni kutayotgan so&apos;rovlar
        </CardTitle>
        <CardDescription>Jarayonlar siz tasdiqlaguningizcha yoki formani to&apos;ldirguningizcha to&apos;xtab turadi.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
        {data && items.length === 0 ? (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">{emptyText}</p>
        ) : null}
        {items.map((item) => (
          <PendingRequestItem
            key={item.id}
            item={item}
            // Sozlamalardagi yonma-yon ro'yxatda ham jarayon holati yangilansin.
            onResolved={() => Promise.all([mutate(), mutateGlobal('/api/workflows/executions')])}
          />
        ))}
      </CardContent>
    </Card>
  )
}
