import { formatMoney } from "@/lib/server/automations/templates"

interface TemplateContact {
  name: string | null
  email: string | null
  phone: string | null
}

interface TemplateStage {
  name: string
}

interface TemplateDeal {
  title: string
  valueCents: number | null
  currency: string | null
  status: string
  leadSource: string | null
}

export interface InboxTemplateContext {
  contact?: TemplateContact | null
  deal?: (TemplateDeal & { stage?: TemplateStage | null }) | null
}

/** Natija chat/SMS uchun oddiy matn, shuning uchun qiymatlar HTML-escape qilinmaydi */
export function renderInboxTemplate(body: string, context: InboxTemplateContext): string {
  const replacements: Record<string, string> = {
    "contact.name": context.contact?.name ?? "",
    "contact.email": context.contact?.email ?? "",
    "contact.phone": context.contact?.phone ?? "",
    "deal.title": context.deal?.title ?? "",
    // Matn mijozga boradi: tiyindagi xom son emas, valyutali summa ko'rinadi
    "deal.value": formatMoney(context.deal?.valueCents, context.deal?.currency),
    "deal.valueCents": formatMoney(context.deal?.valueCents, context.deal?.currency),
    "deal.status": context.deal?.status ?? "",
    "deal.leadSource": context.deal?.leadSource ?? "",
    "deal.stage": context.deal?.stage?.name ?? "",
  }

  return body.replace(/{{\s*([a-zA-Z]+\.[a-zA-Z]+)\s*}}/g, (_match, key: string) => replacements[key] ?? "")
}
