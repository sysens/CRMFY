import { PrismaClient, Role } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const email = process.env.ADMIN_EMAIL
  const password = process.env.ADMIN_PASSWORD
  const name = process.env.ADMIN_NAME || 'Admin User'

  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set')
  }
  
  const passwordHash = await bcrypt.hash(password, 10)
  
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
        name: 'Main Workspace',
        isPaid: true,
      }
    })
  }
  
  // Ensure membership exists
  await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: user.id,
      }
    },
    update: {
      role: Role.admin,
    },
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: Role.admin,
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
    
    const stages = [
      { name: 'New', color: '#3B82F6', order: 0 },
      { name: 'Contacted', color: '#F59E0B', order: 1 },
      { name: 'Qualified', color: '#8B5CF6', order: 2 },
      { name: 'Proposal', color: '#EC4899', order: 3 },
      { name: 'Won', color: '#10B981', order: 4 },
      { name: 'Lost', color: '#EF4444', order: 5 },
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
