'use client'

import {
  CreditCard,
  CreditCardBack,
  CreditCardChip,
  CreditCardCvv,
  CreditCardExpiry,
  CreditCardFlipper,
  CreditCardFront,
  CreditCardMagStripe,
  CreditCardName,
  CreditCardNumber,
  CreditCardServiceProvider,
} from '@/components/kibo-ui/credit-card'
import { ScotiabankLogo } from './DashboardCreditCardMarks'
import { DashboardCreditCardPixelBackground } from './DashboardCreditCardPixelBackground'

interface DashboardSalaryCardProps {
  userDisplayName: string
}

export function DashboardSalaryCard({ userDisplayName }: DashboardSalaryCardProps) {
  return (
    <section className="flex h-[260px] w-full flex-col rounded-lg bg-black/90 p-4 xl:w-[420px] xl:shrink-0">
      <p className="mb-3 text-sm font-semibold text-white">Oylik maosh</p>
      <div className="flex min-h-0 flex-1 items-center justify-start">
        <CreditCard className="max-w-[320px]">
          <CreditCardFlipper>
            <CreditCardFront className="bg-[#171717]">
              <DashboardCreditCardPixelBackground className="-inset-5" />
              <ScotiabankLogo className="absolute left-0 top-0 z-10 h-[10%] w-auto" />
              <CreditCardChip className="z-10" />
              <div className="absolute left-[22%] top-1/2 z-10 -translate-y-1/2 font-mono text-lg font-bold tracking-normal text-[#f3e7b0]">
                5.000.000 so&apos;m
              </div>
              <CreditCardServiceProvider className="z-10 fill-white" type="Amex" />
              <CreditCardName className="absolute bottom-0 left-0 z-10">
                {userDisplayName}
              </CreditCardName>
            </CreditCardFront>
            <CreditCardBack className="bg-[#171717]">
              <DashboardCreditCardPixelBackground className="-inset-4" />
              <CreditCardMagStripe className="z-10 bg-white/20" />
              <CreditCardNumber className="absolute bottom-0 left-0 z-10">
                0123 4567 8901 2345
              </CreditCardNumber>
              <div className="absolute top-1/2 z-10 flex -translate-y-1/2 gap-4">
                <CreditCardExpiry>01/24</CreditCardExpiry>
                <CreditCardCvv>123</CreditCardCvv>
              </div>
            </CreditCardBack>
          </CreditCardFlipper>
        </CreditCard>
      </div>
    </section>
  )
}
