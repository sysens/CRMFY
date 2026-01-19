
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const stages = await prisma.stage.findMany({
    include: {
      workspace: true,
      pipeline: true,
    },
  });

  console.log(`Updating ${stages.length} stages...`);

  for (const stage of stages) {
    // Try to find an admin user for this workspace to set as creator for existing stages
    const adminMember = await prisma.workspaceMember.findFirst({
      where: { workspaceId: stage.workspaceId, role: 'admin' },
      include: { user: true }
    });

    await prisma.stage.update({
      where: { id: stage.id },
      data: {
        workspaceName: stage.workspace.name,
        pipelineName: stage.pipeline.name,
        creatorId: adminMember?.userId || null,
        creatorName: adminMember?.user.name || 'System',
      },
    });
  }

  console.log("Done!");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
