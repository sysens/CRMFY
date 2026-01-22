# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Repository Pattern implementation for Contact, Deal, and Task domains.
- Domain-driven folder structure in `lib/server/services/`.
- Redis bridge for Telegram client to improve scalability.
- Modular Meta (Facebook/Instagram) service integration.
- Detailed logging middleware for API response time monitoring.
- Database indexes for optimized query performance on `Task`, `Deal`, and `Lead` models.

### Changed
- Refactored `contact.service.ts`, `deal.service.ts`, and `task.service.ts` into modular services.
- Updated database schema to support better indexing.
- Enforced stricter ESLint rules (`no-explicit-any`).

### Fixed
- Resolved all `any` type usage across the codebase.
- Fixed circular dependency issues in service imports.
- Corrected Pusher event type mismatches.

## [0.1.0] - 2025-01-01

### Added
- Initial release of EduCRM.
- Core CRM features: Contacts, Deals, Tasks, Leads.
- Authentication system.
- Basic API routes and UI components.
