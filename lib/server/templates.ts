import type { Contact, Deal, Stage } from "@prisma/client"

export interface InboxTemplateContext {
  contact?: Pick<Contact, "name" | "email" | "phone"> | null
  deal?: (Pick<Deal, "title" | "valueCents" | "status" | "leadSource"> & { stage?: Pick<Stage, "name"> | null }) | null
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
