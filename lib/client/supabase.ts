export type RealtimeEventType = 
  | 'new_message'
  | 'conversation_updated'
  | 'deal_updated'
  | 'contact_updated'
  | 'notification'
  | 'task_reminder'
  | 'ready'

export interface RealtimePayload {
  type: RealtimeEventType
  data?: Record<string, unknown>
  timestamp?: number
}
