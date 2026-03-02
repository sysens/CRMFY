import { PrismaClient, Role, StageType } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const email = 'anonymed@duck.com'
  const password = 'anonymed'
  const name = process.env.ADMIN_NAME || 'Admin User'

  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set')
  }
  
  const passwordHash = await bcrypt.hash(password, 10)
  
  // Bazada User jadvalida yetishmayotgan ustunlarni qo‘shish (migration/drift holatida)
  const userColumns = [
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "isAdmin" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pendingEmail" TEXT`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "dashboardConfig" JSONB`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "kanbanSettings" JSONB`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationToken" TEXT`,
    `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "emailVerificationExpires" TIMESTAMP(3)`,
  ]
  for (const sql of userColumns) {
    try {
      await prisma.$executeRawUnsafe(sql)
    } catch {
      // Ustun mavjud yoki boshqa sabab — davom etamiz
    }
  }
  
  // Workspace jadvalida yetishmayotgan ustunlar (drift)
  const workspaceColumns = [
    `ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP(3)`,
    `ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "isPaid" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "hasBranches" BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "trialEndsAt" TIMESTAMP(3)`,
    `ALTER TABLE "Workspace" ADD COLUMN IF NOT EXISTS "autoAssignLeads" BOOLEAN NOT NULL DEFAULT false`,
  ]
  for (const sql of workspaceColumns) {
    try {
      await prisma.$executeRawUnsafe(sql)
    } catch {
      // Ustun mavjud yoki boshqa sabab — davom etamiz
    }
  }

  // WorkspaceMember jadvalida yetishmayotgan ustunlar (drift)
  const workspaceMemberColumns = [
    `ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "branchId" TEXT`,
    `ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "departmentId" TEXT`,
    `ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "customRoleId" TEXT`,
    `ALTER TABLE "WorkspaceMember" ADD COLUMN IF NOT EXISTS "lastAssignedAt" TIMESTAMP(3)`,
  ]
  for (const sql of workspaceMemberColumns) {
    try {
      await prisma.$executeRawUnsafe(sql)
    } catch {
      // Ustun mavjud yoki boshqa sabab — davom etamiz
    }
  }

  // Pipeline jadvalida yetishmayotgan ustunlar (drift)
  try {
    await prisma.$executeRawUnsafe(
      `ALTER TABLE "Pipeline" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3)`
    )
  } catch {
    // Ustun mavjud yoki boshqa sabab — davom etamiz
  }

  // StageType enum bo‘lmasa yaratish (Stage jadvali uchun)
  try {
    await prisma.$executeRawUnsafe(
      `DO $$ BEGIN CREATE TYPE "StageType" AS ENUM ('normal', 'won', 'lost'); EXCEPTION WHEN duplicate_object THEN null; END $$`
    )
  } catch {
    // Enum mavjud — davom etamiz
  }
  // Stage jadvalida yetishmayotgan ustunlar (drift)
  const stageColumns = [
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "creatorId" TEXT`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "workspaceName" TEXT`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "pipelineName" TEXT`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "creatorName" TEXT`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "stageType" "StageType" DEFAULT 'normal'::"StageType"`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "maxInactiveDays" INTEGER NOT NULL DEFAULT 3`,
    `ALTER TABLE "Stage" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3)`,
  ]
  for (const sql of stageColumns) {
    try {
      await prisma.$executeRawUnsafe(sql)
    } catch {
      // Ustun mavjud yoki boshqa sabab — davom etamiz
    }
  }
  
  console.log('Creating/Updating admin user...')
  
  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      isAdmin: true,
    },
    create: {
      email,
      passwordHash,
      name,
      isAdmin: true,
    }
  })
  
  // Ensure workspace exists
  let workspace = await prisma.workspace.findFirst({
    where: { members: { some: { userId: user.id } } }
  })
  
  if (!workspace) {
    workspace = await prisma.workspace.create({
      data: {
        name: 'Asosiy Workspace',
        isPaid: true,
      }
    })
  }
  
  // Ensure membership exists
  const adminRole = await prisma.customRole.upsert({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'admin' } },
    update: { isDefault: true },
    create: {
      workspaceId: workspace.id,
      name: 'admin',
      isDefault: true,
      description: 'System admin role',
    },
  })

  await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: user.id,
      }
    },
    update: {
      role: Role.admin,
      customRoleId: adminRole.id,
    },
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: Role.admin,
      customRoleId: adminRole.id,
    }
  })
  
  // Ensure pipeline and stages exist for the workspace
  let pipeline = await prisma.pipeline.findFirst({
    where: { workspaceId: workspace.id }
  })
  
  if (!pipeline) {
    pipeline = await prisma.pipeline.create({
      data: {
        workspaceId: workspace.id,
        name: 'Sotuv varonkasi',
      }
    })
    
    const stages: Array<{ name: string; color: string; order: number; stageType: StageType }> = [
      { name: 'Yangi', color: '#3B82F6', order: 0, stageType: StageType.normal },
      { name: 'Aloqa qilindi', color: '#F59E0B', order: 1, stageType: StageType.normal },
      { name: 'Muzokara jarayonida', color: '#8B5CF6', order: 3, stageType: StageType.normal },
      { name: 'Yopildi (Muvaffaqiyatli)', color: '#10B981', order: 4, stageType: StageType.won },
      { name: 'Yopildi (Rad etildi)', color: '#EF4444', order: 5, stageType: StageType.lost },
    ]
    
    for (const stage of stages) {
      await prisma.stage.create({
        data: {
          workspaceId: workspace.id,
          pipelineId: pipeline.id,
          creatorId: user.id,
          ...stage,
        }
      })
    }
  }
  
  console.log('Admin user created/updated successfully!')
  console.log('================================')
  console.log('Email:', email)
  console.log('Workspace:', workspace.name)
  console.log('================================')
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
