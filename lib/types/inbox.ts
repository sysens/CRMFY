export interface ConversationChannel {
  id: string;
  name: string;
  provider: 'telegram' | 'instagram' | 'facebook' | 'whatsapp' | 'tiktok' | string;
}

export interface ConversationContact {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  avatarUrl?: string | null;
  photoUrl?: string | null;
  identities?: {
    provider: 'telegram' | 'instagram' | 'facebook' | 'whatsapp' | 'tiktok' | string;
    username: string | null;
    phone: string | null;
    firstName: string | null;
    lastName: string | null;
  }[];
}

export interface ConversationDeal {
  id: string;
  title: string;
}

export interface ConversationLastMessage {
  id: string;
  text: string;
  mediaType?: string | null;
  direction: 'in' | 'out';
  status?: string;
  createdAt: string;
}

/** Aniq vaqtini yashirgan mijoz uchun Telegram faqat taxminiy davrni beradi */
export type LastSeenPeriod = 'recently' | 'week' | 'month' | 'long_ago';

export interface ConversationContactStatus {
  isOnline: boolean;
  /** Onlayn mijozda — holat tugaydigan vaqt */
  lastSeenAt?: string;
  lastSeenPeriod?: LastSeenPeriod;
}

export interface Conversation {
  id: string;
  externalChatId: string;
  unreadCount: number;
  lastMessageAt: string | null;
  archivedAt?: string | null;
  blockedAt?: string | null;
  contact: ConversationContact | null;
  lead?: { id: string; title: string | null } | null;
  deal: ConversationDeal | null;
  channel: ConversationChannel | null;
  lastMessage: ConversationLastMessage | null;
  /** Telegram: kontaktning onlayn / oxirgi ko‘rinishi */
  contactStatus?: ConversationContactStatus;
}

export interface ConversationsResponse {
  conversations: Conversation[];
  nextCursor: string | null;
  availableProviders: string[];
  totalCount: number;
  unreadConversationCount: number;
}

/** Telegram qo'ng'iroq turi */
export type MessageCallType = 'outgoing' | 'incoming' | 'missed' | 'declined' | 'canceled';

export interface Message {
  id: string;
  direction: 'in' | 'out';
  text: string;
  mediaUrl: string | null;
  mediaType: string | null;
  mediaGroupId: string | null;
  status: 'pending' | 'sent' | 'read' | 'failed';
  /** Nega yuborilmagani (faqat `failed` xabarda, sababi ma'lum bo'lsa) */
  failureReason?: string | null;
  createdAt: string;
  externalMessageId: string | null;
  /** Qo'ng'iroq xabari turi (Telegram) */
  callType?: MessageCallType | null;
  /** Qo'ng'iroq davomiyligi (sekund) */
  callDurationSeconds?: number | null;
}

export interface OutboundAttachment {
  url: string;
  mediaType: string;
  fileName?: string | null;
  previewUrl?: string;
}

export interface MessagesResponse {
  messages: Message[];
  nextCursor: string | null;
}

export interface OutgoingAttachmentPayload {
  url: string;
  mediaType: string;
  fileName?: string | null;
}

export interface LinkConversationInput {
  contactId?: string;
  dealId?: string;
}

export interface CreateLeadInput {
  contactName?: string;
  dealTitle: string;
  pipelineId: string;
  stageId: string;
  valueCents?: number;
}

export interface Pipeline {
  id: string;
  name: string;
}

export interface Stage {
  id: string;
  name: string;
  color: string;
  order: number;
}

export interface CustomFieldDefinition {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'boolean' | 'single_select' | 'multi_select' | 'file' | 'phone' | 'email';
  optionsJson?: string[] | null;
  entityType: string;
  required: boolean;
  order?: number;
  serviceType?: {
    id: string;
    key: string;
    name: string;
  };
}

export type CustomFieldValue = string | number | boolean | string[] | { url: string; text?: string } | null;

export interface CustomFieldPayload {
  fieldId: string;
  entityType: string;
  entityId: string;
  valueString?: string;
  valueNumber?: number;
  valueBool?: boolean;
  valueDate?: string;
  valueJson?: string[] | { url: string; text?: string };
}

export interface Template {
  id: string;
  name: string;
  body: string;
  shortcut?: string;
  createdAt?: string;
}

export interface TemplatesResponse {
  templates: Template[];
}
