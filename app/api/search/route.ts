import { NextResponse } from 'next/server';
import { withAuth } from '@/lib/server/api-handler';
import { logger } from '@/lib/server/logger';
import { buildGlobalSearchOwnerScope, globalSearch } from '@/lib/server/services/search.service';
import { canViewAnalyticsForAuth, hasResourceActionForAuth } from '@/lib/server/permissions';
import type { NavigationItemId } from '@/lib/server/services/search.service';

export const GET = withAuth(async (req, auth) => {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q') || '';
    const parsedLimit = Number.parseInt(searchParams.get('limit') || '10', 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(Math.max(parsedLimit, 1), 50) : 10;

    const [
      canViewContacts,
      canViewDeals,
      canViewTasks,
      canViewLeads,
      canViewInbox,
      canViewSettings,
      canViewAnalytics,
    ] = await Promise.all([
      hasResourceActionForAuth(auth, 'contacts', 'view'),
      hasResourceActionForAuth(auth, 'deals', 'view'),
      hasResourceActionForAuth(auth, 'tasks', 'view'),
      hasResourceActionForAuth(auth, 'leads', 'view'),
      hasResourceActionForAuth(auth, 'inbox', 'view'),
      hasResourceActionForAuth(auth, 'settings', 'view'),
      canViewAnalyticsForAuth(auth),
    ])

    const navigationIds: NavigationItemId[] = ['nav-dashboard']
    if (canViewDeals) navigationIds.push('nav-deals')
    if (canViewContacts) navigationIds.push('nav-contacts')
    if (canViewLeads) navigationIds.push('nav-leads')
    if (canViewInbox) navigationIds.push('nav-inbox')
    if (canViewTasks) navigationIds.push('nav-tasks')
    if (canViewSettings) navigationIds.push('nav-settings')
    if (canViewAnalytics) navigationIds.push('nav-analytics')

    const results = await globalSearch(auth.workspace.id, query, limit, {
      contacts: canViewContacts,
      deals: canViewDeals,
      tasks: canViewTasks,
      leads: canViewLeads,
      navigationIds,
      // `*:view_all` bo'lmagan foydalanuvchilar faqat o'z yozuvlarini topadi
      ownerIds: await buildGlobalSearchOwnerScope(auth),
    });

    return NextResponse.json({ results });
  } catch (error) {
    logger.error({ err: error }, 'Search error');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
});
