export const SIP_PBX_TYPES = ["asterisk_ari", "sipuni"] as const
export const SIP_TRUNK_COUNTRIES = ["UZ", "TR"] as const

export type SipPbxType = (typeof SIP_PBX_TYPES)[number]
export type SipTrunkCountry = (typeof SIP_TRUNK_COUNTRIES)[number]

export type AsteriskAriCredentials = {
  pbxType: "asterisk_ari"
  countryCode: SipTrunkCountry
  phoneNumber: string
  ariBaseUrl: string
  ariApplication: string
  endpointTemplate: string
  callerId: string | null
}

export type AsteriskAriSecrets = {
  ariUsername: string
  ariPassword: string
  webhookSecret: string
}

export type SipuniCredentials = {
  pbxType: "sipuni"
  countryCode: SipTrunkCountry
  phoneNumber: string
  sipuniUser: string
  sipnumber: string
  sipnumber2: string | null
  callerId: string | null
}

export type SipuniSecrets = {
  sipuniSecret: string
  webhookSecret: string
}

export type SipChannelAccountCredentials = AsteriskAriCredentials | SipuniCredentials
export type SipChannelAccountSecrets = AsteriskAriSecrets | SipuniSecrets

export type SipOriginateResult =
  | {
      success: true
      accountId: string
      externalCallId: string | null
      provider: SipPbxType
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
  /** "answered"/"completed" yo'nalishni bildirmaydi; berilmasa type'dan olinadi */
  direction?: "in" | "out"
  externalCallId: string
  phoneNumber: string
  dealId?: string
  conversationId?: string
  durationSeconds?: number
  occurredAt?: string
  recordingUrl?: string
}
