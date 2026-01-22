export { contactService, ContactService } from "./contact/contact.service"
export type { ContactFilters, ContactCreateInput, ContactListResult } from "./contact/contact.types"

export { dealService, DealService } from "./deal/deal.service"
export type { DealFilters, DealCreateInput } from "./deal/deal.types"

export { taskService, TaskService } from "./task/task.service"
export type { TaskFilters, TaskCreateInput, TaskUpdateInput } from "./task/task.types"

export { leadService, LeadService } from "./lead.service"
export type { LeadFilters, LeadCreateInput, LeadUpdateInput } from "./lead.service"

export * from "./telegram.service"
export * from "./search.service"
export * from "./dashboard"
