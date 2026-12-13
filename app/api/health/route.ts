// Liveness probe for the host (render.yaml healthCheckPath). Open: proxy.ts leaves it outside the
// demo password, and it reveals nothing beyond "the server is up".
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ ok: true });
}
