import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { logger } from "@/lib/server/logger";
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions";
import { analyticsApiService } from "@/lib/server/services/analytics";

function createTimeZoneFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    hour12: false,
  })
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
      void formatter;

    const formattedData = await analyticsApiService.getActivityHeatmap({
      workspaceId,
      canViewAllDeals,
      userId: auth.user.id,
      timeZone: requestedTimeZone,
    })

    return NextResponse.json(formattedData);
  } catch (error) {
    logger.error({ err: error }, "Faollik xaritasi xatosi");
    return NextResponse.json({ error: "Server xatosi" }, { status: 500 });
  }
}
