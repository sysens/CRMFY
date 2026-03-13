export const Role = {
  admin: "admin",
  custom: "custom",
} as const

export type WorkspaceRole = (typeof Role)[keyof typeof Role]

export const ROLE_VALUES = [Role.admin, Role.custom] as const
