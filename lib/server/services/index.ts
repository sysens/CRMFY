/**
 * Services Index
 * 
 * Central export point for all business logic services.
 * Each service encapsulates domain-specific operations and
 * follows the Repository pattern for data access.
 */

// Contact Service
export { contactService, ContactService } from "./contact/contact.service"
export type { ContactFilters, ContactCreateInput, ContactListResult } from "./contact/contact.types"

// Deal Service
export { dealService, DealService } from "./deal/deal.service"
export type { DealFilters, DealCreateInput } from "./deal/deal.types"

// Task Service
export { taskService, TaskService } from "./task/task.service"
export type { TaskFilters, TaskCreateInput, TaskUpdateInput } from "./task/task.types"

// Lead Service
export { leadService, LeadService } from "./lead.service"
export type { LeadFilters, LeadCreateInput, LeadUpdateInput } from "./lead.service"

// Analytics Service
export { analyticsService, AnalyticsService } from "./analytics"
export type { AnalyticsResult, SalesVelocityResult, ROIMetrics } from "./analytics"

// Report Service
export { reportService, ReportService } from "./report"
export type { ReportConfig, ReportCreateInput, ReportUpdateInput } from "./report"

// Meta (Instagram/Facebook) Services
export * from "./meta/meta-auth.service"
export * from "./meta/meta-messaging.service"
export * from "./meta/meta-webhook.service"

// Other Services
export * from "./telegram.service"
export * from "./search.service"
export * from "./dashboard"
