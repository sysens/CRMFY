export const SIP_PBX_TYPES = ["asterisk_ari"] as const
export const SIP_TRUNK_COUNTRIES = ["UZ", "TR"] as const

export type SipPbxType = (typeof SIP_PBX_TYPES)[number]
export type SipTrunkCountry = (typeof SIP_TRUNK_COUNTRIES)[number]

export type SipChannelAccountCredentials = {
  pbxType: SipPbxType
  countryCode: SipTrunkCountry
  phoneNumber: string
  ariBaseUrl: string
  ariApplication: string
  endpointTemplate: string
  callerId: string | null
}

export type SipChannelAccountSecrets = {
  ariUsername: string
  ariPassword: string
  webhookSecret: string
}

export type SipOriginateResult =
  | {
      success: true
      accountId: string
      externalCallId: string | null
      provider: "asterisk_ari"
    }
  | {
      success: false
      accountId: string | null
      reason:
        | "sip_account_not_configured"
        | "sip_account_invalid"
        | "phone_not_found"
        | "pbx_request_failed"
        | "pbx_response_invalid"
      detail?: string
    }

export type SipWebhookEventType =
  | "call.inbound"
  | "call.outbound"
  | "call.missed"
  | "call.answered"
  | "call.completed"

export type SipWebhookPayload = {
  accountId: string
  eventId: string
  type: SipWebhookEventType
  externalCallId: string
  phoneNumber: string
  dealId?: string
  conversationId?: string
  durationSeconds?: number
  occurredAt?: string
}
