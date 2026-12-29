import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/server/auth";
import { logger } from "@/lib/server/logger";
import { canViewAnalyticsForAuth, hasPermissionForAuth } from "@/lib/server/permissions";
import { analyticsApiService } from "@/lib/server/services/analytics";
import { getWorkspaceTimeZone } from "@/lib/server/services/analytics/workspace-time-zone";
import { isValidTimeZone } from "@/lib/shared/workspace-modules";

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
      return NextResponse.json({ error: "Ruxsat berilmagan" }, { status: 403 });
    }
    if (!(await canViewAnalyticsForAuth(auth))) {
      return NextResponse.json({ error: "Sizda analitikani ko'rish huquqi yo'q" }, { status: 403 });
    }

    const workspaceId = auth.workspace.id;
    // Standart: workspace timezone'i. `timeZone` parametri faqat aniq override
    // sifatida qabul qilinadi va IANA nomi sifatida tekshiriladi.
    const requestedTimeZone = new URL(req.url).searchParams.get("timeZone")?.trim();
    if (requestedTimeZone && !isValidTimeZone(requestedTimeZone)) {
      return NextResponse.json({ error: "Vaqt mintaqasi noto'g'ri" }, { status: 400 });
    }

    const [canViewAllDeals, timeZone] = await Promise.all([
      hasPermissionForAuth(auth, "deals:view_all"),
      requestedTimeZone ? Promise.resolve(requestedTimeZone) : getWorkspaceTimeZone(workspaceId),
    ]);

    const formattedData = await analyticsApiService.getActivityHeatmap({
      workspaceId,
      canViewAllDeals,
      userId: auth.user.id,
      timeZone,
    });

    return NextResponse.json(formattedData);
  } catch (error) {
    logger.error({ err: error }, "Faollik xaritasi xatosi");
    return NextResponse.json({ error: "Server xatosi" }, { status: 500 });
  }
}
