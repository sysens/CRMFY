'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'
import { Phone } from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { fetchWithCsrf } from '@/lib/client/fetch-with-csrf'
import { cn } from '@/lib/utils'

type SipCallFailureReason =
  | 'sip_account_not_configured'
  | 'sip_account_invalid'
  | 'phone_not_found'
  | 'pbx_request_failed'
  | 'pbx_response_invalid'

type SipCallResponse =
  | {
      success: true
      accountId: string
      externalCallId: string | null
      provider: 'asterisk_ari' | 'sipuni'
    }
  | {
      success: false
      accountId: string | null
      reason: SipCallFailureReason
      detail?: string
    }

type SipCallButtonProps = {
  contactId?: string
  dealId?: string
  phone?: string | null
  children?: ReactNode
  className?: string
  disabled?: boolean
  variant?: 'default' | 'outline' | 'ghost' | 'secondary' | 'destructive' | 'link'
  size?: 'default' | 'sm' | 'lg' | 'icon'
}

const failureMessages: Record<SipCallFailureReason, string> = {
  sip_account_not_configured: 'SIP telefon ulanmangan. Root admin Sozlamalar > Messengerlar orqali ulashi kerak.',
  sip_account_invalid: 'SIP telefon sozlamalari noto‘g‘ri. Root admin sozlamalarni tekshirishi kerak.',
  phone_not_found: 'Mijoz telefon raqami topilmadi.',
  pbx_request_failed: 'PBX/SIP server qo‘ng‘iroqni boshlay olmadi.',
  pbx_response_invalid: 'PBX/SIP serverdan noto‘g‘ri javob keldi.',
}

export function SipCallButton({
  contactId,
  dealId,
  phone,
  children = 'Qo‘ng‘iroq qilish',
  className,
  disabled,
  variant = 'outline',
  size = 'sm',
}: SipCallButtonProps) {
  const [isCalling, setIsCalling] = useState(false)
  const canCall = Boolean(contactId || dealId || phone)

  const handleCall = async () => {
    if (!canCall || isCalling) return

    setIsCalling(true)
    try {
      const response = await fetchWithCsrf('/api/integrations/sip/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contactId, dealId, phone }),
      })
      const result = (await response.json().catch(() => ({
        success: false,
        accountId: null,
        reason: 'pbx_response_invalid',
      }))) as SipCallResponse

      if (!response.ok || !result.success) {
        const reason = result.success ? 'pbx_response_invalid' : result.reason
        toast.error(failureMessages[reason] ?? 'Qo‘ng‘iroqni boshlashda xatolik yuz berdi.', {
          description: result.success ? undefined : result.detail,
        })
        return
      }

      toast.success('Qo‘ng‘iroq SIP telefon orqali boshlandi.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Qo‘ng‘iroqni boshlashda xatolik yuz berdi.')
    } finally {
      setIsCalling(false)
    }
  }

  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={cn('gap-2', className)}
      disabled={disabled || !canCall || isCalling}
      onClick={handleCall}
    >
      <Phone size={14} />
      {isCalling ? 'Ulanmoqda...' : children}
    </Button>
  )
}
