'use client'

import { FormEvent, useEffect, useMemo, useState } from 'react'
import { useParams } from 'next/navigation'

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
  submissionToken?: string
  error?: string
}

type SubmissionResponse = {
  success?: boolean
  error?: string
}

export default function PublicWebformPage() {
  const params = useParams<{ id: string }>()
  const formId = typeof params?.id === 'string' ? params.id : ''
  const [webform, setWebform] = useState<WebformResponse['webform']>()
  const [submissionToken, setSubmissionToken] = useState<string>("")
  const [values, setValues] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadWebform() {
      try {
        const response = await fetch(`/api/public/webforms/${formId}`, {
          cache: 'no-store',
        })
        const payload = (await response.json().catch(() => ({}))) as WebformResponse

        if (!active) {
          return
        }

        if (!response.ok || !payload.webform) {
          setError(payload.error ?? 'Forma topilmadi')
          return
        }

        setWebform(payload.webform)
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
  }, [formId])

  const fields = useMemo(() => webform?.fieldsJson ?? [], [webform?.fieldsJson])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError(null)
    setSuccess(null)

    try {
      const response = await fetch(`/api/public/webforms/${formId}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          ...values,
          _hp_: '',
          _wfToken: submissionToken,
        }),
      })
      const payload = (await response.json().catch(() => ({}))) as SubmissionResponse

      if (!response.ok || !payload.success) {
        setError(payload.error ?? "Yuborishda xatolik yuz berdi")
        return
      }

      setSuccess('Rahmat. So‘rovingiz yuborildi.')
      setValues({})
    } catch {
      setError("Tarmoq xatosi yuz berdi")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto w-full max-w-xl">
        <section className="rounded-xl border bg-card shadow-sm">
          <header className="border-b px-6 py-5">
            <h1 className="text-xl font-semibold">
              {loading ? 'Forma yuklanmoqda...' : webform?.name ?? 'Webform'}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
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
                <div className="h-10 rounded-md bg-muted" />
                <div className="h-10 rounded-md bg-muted" />
                <div className="h-24 rounded-md bg-muted" />
              </div>
            ) : webform ? (
              <form className="space-y-4" onSubmit={handleSubmit}>
                {fields.map((field) => {
                  const inputType =
                    field.type === 'email'
                      ? 'email'
                      : field.type === 'phone'
                        ? 'tel'
                        : 'text'

                  return (
                    <div key={field.key} className="space-y-2">
                      <label htmlFor={field.key} className="text-sm font-medium text-foreground">
                        {field.label}
                        {field.required ? <span className="ml-1 text-destructive">*</span> : null}
                      </label>
                      {field.type === 'textarea' ? (
                        <textarea
                          id={field.key}
                          required={field.required}
                          className="min-h-24 w-full rounded-md border bg-background px-3 py-2 text-sm"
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
                          className="h-10 w-full rounded-md border bg-background px-3 text-sm"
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

                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex h-10 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60"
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
