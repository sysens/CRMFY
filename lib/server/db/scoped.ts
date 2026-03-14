import { prisma } from "./client"

const WORKSPACE_SCOPED_MODELS = [
  "Contact",
  "ContactIdentity",
  "Deal",
  "Task",
  "Note",
  "TimelineEvent",
  "Pipeline",
  "Stage",
  "ChannelAccount",
  "Conversation",
  "Message",
  "WebhookLog",
  "AuditLog",
  "AutomationRule",
  "AutomationAction",
  "Webform",
  "WebformSubmission",
  "LeadSource",
  "CustomFieldDefinition",
  "CustomFieldValue",
  "Lead",
  "Branch",
  "Department",
  "InboxTemplate",
  "Application",
  "University",
  "Faculty",
  "Program",
  "ProgramDegreeOption",
  "ApplicationPayment",
  "VisaApplication",
  "VisaEvent",
  "ApplicationDeadline",
  "WebhookSubscription",
  "ServiceType",
] as const

export type WorkspaceScopedPrisma = ReturnType<typeof getIsolatedPrisma>

interface ScopedOperationContext {
  model: string
  operation: string
  args: unknown
  query: (args: unknown) => Promise<unknown>
}

export function getIsolatedPrisma(workspaceId: string) {
  return prisma.$extends({
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }: ScopedOperationContext) {
          if ((WORKSPACE_SCOPED_MODELS as readonly string[]).includes(model)) {
            const argsAny = args as Record<string, unknown>
            if (["findFirst", "findMany", "count", "aggregate", "groupBy"].includes(operation)) {
              argsAny.where = { ...(argsAny.where as object || {}), workspaceId }
            } else if (
              ["update", "updateMany", "upsert", "delete", "deleteMany"].includes(operation)
            ) {
              argsAny.where = { ...(argsAny.where as object || {}), workspaceId }
            } else if (operation === "create") {
              argsAny.data = { ...(argsAny.data as object || {}), workspaceId }
            } else if (operation === "createMany") {
              const data = argsAny.data
              if (Array.isArray(data)) {
                argsAny.data = data.map(d => ({ ...d, workspaceId }))
              }
            }
          }
          return query(args)
        },
      },
    },
  })
}

export { getIsolatedPrisma as createWorkspacePrisma }
