import { jsPDF } from "jspdf";
import { prisma } from "./db";
import { sendEmail } from "./email";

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

  const pdfOutput = doc.output("arraybuffer");

  const workspaceUsers = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    include: { user: true },
  });

  for (const workspaceUser of workspaceUsers) {
    const user = workspaceUser.user;
    if (user?.email) {
      await sendEmail({
        to: user.email,
        subject: `Weekly Summary for ${workspace.name}`,
        text: `Hello ${user.name},\n\nPlease find attached the weekly summary for ${workspace.name}.`,
      });
    }
  }
}
