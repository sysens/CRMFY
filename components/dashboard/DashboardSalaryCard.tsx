'use client'

import { useCallback, useEffect, useState } from 'react'
import useSWR from 'swr'
import { TiltCard } from '@/components/tilt-card'
import { Button } from '@/components/ui/button'
import { formatUzDate } from '@/lib/shared/uz-date'
import { DashboardSalaryModal, type SalarySnapshot } from './DashboardSalaryModal'

interface DashboardSalaryCardProps {
  userDisplayName: string
}

function CrmfyMark() {
  return (
    <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 262 278">
      <path
        d="M57.6541 65.6418C58.8281 64.8226 60.4465 65.2097 61.2647 66.3823C64.3285 70.7734 68.3982 73.8437 73.2472 75.6378L73.3016 75.6581L92.6744 82.6771C95.575 83.7281 97.8595 86.0054 98.9135 88.896L105.957 108.209L105.978 108.263C107.777 113.094 111.016 117.262 115.261 120.205C119.507 123.148 124.556 124.727 129.729 124.727C134.902 124.727 139.951 123.148 144.197 120.205C148.443 117.262 151.681 113.094 153.48 108.263L153.521 108.155L160.545 88.8977C161.599 86.0081 163.882 83.7316 166.782 82.6805C176.525 79.148 187.434 82.5762 193.381 91.039L223.505 133.91C223.516 133.925 223.524 133.942 223.534 133.957C228.045 140.476 226.441 149.411 219.921 153.96L117.032 225.751C111.613 229.533 110.798 237.692 115.213 243.976C119.63 250.261 127.604 252.292 133.024 248.51L239.241 174.706C245.791 170.156 254.802 171.748 259.381 178.266C263.973 184.801 262.368 193.81 255.801 198.374L149.632 272.144C132.954 283.78 108.421 277.536 94.8322 258.199C93.5324 256.349 92.381 254.445 91.3741 252.506C91.3172 252.396 91.1589 252.398 91.1049 252.509C91.055 252.612 90.9129 252.623 90.8473 252.53L3.77438 128.615C-2.83414 119.21 -0.539816 106.247 8.89813 99.6622L21.4057 90.9343C21.4336 90.9148 21.472 90.9217 21.4914 90.9496C21.513 90.9807 21.5574 90.985 21.5848 90.9588C21.9663 90.5947 22.3802 90.2545 22.8263 89.9432L57.6541 65.6418Z"
        className="fill-current"
      />
      <path
        d="M184.781 55.435C184.793 57.0601 184.298 58.6488 183.363 59.9801C182.428 61.3115 181.1 62.3194 179.564 62.8638L160.243 69.8673C152.51 72.6702 146.42 78.741 143.609 86.4472L136.586 105.703C136.021 107.22 135.004 108.528 133.672 109.451C132.34 110.375 130.756 110.87 129.133 110.87C127.51 110.87 125.926 110.375 124.594 109.451C123.262 108.528 122.245 107.22 121.68 105.703L114.657 86.4455C111.846 78.7374 105.754 72.6654 98.0192 69.8629L78.7019 62.8638C77.1805 62.3009 75.8684 61.2874 74.9418 59.9594C74.0152 58.6314 73.5186 57.0526 73.5186 55.435C73.5186 53.8174 74.0152 52.2386 74.9418 50.9106C75.8684 49.5826 77.1805 48.5691 78.7019 48.0062L98.0192 41.0071C105.754 38.2046 111.846 32.1326 114.657 24.4245L121.68 5.16662C122.245 3.65013 123.262 2.34224 124.594 1.41864C125.926 0.49505 127.51 0 129.133 0C130.756 0 132.34 0.49505 133.672 1.41864C135.004 2.34224 136.021 3.65013 136.586 5.16662L143.613 24.4281C146.424 32.1342 152.515 38.2044 160.248 41.0066L179.564 48.0062C181.1 48.5506 182.428 49.5585 183.363 50.8899C184.298 52.2213 184.793 53.8099 184.781 55.435Z"
        className="fill-current"
      />
    </svg>
  )
}

function VisaLogo() {
  return (
    <svg aria-hidden="true" className="h-4 w-12" fill="none" viewBox="0 0 72 23">
      <path
        d="M35.65.41 30.84 22.66h-5.82L29.84.41h5.81ZM60.13 14.78l3.06-8.36 1.76 8.36h-4.82Zm6.49 7.88H72L67.3.41h-4.97c-1.11 0-2.06.67-2.47 1.63l-8.73 20.62h6.11l1.22-3.33h7.46l.7 3.33ZM51.43 15.4c.03-5.87-8.2-6.2-8.15-8.82.02-.8.79-1.65 2.47-1.86 1.77-.18 3.8.18 5.8 1.02L52.5.99A14.7 14.7 0 0 0 47.07 0c-5.75 0-9.8 3.03-9.84 7.36-.03 3.2 2.89 4.98 5.1 6.05 2.27 1.09 3.03 1.79 3.02 2.76-.02 1.5-1.81 2.15-3.48 2.18-2.18.05-4.22-.47-6.03-1.4l-1.01 4.87A16.3 16.3 0 0 0 41.3 23c6.11 0 10.11-2.99 10.13-7.61v.01ZM27.34.41 17.91 22.66h-6.15L7.12 4.9a3.23 3.23 0 0 0-1.38-1.95A24.31 24.31 0 0 0 0 1.05L.14.41h9.9c1.35 0 2.47.98 2.68 2.27l2.45 12.87L21.23.41h6.11Z"
        className="fill-current"
      />
    </svg>
  )
}

