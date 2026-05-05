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

interface DashboardSalaryCardProps {
  userDisplayName: string
}

export function DashboardSalaryCard({ userDisplayName }: DashboardSalaryCardProps) {
  return (
    <section className="flex h-[260px] w-full items-center justify-center xl:w-[420px] xl:shrink-0">
      <CreditCard className="max-w-[384px]">
        <CreditCardFlipper>
          <CreditCardFront className="bg-[#171717]">
            <ScotiabankLogo className="absolute left-0 top-0 h-[10%] w-auto" />
            <CreditCardChip />
            <div className="absolute left-[22%] top-1/2 -translate-y-1/2 font-mono text-lg font-bold tracking-normal text-[#f3e7b0]">
              5.000.000 so&apos;m
            </div>
            <CreditCardServiceProvider className="fill-white" type="Amex" />
            <CreditCardName className="absolute bottom-0 left-0">
              {userDisplayName}
            </CreditCardName>
          </CreditCardFront>
          <CreditCardBack className="bg-[#171717]">
            <CreditCardMagStripe className="bg-white/20" />
            <CreditCardNumber className="absolute bottom-0 left-0">
              0123 4567 8901 2345
            </CreditCardNumber>
            <div className="absolute top-1/2 flex -translate-y-1/2 gap-4">
              <CreditCardExpiry>01/24</CreditCardExpiry>
              <CreditCardCvv>123</CreditCardCvv>
            </div>
          </CreditCardBack>
        </CreditCardFlipper>
      </CreditCard>
    </section>
  )
}
