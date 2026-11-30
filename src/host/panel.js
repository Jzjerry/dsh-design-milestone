import { describeFailure } from '../shared/errors.js';

/** Register on DSH's authenticated, owner-only Connection carrier. */
export function registerPanelRoute({ ctx, service }) {
  const connection = ctx.get('connection');
  const agents = ctx.get('agents');
  if (!connection?.fetch || !agents) return;

  return connection.fetch.register({
    path: '/api/milestone/snapshot',
    methods: ['GET'],
    requestBody: 'buffered',
    async fetch(request) {
      const sessionId = new URL(request.url).searchParams.get('sessionId');
      if (!sessionId) return failure(400, 'INVALID_ARGUMENT', 'sessionId is required');
      const agent = agents.get(sessionId);
      if (!agent) return failure(404, 'SESSION_UNAVAILABLE', 'This Session is no longer active.');
      try {
        return json(await service.panelSnapshot({ agent }));
      } catch (error) {
        const { code } = describeFailure(error);
        if (code === 'NOT_GIT_REPO') return failure(422, code, 'This Session is not in a Git repository.');
        return failure(500, code, 'Milestone could not load this Session’s project.');
      }
    },
  });
}

function failure(status, code, message) {
  return json({ ok: false, error: { code, message } }, status);
}

function json(body, status = 200) {
  return Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
}
