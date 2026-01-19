import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/server/api-handler';
import { logger } from '@/lib/server/logger';
import { globalSearch } from '@/lib/server/services/search.service';
import { checkApiRateLimit } from '@/lib/server/rate-limit';

export const GET = withAuth(async (req, auth) => {
  try {
    const rl = await checkApiRateLimit(req, 'search');
    if (!rl.isAllowed) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter) } }
      );
    }

    const { searchParams } = new URL(req.url);
    const query = searchParams.get('q') || '';
    const limit = Math.min(parseInt(searchParams.get('limit') || '10'), 50);

    const results = await globalSearch(auth.workspace.id, query, limit);

    return NextResponse.json({ results });
  } catch (error) {
    logger.error({ err: error }, 'Search error');
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
});
