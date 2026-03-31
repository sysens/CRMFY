import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/server/db";
import { getAuth } from "@/lib/server/auth";
import { logger } from "@/lib/server/logger";
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions";

const WEEKDAY_INDEX_BY_NAME: Record<string, number> = {
  Mon: 0,
  Tue: 1,
  Wed: 2,
  Thu: 3,
  Fri: 4,
  Sat: 5,
  Sun: 6,
}

function createTimeZoneFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  })
}

function extractHeatmapBucket(createdAt: Date, formatter: Intl.DateTimeFormat): { day: number; hour: number } {
  const parts = formatter.formatToParts(createdAt)
  const weekdayPart = parts.find((part) => part.type === "weekday")?.value ?? "Mon"
  const hourPart = parts.find((part) => part.type === "hour")?.value ?? "00"
  return {
    day: WEEKDAY_INDEX_BY_NAME[weekdayPart] ?? 0,
    hour: Number.parseInt(hourPart, 10) || 0,
  }
}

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
      if (!(await canViewAnalyticsForAuth(auth))) {
        return NextResponse.json({ error: "Missing permission: analytics:view" }, { status: 403 });
      }
      const workspaceId = auth.workspace.id;
      const canViewAllDeals = await hasPermissionForAuth(auth, "deals:view_all");
      const requestedTimeZone = new URL(req.url).searchParams.get("timeZone")?.trim() || "UTC";
      let formatter: Intl.DateTimeFormat;
      try {
        formatter = createTimeZoneFormatter(requestedTimeZone);
      } catch {
        return NextResponse.json({ error: "Invalid time zone" }, { status: 400 });
      }
      const rangeStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    // Calculate activity heatmap based on message timestamps
    // Grouping by day of week and hour of day
    const messages = await prisma.message.findMany({
      where: {
        workspaceId,
        createdAt: {
          gte: rangeStart,
        },
        ...(canViewAllDeals
          ? {}
          : {
              conversation: {
                OR: [
                  { assignedUserId: auth.user.id },
                  {
                    AND: [
                      { assignedUserId: null },
                      {
                        channelAccount: {
                          OR: [
                            { userId: auth.user.id },
                            {
                              members: {
                                some: {
                                  workspaceId,
                                  userId: auth.user.id,
                                },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                ],
              },
            }),
      },
      select: {
        createdAt: true,
      },
    });

    const timelineEvents = canViewAllDeals
      ? await prisma.timelineEvent.findMany({
          where: {
            workspaceId,
            createdAt: {
              gte: rangeStart,
            },
          },
          select: {
            createdAt: true,
          },
        })
      : [];

    const activities = [...messages, ...timelineEvents];

    const heatmap: Record<string, number> = {};

    activities.forEach((activity) => {
      const { day, hour } = extractHeatmapBucket(new Date(activity.createdAt), formatter);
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
