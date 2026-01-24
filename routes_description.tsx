/**
 * ============================================
 * CRM API ROUTES DOCUMENTATION
 * ============================================
 * 
 * Total: 149 API Routes
 * Generated: 2026-01-18
 * 
 * This file serves as documentation for all API routes.
 * Each route includes its path, methods, and description.
 */

export interface RouteInfo {
  path: string
  methods: string[]
  description: string
  category: string
  auth: "public" | "authenticated" | "cron" | "admin"
  status: "active" | "deprecated" | "unused"
}

export const API_ROUTES: RouteInfo[] = [
  // ============================================
  // 🔐 AUTH ROUTES (8 routes)
  // ============================================
  {
    path: "/api/auth/login",
    methods: ["POST"],
    description: "User login with email/password, returns session cookie",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/logout",
    methods: ["POST"],
    description: "User logout, clears session cookie",
    category: "auth",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/auth/register",
    methods: ["POST"],
    description: "New user registration with workspace creation",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/forgot",
    methods: ["POST"],
    description: "Request password reset email",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/reset",
    methods: ["POST"],
    description: "Reset password with token from email",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/verify-email",
    methods: ["GET", "POST"],
    description: "Email verification with token",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/setup-password",
    methods: ["POST"],
    description: "Set initial password for invited users",
    category: "auth",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/auth/csrf",
    methods: ["GET"],
    description: "Get CSRF token for form submissions",
    category: "auth",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 👤 USER/ME ROUTES (3 routes)
  // ============================================
  {
    path: "/api/me",
    methods: ["GET", "PUT"],
    description: "Get/update current user profile",
    category: "user",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/me/dashboard-config",
    methods: ["GET", "PUT"],
    description: "User dashboard widget configuration",
    category: "user",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/onboarding/workspace",
    methods: ["POST"],
    description: "Create workspace during onboarding",
    category: "user",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📇 CONTACTS ROUTES (10 routes)
  // ============================================
  {
    path: "/api/contacts",
    methods: ["GET", "POST"],
    description: "List contacts with pagination, create new contact",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Get/update/delete single contact",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/[id]/notes",
    methods: ["GET", "POST"],
    description: "Contact notes (CRUD)",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/[id]/timeline",
    methods: ["GET"],
    description: "Contact activity timeline",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/[id]/internal-messages",
    methods: ["GET", "POST"],
    description: "Internal team messages about contact",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/search",
    methods: ["GET"],
    description: "Search contacts by name/email/phone",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/bulk",
    methods: ["POST", "DELETE"],
    description: "Bulk operations on contacts",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/bulk/message",
    methods: ["POST"],
    description: "Send bulk messages to contacts",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/contacts/export",
    methods: ["GET"],
    description: "Export contacts to CSV (streaming)",
    category: "contacts",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 💼 DEALS ROUTES (12 routes)
  // ============================================
  {
    path: "/api/deals",
    methods: ["GET", "POST"],
    description: "List deals with pagination, create new deal",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Get/update/delete single deal",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/[id]/notes",
    methods: ["GET", "POST"],
    description: "Deal notes (CRUD)",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/[id]/timeline",
    methods: ["GET"],
    description: "Deal activity timeline",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/[id]/internal-messages",
    methods: ["GET", "POST"],
    description: "Internal team messages about deal",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/[id]/move-stage",
    methods: ["POST"],
    description: "Move deal to different pipeline stage",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/kanban",
    methods: ["GET"],
    description: "Get deals grouped by stage for kanban view",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/unsorted",
    methods: ["GET"],
    description: "Get deals without assigned stage",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/bulk",
    methods: ["POST", "DELETE"],
    description: "Bulk operations on deals",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/deals/export",
    methods: ["GET"],
    description: "Export deals to CSV - ⚠️ NEEDS PAGINATION FIX",
    category: "deals",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🎯 LEADS ROUTES (6 routes)
  // ============================================
  {
    path: "/api/leads",
    methods: ["GET", "POST"],
    description: "List leads with pagination, create new lead",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/leads/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Get/update/delete single lead",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/leads/[id]/notes",
    methods: ["GET", "POST"],
    description: "Lead notes (CRUD)",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/leads/[id]/convert",
    methods: ["POST"],
    description: "Convert lead to contact/deal",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/leads/kanban",
    methods: ["GET"],
    description: "Get leads grouped by status for kanban view",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/lead-sources",
    methods: ["GET", "POST"],
    description: "Manage lead sources",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/lead-sources/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single lead source CRUD",
    category: "leads",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // ✅ TASKS ROUTES (5 routes)
  // ============================================
  {
    path: "/api/tasks",
    methods: ["GET", "POST"],
    description: "List tasks with filters, create new task",
    category: "tasks",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/tasks/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Get/update/delete single task",
    category: "tasks",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/tasks/[id]/complete",
    methods: ["POST"],
    description: "Mark task as complete",
    category: "tasks",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/tasks/bulk",
    methods: ["POST", "DELETE"],
    description: "Bulk operations on tasks",
    category: "tasks",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📊 PIPELINES & STAGES (6 routes)
  // ============================================
  {
    path: "/api/pipelines",
    methods: ["GET", "POST"],
    description: "List/create sales pipelines",
    category: "pipelines",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/pipelines/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single pipeline CRUD",
    category: "pipelines",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/pipelines/[id]/stages",
    methods: ["GET", "POST"],
    description: "Pipeline stages management",
    category: "pipelines",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/stages/[id]",
    methods: ["PUT", "DELETE"],
    description: "Update/delete single stage",
    category: "pipelines",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📬 INBOX ROUTES (9 routes)
  // ============================================
  {
    path: "/api/inbox/conversations",
    methods: ["GET"],
    description: "List conversations with filters",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox/conversations/[id]",
    methods: ["GET", "PUT"],
    description: "Get/update conversation details",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox/conversations/[id]/messages",
    methods: ["GET", "POST"],
    description: "Get messages, send new message",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox/conversations/[id]/link",
    methods: ["POST"],
    description: "Link conversation to contact/deal",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox/conversations/[id]/create-lead",
    methods: ["POST"],
    description: "Create lead from conversation",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox/unread-count",
    methods: ["GET"],
    description: "Get unread message count",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox-templates",
    methods: ["GET", "POST"],
    description: "Message templates management",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox-templates/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single template CRUD",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/inbox-templates/render",
    methods: ["POST"],
    description: "Render template with variables",
    category: "inbox",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - TELEGRAM (4 routes)
  // ============================================
  {
    path: "/api/integrations/telegram/connect",
    methods: ["POST"],
    description: "Connect Telegram account via MTProto",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/telegram/status",
    methods: ["GET"],
    description: "Get Telegram integration status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/telegram/webhook/[secret]",
    methods: ["POST"],
    description: "Telegram webhook receiver",
    category: "integrations",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - WHATSAPP (8 routes)
  // ============================================
  {
    path: "/api/integrations/whatsapp/connect",
    methods: ["POST"],
    description: "Connect WhatsApp Business API",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp/status",
    methods: ["GET"],
    description: "Get WhatsApp integration status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/whatsapp/webhook",
    methods: ["GET", "POST"],
    description: "WhatsApp webhook receiver",
    category: "integrations",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp-web/connect",
    methods: ["POST"],
    description: "Start WhatsApp Web connection",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp-web/disconnect",
    methods: ["POST"],
    description: "Disconnect WhatsApp Web",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp-web/qr",
    methods: ["GET"],
    description: "Get WhatsApp QR code for pairing",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp-web/pairing-code",
    methods: ["GET"],
    description: "Get WhatsApp pairing code",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/whatsapp-web/status",
    methods: ["GET"],
    description: "Get WhatsApp Web status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - INSTAGRAM (4 routes)
  // ============================================
  {
    path: "/api/integrations/instagram/connect",
    methods: ["GET"],
    description: "Start Instagram OAuth flow",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/instagram/callback",
    methods: ["GET"],
    description: "Instagram OAuth callback",
    category: "integrations",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/integrations/instagram/status",
    methods: ["GET"],
    description: "Get Instagram integration status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/instagram/webhook",
    methods: ["GET", "POST"],
    description: "Instagram webhook receiver",
    category: "integrations",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - FACEBOOK (4 routes)
  // ============================================
  {
    path: "/api/integrations/facebook/connect",
    methods: ["GET"],
    description: "Start Facebook OAuth flow",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/facebook/callback",
    methods: ["GET"],
    description: "Facebook OAuth callback",
    category: "integrations",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/integrations/facebook/status",
    methods: ["GET"],
    description: "Get Facebook integration status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/facebook/webhook",
    methods: ["GET", "POST"],
    description: "Facebook webhook receiver",
    category: "integrations",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - TIKTOK (4 routes)
  // ============================================
  {
    path: "/api/integrations/tiktok/connect",
    methods: ["GET"],
    description: "Start TikTok OAuth flow",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/integrations/tiktok/callback",
    methods: ["GET"],
    description: "TikTok OAuth callback",
    category: "integrations",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/integrations/tiktok/status",
    methods: ["GET"],
    description: "Get TikTok integration status",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/tiktok/webhook",
    methods: ["GET", "POST"],
    description: "TikTok webhook receiver",
    category: "integrations",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 🔗 INTEGRATIONS - SLEEKFLOW (3 routes)
  // ============================================
  {
    path: "/api/integrations/sleekflow/connect",
    methods: ["POST"],
    description: "Connect SleekFlow API",
    category: "integrations",
    auth: "authenticated",
    status: "unused"
  },
  {
    path: "/api/integrations/sleekflow/status",
    methods: ["GET"],
    description: "Get SleekFlow integration status",
    category: "integrations",
    auth: "authenticated",
    status: "unused"
  },
  {
    path: "/api/public/sleekflow/webhook",
    methods: ["POST"],
    description: "SleekFlow webhook receiver",
    category: "integrations",
    auth: "public",
    status: "unused"
  },

  // ============================================
  // 🔗 INTEGRATIONS - OTHER (1 route)
  // ============================================
  {
    path: "/api/integrations/all-status",
    methods: ["GET"],
    description: "Get all integrations status at once",
    category: "integrations",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🎓 UNIVERSITIES & APPLICATIONS (9 routes)
  // ============================================
  {
    path: "/api/universities",
    methods: ["GET", "POST"],
    description: "List/create universities",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/universities/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single university CRUD",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/universities/[id]/programs",
    methods: ["GET", "POST"],
    description: "University programs management",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/applications",
    methods: ["GET", "POST"],
    description: "List/create student applications",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/applications/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single application CRUD",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/applications/[id]/documents",
    methods: ["GET", "POST", "DELETE"],
    description: "Application documents management",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/applications/[id]/deadlines",
    methods: ["GET", "POST"],
    description: "Application deadlines tracking",
    category: "education",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/applications/[id]/visa",
    methods: ["GET", "PUT"],
    description: "Visa tracking for application",
    category: "education",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📊 ANALYTICS & DASHBOARD (6 routes)
  // ============================================
  {
    path: "/api/dashboard/stats",
    methods: ["GET"],
    description: "Dashboard statistics and KPIs",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/analytics",
    methods: ["GET"],
    description: "General analytics data",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/analytics/roi",
    methods: ["GET"],
    description: "ROI analytics by lead source",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/analytics/sales-velocity",
    methods: ["GET"],
    description: "Sales velocity metrics",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/analytics/activity-heatmap",
    methods: ["GET"],
    description: "Activity heatmap data",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/reports",
    methods: ["GET", "POST"],
    description: "Custom reports generation",
    category: "analytics",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // ⚙️ SETTINGS (5 routes)
  // ============================================
  {
    path: "/api/settings/workspace",
    methods: ["GET", "PUT"],
    description: "Workspace settings management",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/settings/workspace/members",
    methods: ["GET", "POST", "DELETE"],
    description: "Workspace members/team management",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/roles",
    methods: ["GET", "POST"],
    description: "Role management",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/branches",
    methods: ["GET", "POST"],
    description: "Branch offices management",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/branches/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single branch CRUD",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/departments",
    methods: ["GET", "POST"],
    description: "Departments management",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/departments/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single department CRUD",
    category: "settings",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🎨 CUSTOM FIELDS (4 routes)
  // ============================================
  {
    path: "/api/custom-fields",
    methods: ["GET"],
    description: "List all custom field values",
    category: "customization",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/custom-fields/definitions",
    methods: ["GET", "POST"],
    description: "Custom field definitions management",
    category: "customization",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/custom-fields/definitions/[id]",
    methods: ["PUT", "DELETE"],
    description: "Single custom field definition CRUD",
    category: "customization",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🤖 AUTOMATIONS (3 routes)
  // ============================================
  {
    path: "/api/automations/rules",
    methods: ["GET", "POST"],
    description: "Automation rules management",
    category: "automations",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/automations/rules/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single automation rule CRUD",
    category: "automations",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📝 WEBFORMS (5 routes)
  // ============================================
  {
    path: "/api/webforms",
    methods: ["GET", "POST"],
    description: "Web forms management",
    category: "webforms",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/webforms/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single web form CRUD",
    category: "webforms",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/webforms/[id]/submissions",
    methods: ["GET"],
    description: "Web form submissions list",
    category: "webforms",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/public/webforms/[id]",
    methods: ["GET"],
    description: "Public web form schema",
    category: "webforms",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/public/webforms/[id]/submit",
    methods: ["POST"],
    description: "Public web form submission",
    category: "webforms",
    auth: "public",
    status: "active"
  },

  // ============================================
  // 🔔 WEBHOOKS & REALTIME (6 routes)
  // ============================================
  {
    path: "/api/webhook-subscriptions",
    methods: ["GET", "POST"],
    description: "Outgoing webhook subscriptions",
    category: "webhooks",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/webhook-subscriptions/[id]",
    methods: ["PUT", "DELETE"],
    description: "Single webhook subscription CRUD",
    category: "webhooks",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/pusher/auth",
    methods: ["POST"],
    description: "Pusher authentication endpoint",
    category: "realtime",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/realtime/stream",
    methods: ["GET"],
    description: "SSE stream for realtime updates",
    category: "realtime",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/realtime/notifications",
    methods: ["GET", "PUT"],
    description: "User notifications",
    category: "realtime",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🔍 SEARCH (2 routes)
  // ============================================
  {
    path: "/api/search",
    methods: ["GET"],
    description: "Global search across entities",
    category: "search",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/search/messages",
    methods: ["GET"],
    description: "Search messages across conversations",
    category: "search",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📁 MEDIA & UPLOAD (4 routes)
  // ============================================
  {
    path: "/api/upload",
    methods: ["POST"],
    description: "File upload to R2 storage",
    category: "media",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/media/proxy",
    methods: ["GET"],
    description: "Proxy external media files",
    category: "media",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/media/telegram",
    methods: ["GET"],
    description: "Proxy Telegram media files",
    category: "media",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 📄 DOCUMENT TEMPLATES (2 routes)
  // ============================================
  {
    path: "/api/document-templates",
    methods: ["GET", "POST"],
    description: "Document templates management",
    category: "documents",
    auth: "authenticated",
    status: "active"
  },
  {
    path: "/api/document-templates/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Single document template CRUD",
    category: "documents",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 💰 COMMISSIONS (1 route)
  // ============================================
  {
    path: "/api/commissions",
    methods: ["GET", "POST"],
    description: "Commission tracking",
    category: "finance",
    auth: "authenticated",
    status: "active"
  },

  // ============================================
  // 🔧 WORKFLOWS (1 route)
  // ============================================
  {
    path: "/api/workflows",
    methods: ["GET", "POST"],
    description: "Workflow management - ⚠️ NOT FULLY IMPLEMENTED",
    category: "workflows",
    auth: "authenticated",
    status: "unused"
  },

  // ============================================
  // 👑 ADMIN ROUTES (9 routes)
  // ============================================
  {
    path: "/api/admin/users",
    methods: ["GET", "POST", "PUT"],
    description: "Admin user management",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/workspaces",
    methods: ["GET"],
    description: "Admin workspace list",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/workspaces/[id]",
    methods: ["GET", "PUT", "DELETE"],
    description: "Admin single workspace management",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/audit",
    methods: ["GET"],
    description: "Audit logs viewer",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/trash",
    methods: ["GET"],
    description: "Soft-deleted items",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/trash/restore",
    methods: ["POST"],
    description: "Restore soft-deleted items",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/trash/purge",
    methods: ["POST"],
    description: "Permanently delete items",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/webhooks",
    methods: ["GET"],
    description: "Admin webhook logs",
    category: "admin",
    auth: "admin",
    status: "active"
  },
  {
    path: "/api/admin/metrics",
    methods: ["GET"],
    description: "System metrics and monitoring",
    category: "admin",
    auth: "admin",
    status: "active"
  },

  // ============================================
  // ⏰ CRON ROUTES (6 routes)
  // ============================================
  {
    path: "/api/cron/cleanup",
    methods: ["GET"],
    description: "Cleanup expired sessions/data",
    category: "cron",
    auth: "cron",
    status: "active"
  },
  {
    path: "/api/cron/check-stale-leads",
    methods: ["GET"],
    description: "Alert on stale leads",
    category: "cron",
    auth: "cron",
    status: "active"
  },
  {
    path: "/api/cron/task-reminders",
    methods: ["GET"],
    description: "Send task reminder notifications",
    category: "cron",
    auth: "cron",
    status: "active"
  },
  {
    path: "/api/cron/process-queues",
    methods: ["GET", "POST"],
    description: "Process background job queues",
    category: "cron",
    auth: "cron",
    status: "active"
  },
  {
    path: "/api/cron/sla-check",
    methods: ["GET"],
    description: "Check and alert SLA breaches",
    category: "cron",
    auth: "cron",
    status: "active"
  },
  {
    path: "/api/cron/weekly-reports",
    methods: ["GET"],
    description: "Generate weekly reports",
    category: "cron",
    auth: "cron",
    status: "active"
  },

  // ============================================
  // 🏥 HEALTH & DEBUG (5 routes)
  // ============================================
  {
    path: "/api/health",
    methods: ["GET"],
    description: "Health check endpoint",
    category: "system",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/inngest",
    methods: ["GET", "POST", "PUT"],
    description: "Inngest background jobs handler",
    category: "system",
    auth: "public",
    status: "active"
  },
  {
    path: "/api/sentry-example-api",
    methods: ["GET"],
    description: "Sentry test endpoint",
    category: "system",
    auth: "public",
    status: "deprecated"
  },
  {
    path: "/api/debug/tg",
    methods: ["GET"],
    description: "Telegram debug endpoint - ⚠️ REMOVE IN PRODUCTION",
    category: "system",
    auth: "authenticated",
    status: "deprecated"
  },
  {
    path: "/api/test-email",
    methods: ["POST"],
    description: "Test email sending - ⚠️ REMOVE IN PRODUCTION",
    category: "system",
    auth: "authenticated",
    status: "deprecated"
  },
  {
    path: "/api/test-gmail",
    methods: ["GET"],
    description: "Test Gmail connection - ⚠️ REMOVE IN PRODUCTION",
    category: "system",
    auth: "authenticated",
    status: "deprecated"
  },

  // ============================================
  // 🚨 DANGEROUS ROUTES (2 routes) - TO BE REMOVED
  // ============================================
  {
    path: "/api/fix-db",
    methods: ["GET"],
    description: "⚠️ CRITICAL: Unauthenticated DB migration - REMOVE IMMEDIATELY",
    category: "dangerous",
    auth: "public",
    status: "deprecated"
  },
  {
    path: "/api/public/fix-db",
    methods: ["GET", "POST"],
    description: "⚠️ CRITICAL: Unauthenticated DB migration - REMOVED (returns 404)",
    category: "dangerous",
    auth: "public",
    status: "deprecated"
  },
]

// ============================================
// ROUTE STATISTICS
// ============================================
export const ROUTE_STATS = {
  total: API_ROUTES.length,
  byCategory: {} as Record<string, number>,
  byAuth: {} as Record<string, number>,
  byStatus: {} as Record<string, number>,
}

API_ROUTES.forEach(route => {
  ROUTE_STATS.byCategory[route.category] = (ROUTE_STATS.byCategory[route.category] || 0) + 1
  ROUTE_STATS.byAuth[route.auth] = (ROUTE_STATS.byAuth[route.auth] || 0) + 1
  ROUTE_STATS.byStatus[route.status] = (ROUTE_STATS.byStatus[route.status] || 0) + 1
})

/**
 * ============================================
 * OPTIMIZATION RECOMMENDATIONS
 * ============================================
 * 
 * ## 1. DUPLICATE ROUTE PATTERNS (High Priority)
 * 
 * The following routes share 90%+ identical CRUD logic:
 * - /api/contacts/[id]
 * - /api/deals/[id]
 * - /api/leads/[id]
 * - /api/tasks/[id]
 * - /api/universities/[id]
 * - /api/applications/[id]
 * - /api/pipelines/[id]
 * - /api/webforms/[id]
 * - /api/document-templates/[id]
 * - /api/lead-sources/[id]
 * - /api/branches/[id]
 * - /api/departments/[id]
 * - /api/automations/rules/[id]
 * - /api/webhook-subscriptions/[id]
 * - /api/inbox-templates/[id]
 * - /api/custom-fields/definitions/[id]
 * 
 * RECOMMENDATION: Create lib/server/crud-handler.ts with:
 * - createCrudHandlers<T>(model, options)
 * - Standard GET, PUT, DELETE handlers
 * - Automatic workspaceId filtering
 * - Consistent error handling
 * 
 * Estimated reduction: ~30 files
 * 
 * 
 * ## 2. ROUTES TO REMOVE (Critical)
 * 
 * - /api/fix-db - SECURITY RISK: Unauthenticated DB access
 * - /api/public/fix-db - Already disabled, delete file
 * - /api/debug/tg - Debug endpoint, remove in production
 * - /api/test-email - Test endpoint, remove in production
 * - /api/test-gmail - Test endpoint, remove in production
 * - /api/sentry-example-api - Example, not needed
 * 
 * 
 * ## 3. UNUSED ROUTES (Medium Priority)
 * 
 * - /api/integrations/sleekflow/* - No active users
 * - /api/workflows - Not fully implemented
 * 
 * RECOMMENDATION: Move to /api/_disabled/ or remove
 * 
 * 
 * ## 4. ROUTE CONSOLIDATION (Medium Priority)
 * 
 * Notes routes can be consolidated:
 * - /api/contacts/[id]/notes
 * - /api/deals/[id]/notes
 * - /api/leads/[id]/notes
 * 
 * → Single /api/notes?entityType=contact&entityId=xxx
 * 
 * Internal messages routes can be consolidated:
 * - /api/contacts/[id]/internal-messages
 * - /api/deals/[id]/internal-messages
 * 
 * → Single /api/internal-messages?entityType=contact&entityId=xxx
 * 
 * 
 * ## 5. PERFORMANCE ISSUES (High Priority)
 * 
 * /api/deals/export - No pagination, can crash server
 * SOLUTION: Use streaming like /api/contacts/export
 * 
 * 
 * ## 6. SUGGESTED NEW STRUCTURE
 * 
 * Current: 149 routes in app/api/
 * After optimization: ~90 routes
 * 
 * Reduction breakdown:
 * - Generic CRUD handler: -30 routes
 * - Remove debug/test: -6 routes
 * - Consolidate notes: -2 routes
 * - Consolidate internal-messages: -1 route
 * - Remove unused: -4 routes
 * - Other consolidations: -16 routes
 * 
 * 
 * ## 7. API VERSIONING (Future)
 * 
 * Consider adding /api/v1/ prefix for:
 * - Breaking change management
 * - Gradual migration support
 * - Client SDK versioning
 * 
 * 
 * ## 8. RATE LIMITING GAPS
 * 
 * Routes without rate limiting:
 * - /api/public/webforms/[id]/submit - DoS risk
 * - /api/contacts/export - Resource intensive
 * - /api/deals/export - Resource intensive
 * 
 * RECOMMENDATION: Add rate limiting to all public and export endpoints
 * 
 */

export default API_ROUTES