const salaryFetcher = (url: string): Promise<SalarySnapshot> =>
  fetch(url, { credentials: 'include' }).then((res) => {
    if (!res.ok) throw new Error('Failed to load salary')
    return res.json() as Promise<SalarySnapshot>
  })

function formatAmount(cents: number, currency: string): string {
  const value = cents / 100
  if (currency === 'UZS') {
    return `${value.toLocaleString('uz-UZ', { maximumFractionDigits: 0 })} so'm`
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0,
  }).format(value)
}

export function DashboardSalaryCard({ userDisplayName }: DashboardSalaryCardProps) {
  const [open, setOpen] = useState(false)
  const { data, error, isLoading, isValidating, mutate } = useSWR<SalarySnapshot>('/api/salary/me', salaryFetcher, {
    revalidateOnFocus: false,
    refreshInterval: 60_000,
  })

  // Modal ochilganda eng oxirgi ma'lumotni qayta yuklaymiz
  useEffect(() => {
    if (open) void mutate()
  }, [open, mutate])

  const handleOpen = useCallback(() => setOpen(true), [])
  const handleClose = useCallback(() => setOpen(false), [])

  const currency = data?.currency ?? 'UZS'
  const displayAmountCents = data?.netCurrentCents ?? 0

  if (error && !data) {
    return (
      <section
        role="alert"
        className="flex w-full flex-col items-start gap-3 rounded-[28px] border border-border/70 bg-neutral-50/85 p-4 text-sm shadow-sm xl:w-105 xl:shrink-0 dark:bg-neutral-900/65"
      >
        <p className="font-semibold text-neutral-950 dark:text-neutral-50">Oylik maosh</p>
        <p className="text-destructive">Oylik ma&apos;lumotini yuklab bo&apos;lmadi.</p>
        <Button type="button" variant="outline" size="sm" disabled={isValidating} onClick={() => void mutate()}>
          Qayta urinish
        </Button>
      </section>
    )
  }

  // Oylik belgilanmagan xodimga doimiy "0 so'm" ko'rsatilmaydi
  if (!data?.configured) return null

  return (
    <>
      <section className="flex h-65 w-full flex-col rounded-[28px] border border-border/70 xl:w-105 xl:shrink-0 bg-neutral-50/85 dark:bg-neutral-900/65 p-4 shadow-sm">
        <p className="mb-3 text-sm font-semibold text-neutral-950 dark:text-neutral-50">Oylik maosh</p>
        <div className="flex min-h-0 flex-1 items-center justify-start">
          <button
            type="button"
            onClick={handleOpen}
            className="block w-full appearance-none border-0 bg-transparent p-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 rounded-2xl"
            aria-label="Oylik maosh tafsilotlarini ochish"
          >
            <TiltCard
              className="flex aspect-video w-90 max-w-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl bg-linear-to-br from-neutral-100 via-neutral-200 to-neutral-300 p-6 text-neutral-950 shadow-[0px_8px_16px_rgba(0,0,0,0.08),0px_16px_32px_rgba(0,0,0,0.06),0px_24px_48px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.06)] dark:from-neutral-800 dark:via-neutral-950 dark:to-neutral-900 dark:text-white dark:shadow-[0px_8px_16px_rgba(0,0,0,0.3),0px_16px_32px_rgba(0,0,0,0.2),0px_24px_48px_rgba(0,0,0,0.1),inset_0_0_0_1px_rgba(255,255,255,0.06)]"
              perspective={1200}
              scale={1.05}
              tiltLimit={10}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2 text-[#FF3F3F]">
                  <CrmfyMark />
                  <span className="text-lg font-black tracking-tight">CrmfyBank.</span>
                </div>
                <VisaLogo />
              </div>

              <div className="flex items-center gap-4">
                <div className="h-10 w-12 rounded-lg border border-amber-900/25 bg-linear-to-br from-[#F6E6A4] to-[#D7AF48] shadow-inner" />
                <p className="font-mono text-lg font-black tracking-tight text-[#6b4b10] dark:text-neutral-200">
                  {isLoading ? '...' : formatAmount(displayAmountCents, currency)}
                </p>
              </div>

              <div className="flex items-end justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold uppercase text-neutral-500 dark:text-neutral-400">
                    {userDisplayName}
                  </p>
                  <p className="mt-1 font-mono text-sm font-semibold tabular-nums tracking-tight">
                    {formatUzDate(new Date(), { year: true })}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">Asosiy</p>
                  <p className="font-mono text-sm font-semibold tabular-nums">
                    {data ? formatAmount(data.baseMonthlyCents, currency) : '—'}
                  </p>
                </div>
              </div>
            </TiltCard>
          </button>
        </div>
      </section>

      <DashboardSalaryModal
        open={open}
        onClose={handleClose}
        snapshot={data ?? null}
        loading={isLoading}
        currency={currency}
      />
    </>
  )
}
