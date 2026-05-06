'use client'

import { TiltCard } from '@/components/tilt-card'

interface DashboardSalaryCardProps {
  userDisplayName: string
}

function CrmfyMark() {
  return (
    <svg aria-hidden="true" className="h-6 w-6" fill="none" viewBox="0 0 36 36">
      <path
        d="M18 2.5c1.14 0 2.15.73 2.5 1.82l1.79 5.54a5.5 5.5 0 0 0 3.54 3.54l5.55 1.79a2.64 2.64 0 0 1 0 5.02L25.83 22a5.5 5.5 0 0 0-3.54 3.54l-1.79 5.55a2.64 2.64 0 0 1-5.02 0l-1.79-5.55A5.5 5.5 0 0 0 10.15 22L4.6 20.2a2.64 2.64 0 0 1 0-5.02l5.55-1.79a5.5 5.5 0 0 0 3.54-3.54l1.79-5.54A2.63 2.63 0 0 1 18 2.5Z"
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

export function DashboardSalaryCard({ userDisplayName }: DashboardSalaryCardProps) {
  return (
    <section className="flex h-[260px] w-full flex-col rounded-[28px] border border-border/70 bg-card/70 p-4 shadow-lg backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#171717]/65 xl:w-[420px] xl:shrink-0">
      <p className="mb-3 text-sm font-semibold text-foreground">Oylik maosh</p>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <TiltCard
          className="flex aspect-video w-[320px] max-w-full cursor-pointer flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br from-white/90 via-zinc-100/85 to-zinc-200/80 p-5 text-zinc-950 shadow-[0_16px_42px_rgba(15,23,42,0.16),inset_0_0_0_1px_rgba(15,23,42,0.08)] dark:from-neutral-800 dark:via-neutral-950 dark:to-neutral-900 dark:text-white dark:shadow-[0_16px_42px_rgba(0,0,0,0.35),inset_0_0_0_1px_rgba(255,255,255,0.08)]"
          perspective={1200}
          scale={1.04}
          tiltLimit={10}
        >
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_22%_20%,rgba(255,122,63,0.22),transparent_30%),radial-gradient(circle_at_82%_15%,rgba(43,127,255,0.18),transparent_28%),linear-gradient(135deg,transparent,rgba(255,255,255,0.24))] dark:bg-[radial-gradient(circle_at_22%_20%,rgba(255,122,63,0.18),transparent_30%),radial-gradient(circle_at_82%_15%,rgba(43,127,255,0.14),transparent_28%)]" />
          <div className="relative z-20 flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-[#FF3F3F]">
              <CrmfyMark />
              <span className="text-lg font-black tracking-tight">CrmfyBank.</span>
            </div>
            <VisaLogo />
          </div>

          <div className="relative z-20 flex items-center gap-4">
            <div className="h-10 w-12 rounded-lg border border-amber-900/25 bg-gradient-to-br from-[#F6E6A4] to-[#D7AF48] shadow-inner" />
            <p className="font-mono text-lg font-black tracking-tight text-[#6b4b10] dark:text-[#f3e7b0]">
              5.000.000 so&apos;m
            </p>
          </div>

          <div className="relative z-20 flex items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold uppercase text-muted-foreground">
                {userDisplayName}
              </p>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums tracking-tight">
                0123 4567 8901 2345
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-muted-foreground">Exp.</p>
              <p className="font-mono text-sm font-semibold tabular-nums">01/24</p>
            </div>
          </div>
        </TiltCard>
      </div>
    </section>
  )
}
