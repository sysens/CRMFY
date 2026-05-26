export type UtelSoftphoneStatus =
  | "offline"
  | "connecting"
  | "ready"
  | "calling"
  | "ringing"
  | "in-call"
  | "ended"
  | "failed"

export interface UtelSoftphoneDisabledConfig {
  enabled: false
  reason:
    | "not_operator"
    | "mapping_not_found"
    | "admin_mapping_not_found"
    | "account_not_connected"
    | "sip_credentials_missing"
}

export interface UtelSoftphoneEnabledConfig {
  enabled: true
  wsUri: string
  domain: string
  extension: string
  sipUsername: string
  sipPassword: string
  displayName: string
}

export type UtelSoftphoneConfig = UtelSoftphoneDisabledConfig | UtelSoftphoneEnabledConfig

export interface UtelSoftphoneConfigResponse {
  data?: UtelSoftphoneConfig
  error?: string
}

export interface UtelSoftphoneContextValue {
  status: UtelSoftphoneStatus
  config: UtelSoftphoneConfig | null
  error: string | null
  activeNumber: string | null
  muted: boolean
  start: () => Promise<boolean>
  stop: () => Promise<void>
  call: (phoneNumber: string) => Promise<void>
  sendDtmf: (tone: string) => Promise<void>
  toggleMute: () => void
  answer: () => Promise<void>
  reject: () => Promise<void>
  hangup: () => Promise<void>
  dismiss: () => void
}
