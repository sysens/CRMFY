'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'
import Script from 'next/script'

type WebformField = {
  key: string
  label: string
  type: 'text' | 'email' | 'phone' | 'textarea'
  required?: boolean
}

type WebformResponse = {
  webform?: {
    id: string
    name: string
    fieldsJson: WebformField[]
    enabled: boolean
  }
  verification?: {
    turnstileRequired: boolean
    turnstileSiteKey: string | null
  }
  submissionToken?: string
  error?: string
}

type SubmissionResponse = {
  success?: boolean
  error?: string
}

interface TurnstileRenderOptions {
  sitekey: string
  action: string
  cData: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string
  reset(widgetId?: string): void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

export default function PublicWebformPage() {
  const params = useParams<{ id: string }>()
  const formId = typeof params?.id === 'string' ? params.id : ''
  const [webform, setWebform] = useState<WebformResponse['webform']>()
  const [turnstileRequired, setTurnstileRequired] = useState(false)
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null)
  const [turnstileScriptReady, setTurnstileScriptReady] = useState(false)
  const [turnstileToken, setTurnstileToken] = useState('')
  const [turnstileWidgetId, setTurnstileWidgetId] = useState<string | null>(null)
  const [submissionToken, setSubmissionToken] = useState<string>("")
  const [values, setValues] = useState<Record<string, string>>({})
  const [honeypotValue, setHoneypotValue] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const refreshSubmissionContext = useCallback(async (): Promise<WebformResponse> => {
    const response = await fetch(`/api/public/webforms/${formId}`, {
      cache: 'no-store',
      credentials: 'same-origin',
    })
    const payload = (await response.json().catch(() => ({}))) as WebformResponse

    if (!response.ok) {
      throw new Error(payload.error ?? 'Forma topilmadi')
    }

    setTurnstileRequired(Boolean(payload.verification?.turnstileRequired))
    setTurnstileSiteKey(payload.verification?.turnstileSiteKey ?? null)
    setSubmissionToken(payload.submissionToken ?? '')
    return payload
  }, [formId])

