import { jsPDF } from "jspdf";
import { prisma } from "./db";
import { sendEmail } from "./email";
import { logger } from "./logger";

export interface WeeklySummaryData {
  workspaceId: string
  workspaceName: string
  newDeals: number
  wonDeals: number
  newMessages: number
  startDate: Date
  endDate: Date
}

interface WorkspaceUserEmailRow {
  user: {
    email: string | null
    name: string | null
  } | null
}

interface EmailRecipient {
  email: string
  name: string | null
}

export async function generateWeeklySummary(workspaceId: string) {
  const workspace = await prisma.workspace.findUnique({
    where: { id: workspaceId },
  });

  if (!workspace) return;

  const doc = new jsPDF();
  
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - 7);

  const [newDeals, wonDeals, newMessages] = await Promise.all([
    prisma.deal.count({
      where: {
        workspaceId,
        createdAt: { gte: startDate },
      },
    }),
    prisma.deal.count({
      where: {
        workspaceId,
        status: "won",
      },
    }),
    prisma.message.count({
      where: {
        workspaceId,
        createdAt: { gte: startDate },
      },
    }),
  ]);

  doc.setFontSize(20);
  doc.text(`Weekly Report: ${workspace.name}`, 20, 20);
  
  doc.setFontSize(12);
  doc.text(`Report Period: ${startDate.toLocaleDateString()} - ${new Date().toLocaleDateString()}`, 20, 30);
  
  doc.text(`New Deals: ${newDeals}`, 20, 50);
  doc.text(`Won Deals: ${wonDeals}`, 20, 60);
  doc.text(`Messages Processed: ${newMessages}`, 20, 70);

  const workspaceUsers = (await prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: { select: { email: true, name: true } } },
  })) as WorkspaceUserEmailRow[];

  const emailRecipients = workspaceUsers
    .filter((wu: WorkspaceUserEmailRow) => wu.user?.email)
    .map((wu: WorkspaceUserEmailRow): EmailRecipient => ({
      email: wu.user!.email!,
      name: wu.user!.name,
    }));

  if (emailRecipients.length > 0) {
    await Promise.allSettled(
      emailRecipients.map(recipient =>
        sendEmail({
          to: recipient.email,
          subject: `Weekly Summary for ${workspace.name}`,
          text: `Hello ${recipient.name || 'there'},\n\nPlease find attached the weekly summary for ${workspace.name}.`,
        })
      )
    );
  }

  logger.info({
    type: "business_event",
    event: "weekly_report_generated",
    workspaceId,
    recipientCount: emailRecipients.length,
  });
}

export async function generateBatchWeeklySummaries(workspaceIds: string[]) {
  const BATCH_SIZE = 5;
  
  for (let i = 0; i < workspaceIds.length; i += BATCH_SIZE) {
    const batch = workspaceIds.slice(i, i + BATCH_SIZE);
    await Promise.allSettled(
      batch.map(workspaceId => generateWeeklySummary(workspaceId))
    );
  }
}
