import { useEffect } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import PublicWebformPage from '../page'

vi.mock('next/navigation', () => ({ useParams: () => ({ id: 'wf_1' }) }))
vi.mock('next/script', () => ({
  default: function Script({ onLoad }: { onLoad: () => void }) {
    useEffect(() => onLoad(), [onLoad])
    return null
  },
}))

const fetchMock = vi.fn()
const turnstile = { render: vi.fn(), reset: vi.fn() }
let issuedTokens = 0

function formResponse() {
  issuedTokens += 1
  return Response.json({
    webform: {
      id: 'wf_1',
      name: 'Ariza',
      enabled: true,
      fieldsJson: [
        { key: 'name', label: 'Ism', type: 'text' },
        { key: 'field_2', label: "Otasining Ism", type: 'text', required: true },
      ],
    },
    verification: { turnstileRequired: true, turnstileSiteKey: 'site-key' },
    submissionToken: `token-${issuedTokens}`,
  })
}

function submitCalls() {
  return fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/submit'))
}

/** Yuborishlarga navbat bilan javob beradi; forma har so'ralganda yangi token bilan qaytadi. */
function respondToSubmits(...responses: Array<() => Response | Promise<never>>) {
  fetchMock.mockImplementation(async (url: string) =>
    url.endsWith('/submit') ? responses[submitCalls().length - 1]?.() : formResponse()
  )
}

/** Turnstile tekshiruvidan o'tib formani yuboradi; majburiy maydonga brauzer o'tkazib yuboradigan probel yoziladi. */
async function submitForm(turnstileToken: string) {
  await waitFor(() => expect(turnstile.render).toHaveBeenCalled())
  fireEvent.change(await screen.findByLabelText(/Otasining Ism/), { target: { value: ' ' } })
  act(() => turnstile.render.mock.calls[0]?.[1].callback(turnstileToken))
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Yuborish' })
  await waitFor(() => expect(button.disabled).toBe(false))
  fireEvent.click(button)
}

describe('PublicWebformPage', () => {
  beforeEach(() => {
    issuedTokens = 0
    fetchMock.mockReset()
    turnstile.render.mockReset().mockReturnValue('widget-1')
    turnstile.reset.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    window.turnstile = turnstile
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    delete window.turnstile
  })

  it.each([
    [
      'a missing field',
      () => Response.json({ error: 'Otasining Ism is required' }, { status: 400 }),
      "Quyidagi maydonlarni to'ldiring: Otasining Ism",
    ],
    [
      'failed verification',
      () => Response.json({ error: 'Human verification failed' }, { status: 403 }),
      "Robot emasligingiz tasdiqlanmadi. Iltimos, qayta urinib ko'ring.",
    ],
    [
      'the rate limit',
      () => Response.json({ error: 'Too many requests. Please try again later.' }, { status: 429 }),
      "Juda ko'p urinish bo'ldi. 10 daqiqadan keyin qayta urinib ko'ring.",
    ],
    ['a network error', () => Promise.reject(new TypeError('Failed to fetch')), 'Tarmoq xatosi yuz berdi'],
  ])('shows an Uzbek error after %s and lets the user resubmit with a fresh token', async (_label, failure, message) => {
    respondToSubmits(failure, () => Response.json({ success: true, successRedirectUrl: null }))
    render(<PublicWebformPage />)
    fireEvent.change(await screen.findByLabelText('Ism'), { target: { value: 'Ali' } })

    await submitForm('turnstile-1')
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(message))
    await waitFor(() => expect(turnstile.reset).toHaveBeenCalledWith('widget-1'))
    expect((screen.getByLabelText('Ism') as HTMLInputElement).value).toBe('Ali')

    await submitForm('turnstile-2')
    expect((await screen.findByRole('status')).textContent).toContain('yuborildi')

    const [first, second] = submitCalls().map(([, init]) => init as RequestInit)
    expect(new Headers(first?.headers).get('x-webform-submit-token')).toBe('token-1')
    expect(new Headers(second?.headers).get('x-webform-submit-token')).toBe('token-2')
    expect(JSON.parse(String(second?.body))).toMatchObject({ name: 'Ali', turnstileToken: 'turnstile-2' })
  })

  it('opens the configured success page after a successful submission', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    respondToSubmits(() => Response.json({ success: true, successRedirectUrl: 'https://shop.example.uz/rahmat' }))
    render(<PublicWebformPage />)

    await submitForm('turnstile-1')

    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://shop.example.uz/rahmat'))
  })

  it('says the form was not found when it is disabled', async () => {
    fetchMock.mockImplementation(async () =>
      Response.json({ error: 'Webform not found or disabled' }, { status: 404 })
    )
    render(<PublicWebformPage />)

    expect((await screen.findByRole('alert')).textContent).toBe("Forma topilmadi yoki o'chirilgan")
  })
})
