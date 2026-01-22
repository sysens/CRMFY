interface AuditLogInput {
  action: string
  entityType?: string | null
  payload?: Record<string, unknown> | null
  user?: { name: string | null } | null
}

export function formatAuditLog(log: AuditLogInput): string {
  const { action, entityType, payload, user } = log
  const userName = user?.name || "Tizim"

  switch (action) {
    case "CREATE":
      return `${userName} yangi ${entityType} yaratdi.`
    case "UPDATE":
      if (payload?.action === "move_stage") {
        return `${userName} bitim bosqichini o'zgartirdi.`
      }
      return `${userName} ${entityType} ma'lumotlarini yangiladi.`
    case "DELETE":
      return `${userName} ${entityType}ni o'chirib tashladi.`
    case "RESTORE":
      return `${userName} ${entityType}ni qayta tikladi.`
    default:
      return `${userName} ${action} amalini bajardi.`
  }
}

