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
  status: string
  leadSource: string | null
}

export interface InboxTemplateContext {
  contact?: TemplateContact | null
  deal?: (TemplateDeal & { stage?: TemplateStage | null }) | null
}

function escapeHtml(input: string): string {
  return input.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[char] ?? char))
}

export function renderInboxTemplate(body: string, context: InboxTemplateContext): string {
  const replacements: Record<string, string> = {
    "contact.name": context.contact?.name ?? "",
    "contact.email": context.contact?.email ?? "",
    "contact.phone": context.contact?.phone ?? "",
    "deal.title": context.deal?.title ?? "",
    "deal.valueCents": context.deal ? String(context.deal.valueCents ?? "") : "",
    "deal.status": context.deal?.status ?? "",
    "deal.leadSource": context.deal?.leadSource ?? "",
    "deal.stage": context.deal?.stage?.name ?? "",
  }

  return body.replace(/{{\s*([a-zA-Z]+\.[a-zA-Z]+)\s*}}/g, (_match, key: string) => {
    const value = replacements[key] ?? ""
    return escapeHtml(value)
  })
}