  useEffect(() => {
    let active = true

    async function loadWebform() {
      try {
        const payload = await refreshSubmissionContext()

        if (!active) {
          return
        }

        if (!payload.webform) {
          setError(payload.error ?? 'Forma topilmadi')
          return
        }

        setWebform(payload.webform)
        setTurnstileRequired(Boolean(payload.verification?.turnstileRequired))
        setTurnstileSiteKey(payload.verification?.turnstileSiteKey ?? null)
        setSubmissionToken(payload.submissionToken ?? "")
      } catch {
        if (active) {
          setError("Formani yuklashda xatolik yuz berdi")
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    if (!formId) {
      setLoading(false)
      setError("Forma identifikatori topilmadi")
      return () => {
        active = false
      }
    }

    void loadWebform()

    return () => {
      active = false
    }
  }, [formId, refreshSubmissionContext])

  const fields = useMemo(() => webform?.fieldsJson ?? [], [webform?.fieldsJson])

  useEffect(() => {
    if (!turnstileRequired || !turnstileSiteKey || !turnstileScriptReady) {
      return
    }

    const widgetContainer = document.getElementById('webform-turnstile')
    if (!widgetContainer || turnstileWidgetId || !window.turnstile) {
      return
    }

    const widgetId = window.turnstile.render(widgetContainer, {
      sitekey: turnstileSiteKey,
      action: 'webform_submit',
      cData: formId,
      callback: (token) => setTurnstileToken(token),
      'expired-callback': () => setTurnstileToken(''),
      'error-callback': () => setTurnstileToken(''),
    })

    setTurnstileWidgetId(widgetId)
  }, [formId, turnstileRequired, turnstileScriptReady, turnstileSiteKey, turnstileWidgetId])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    setSuccess(null)

    if (turnstileRequired && !turnstileToken) {
      setSubmitting(false)
      setError('Human verification kerak')
      return
    }

    try {
      const response = await fetch(`/api/public/webforms/${formId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webform-Submit-Token': submissionToken,
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          ...values,
          turnstileToken,
          _hp_: honeypotValue,
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as SubmissionResponse

      if (!response.ok || !payload.success) {
        if (payload.error === 'Invalid submission token') {
          try {
            await refreshSubmissionContext()
            setError("Yuborish tokeni yangilandi. Iltimos, qayta yuboring.")
          } catch {
            setError("Yuborish tokeni yangilanmadi. Sahifani qayta yuklang.")
          }
          return
        }
        setError(payload.error ?? "Yuborishda xatolik yuz berdi")
        return
      }

      setSuccess('Rahmat. So‘rovingiz yuborildi.')
      setValues({})
      setHoneypotValue('')
      setTurnstileToken('')
      void refreshSubmissionContext().catch(() => null)
      if (turnstileWidgetId && window.turnstile) {
        window.turnstile.reset(turnstileWidgetId)
      }
    } catch {
      setError("Tarmoq xatosi yuz berdi")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-neutral-50 dark:bg-neutral-950 px-4 py-8 text-neutral-950 dark:text-neutral-50">
      {turnstileRequired && turnstileSiteKey ? (
        <Script
          src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
          strategy="afterInteractive"
          onLoad={() => setTurnstileScriptReady(true)}
        />
      ) : null}
      <div className="mx-auto w-full max-w-xl">
        <section className="rounded-xl border bg-neutral-50 dark:bg-neutral-900 shadow-sm">
          <header className="border-b px-6 py-5">
            <h1 className="text-xl font-semibold">
              {loading ? 'Forma yuklanmoqda...' : webform?.name ?? 'Webform'}
            </h1>
            <p className="mt-1 text-sm text-neutral-500 dark:text-neutral-400">
              Ma&apos;lumotlarni to&apos;ldiring va yuboring.
            </p>
          </header>

          <div className="px-6 py-5">
            {error ? (
              <div className="mb-4 rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            ) : null}

            {success ? (
              <div className="mb-4 rounded-md border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-700 dark:text-emerald-300">
                {success}
              </div>
            ) : null}

            {loading ? (
              <div className="space-y-3">
                <div className="h-10 rounded-md bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-10 rounded-md bg-neutral-200 dark:bg-neutral-800" />
                <div className="h-24 rounded-md bg-neutral-200 dark:bg-neutral-800" />
              </div>
            ) : webform ? (
              <form className="space-y-4" onSubmit={handleSubmit}>
                <div className="absolute left-[-10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
                  <label htmlFor="_hp_">Sahifa maydoni</label>
                  <input
                    id="_hp_"
                    name="_hp_"
                    type="text"
                    autoComplete="off"
                    tabIndex={-1}
                    value={honeypotValue}
                    onChange={(event) => setHoneypotValue(event.target.value)}
                  />
                </div>
                {fields.map((field) => {
                  const inputType =
                    field.type === 'email'
                      ? 'email'
                      : field.type === 'phone'
                        ? 'tel'
                        : 'text'

                  return (
                    <div key={field.key} className="space-y-2">
                      <label htmlFor={field.key} className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                        {field.label}
                        {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                      </label>
                      {field.type === 'textarea' ? (
                        <textarea
                          id={field.key}
                          required={field.required}
                          className="min-h-24 w-full rounded-md border bg-neutral-50 dark:bg-neutral-950 px-3 py-2 text-sm"
                          value={values[field.key] ?? ''}
                          onChange={(event) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                        />
                      ) : (
                        <input
                          id={field.key}
                          type={inputType}
                          required={field.required}
                          className="h-10 w-full rounded-md border bg-neutral-50 dark:bg-neutral-950 px-3 text-sm"
                          value={values[field.key] ?? ''}
                          onChange={(event) =>
                            setValues((current) => ({
                              ...current,
                              [field.key]: event.target.value,
                            }))
                          }
                        />
                      )}
                    </div>
                  )
                })}

                {turnstileRequired ? (
                  <div className="space-y-2">
                    <label className="text-sm font-medium text-neutral-950 dark:text-neutral-50">
                      Human verification
                    </label>
                    {turnstileSiteKey ? (
                      <div id="webform-turnstile" className="min-h-16 rounded-md border bg-neutral-50 dark:bg-neutral-950 p-2" />
                    ) : (
                      <div className="rounded-md border border-destructive/20 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                        Human verification sozlanmagan
                      </div>
                    )}
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 items-center justify-center rounded-md bg-orange-500 px-4 text-sm font-medium text-white disabled:opacity-60"
                >
                  {submitting ? 'Yuborilmoqda...' : 'Yuborish'}
                </button>
              </form>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  )
}
