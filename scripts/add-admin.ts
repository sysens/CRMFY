import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  const name = process.env.ADMIN_NAME || 'Administrator';

  if (!email || !password) {
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD must be set')
  }

  console.log('Creating admin user...');

  // 1. Ensure Workspace exists
  let workspace = await prisma.workspace.findFirst();
  if (!workspace) {
    console.log('No workspace found, creating one...');
    workspace = await prisma.workspace.create({
      data: {
        name: 'My Workspace',
      },
    });
  }

  // 2. Hash password
  const passwordHash = await bcrypt.hash(password, 10);

  // 3. Create User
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
    },
  });

  // 4. Ensure Workspace Membership
  const adminRole = await prisma.customRole.upsert({
    where: { workspaceId_name: { workspaceId: workspace.id, name: 'admin' } },
    update: { isDefault: true },
    create: {
      workspaceId: workspace.id,
      name: 'admin',
      isDefault: true,
      description: 'System admin role',
    }
  })

  await prisma.workspaceMember.upsert({
    where: {
      workspaceId_userId: {
        workspaceId: workspace.id,
        userId: user.id,
      },
    },
    update: {
      role: 'admin',
      customRoleId: adminRole.id,
    },
    create: {
      workspaceId: workspace.id,
      userId: user.id,
      role: 'admin',
      customRoleId: adminRole.id,
    },
  });

  console.log('Admin user created/updated successfully!');
  console.log('Email:', email);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
