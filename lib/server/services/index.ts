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

// Pipeline Service
export { pipelineService, PipelineService } from "./pipeline"
export type { PipelineFilters, PipelineCreateInput, PipelineUpdateInput, PipelineWithStages } from "./pipeline"

// Stage Service
export { stageService, StageService } from "./stage"
export type { StageFilters, StageCreateInput, StageUpdateInput, StageReorderInput } from "./stage"

// Lead Source Service
export { leadSourceService, LeadSourceService, slugifyLeadSource } from "./lead-source"
export type { LeadSourceFilters, LeadSourceCreateInput, LeadSourceUpdateInput, LeadSourceWithCounts } from "./lead-source"

// Note Service
export { noteService, NoteService } from "./note"
export type { NoteFilters, NoteCreateInput, NoteUpdateInput, NoteWithAuthor } from "./note"

// Internal Message Service
export { internalMessageService, InternalMessageService } from "./internal-message"
export type { InternalMessageFilters, InternalMessageCreateInput, InternalMessageWithAuthor } from "./internal-message"

// Meta (Instagram/Facebook) Services
export * from "./meta/meta-auth.service"
export * from "./meta/meta-messaging.service"
export * from "./meta/meta-webhook.service"

// Other Services
export * from "./telegram.service"
export * from "./search.service"
export * from "./dashboard"
