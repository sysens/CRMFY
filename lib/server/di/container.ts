/**
 * Dependency Injection Container
 * 
 * Bu modul barcha service'larni markazlashtirilgan holda boshqaradi.
 * tsyringe kutubxonasi orqali dependency injection pattern amalga oshirilgan.
 * 
 * Foydalanish:
 * ```typescript
 * import { container } from "@/lib/server/di/container"
 * import { ContactService } from "@/lib/server/services"
 * 
 * const contactService = container.resolve(ContactService)
 * ```
 * 
 * Yoki decorator orqali:
 * ```typescript
 * @injectable()
 * class MyService {
 *   constructor(@inject("ContactService") private contactService: ContactService) {}
 * }
 * ```
 */

import "reflect-metadata"
import { container, injectable, inject, singleton } from "tsyringe"

// Re-export tsyringe decorators
export { injectable, inject, singleton }

// Service imports
import { ContactService } from "@/lib/server/services/contact/contact.service"
import { DealService } from "@/lib/server/services/deal/deal.service"
import { TaskService } from "@/lib/server/services/task/task.service"
import { LeadService } from "@/lib/server/services/lead.service"
import { AnalyticsService } from "@/lib/server/services/analytics/analytics.service"
import { ReportService } from "@/lib/server/services/report/report.service"

// Randevu services
import { RandevuService } from "@/lib/services/randevu/randevu.service"
import { SessionService } from "@/lib/services/randevu/session.service"
import { CaptchaService } from "@/lib/services/randevu/captcha.service"
import { RandevuCacheService } from "@/lib/services/randevu/cache.service"
import { PDFParserService } from "@/lib/services/pdf/pdf-parser.service"
import { RandevuRepository } from "@/lib/server/repositories/randevu.repository"

// Service tokens for injection
export const SERVICE_TOKENS = {
  ContactService: "ContactService",
  DealService: "DealService",
  TaskService: "TaskService",
  LeadService: "LeadService",
  AnalyticsService: "AnalyticsService",
  ReportService: "ReportService",
  // Randevu services
  RandevuService: "RandevuService",
  SessionService: "SessionService",
  CaptchaService: "CaptchaService",
  RandevuCacheService: "RandevuCacheService",
  PDFParserService: "PDFParserService",
  RandevuRepository: "RandevuRepository",
} as const

// Register services as singletons
container.registerSingleton(SERVICE_TOKENS.ContactService, ContactService)
container.registerSingleton(SERVICE_TOKENS.DealService, DealService)
container.registerSingleton(SERVICE_TOKENS.TaskService, TaskService)
container.registerSingleton(SERVICE_TOKENS.LeadService, LeadService)
container.registerSingleton(SERVICE_TOKENS.AnalyticsService, AnalyticsService)
container.registerSingleton(SERVICE_TOKENS.ReportService, ReportService)

// Register Randevu services
container.register(RandevuService, { useClass: RandevuService })
container.register(SessionService, { useClass: SessionService })
container.register(CaptchaService, { useClass: CaptchaService })
container.register(RandevuCacheService, { useClass: RandevuCacheService })
container.register(PDFParserService, { useClass: PDFParserService })
container.register(RandevuRepository, { useClass: RandevuRepository })

/**
 * Get a service instance from the container
 * Type-safe helper function for resolving services
 */
export function getService<T>(token: string): T {
  return container.resolve<T>(token)
}

/**
 * Service resolver shortcuts
 * Pre-typed functions for common service resolutions
 */
export const services = {
  contact: () => container.resolve<ContactService>(SERVICE_TOKENS.ContactService),
  deal: () => container.resolve<DealService>(SERVICE_TOKENS.DealService),
  task: () => container.resolve<TaskService>(SERVICE_TOKENS.TaskService),
  lead: () => container.resolve<LeadService>(SERVICE_TOKENS.LeadService),
  analytics: () => container.resolve<AnalyticsService>(SERVICE_TOKENS.AnalyticsService),
  report: () => container.resolve<ReportService>(SERVICE_TOKENS.ReportService),
  // Randevu services
  randevu: () => container.resolve(RandevuService),
  pdfParser: () => container.resolve(PDFParserService),
  randevuRepo: () => container.resolve(RandevuRepository),
}

export { container }
