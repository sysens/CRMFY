import { NextRequest } from 'next/server';
import { eventEmitter, EVENTS } from '@/lib/server/events';
import { getAuthSession } from '@/lib/server/auth';

interface NotificationData {
  userId?: string;
  [key: string]: unknown;
}

export async function GET(req: NextRequest) {
  const session = await getAuthSession();
  if (!session) {
    return new Response('Unauthorized', { status: 401 });
  }

  const userId = session.id;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    start(controller) {
      const onNotification = (rawData: unknown) => {
        const data = rawData as NotificationData;
        if (!data.userId || data.userId === userId) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        }
      };

      eventEmitter.on(EVENTS.NOTIFICATION, onNotification);

      req.signal.addEventListener('abort', () => {
        eventEmitter.off(EVENTS.NOTIFICATION, onNotification);
        controller.close();
      });
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
}
