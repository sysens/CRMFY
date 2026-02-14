import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/db";
import { getAuth } from "@/lib/server/auth";
import { logger } from "@/lib/server/logger";
import { hasResourceActionForAuth } from "@/lib/server/permissions";

export async function GET(req: NextRequest) {
  try {
    const auth = await getAuth(req);
    if (!auth) {
      return NextResponse.json({ error: "Avtorizatsiya talab qilinadi" }, { status: 401 });
    }
    if (!auth.workspace) {
        return NextResponse.json({ error: "Workspace topilmadi" }, { status: 400 });
      }
      if (!auth.membership) {
        return NextResponse.json({ error: "Forbidden" }, { status: 403 });
      }
      if (!(await hasResourceActionForAuth(auth, "analytics", "view"))) {
        return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 });
      }
      const workspaceId = auth.workspace.id;

    // Calculate activity heatmap based on message timestamps
    // Grouping by day of week and hour of day
    const activities = await Promise.all([
      prisma.message.findMany({
        where: {
          workspaceId,
          createdAt: {
            gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // Last 30 days
          },
        },
        select: {
          createdAt: true,
        },
      }),
      prisma.timelineEvent.findMany({
        where: {
          workspaceId,
          createdAt: {
            gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          },
        },
        select: {
          createdAt: true,
        },
      }),
    ])

    const heatmap: Record<string, number> = {};

    activities.flat().forEach((activity) => {
      const date = new Date(activity.createdAt);
      const jsDay = date.getDay(); // 0=Sunday, 1=Monday, ...
      const day = jsDay === 0 ? 6 : jsDay - 1; // Convert: 0=Monday, 6=Sunday
      const hour = date.getHours(); // 0-23
      const key = `${day}-${hour}`;
      heatmap[key] = (heatmap[key] || 0) + 1;
    });

    // Format for easier frontend consumption
    const formattedData = [];
    for (let day = 0; day < 7; day++) {
      for (let hour = 0; hour < 24; hour++) {
        formattedData.push({
          day,
          hour,
          count: heatmap[`${day}-${hour}`] || 0,
        });
      }
    }

    return NextResponse.json(formattedData);
  } catch (error) {
    logger.error({ err: error }, "Faollik xaritasi xatosi");
    return NextResponse.json({ error: "Server xatosi" }, { status: 500 });
  }
}
