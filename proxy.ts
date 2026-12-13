import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';

// Demo access gate. Proofline serves one seller, so there are no accounts: this is a shared demo
// password (HTTP Basic auth) in front of the seller's pages and APIs, not per-user authorization.
// Routes that outsiders call are left open because they carry their own proof:
//   /api/webhooks/paypal  PayPal-signed, verified against PayPal's API
//   /api/cron/*           shared CRON_SECRET bearer token
//   /deliver/*, /api/delivery/*  the buyer's link is a 32-byte capability token (only its hash is stored)
//   /api/paypal/return    PayPal's redirect back after checkout
//   /api/health           the host's liveness probe; says only that the server is up
// In production it fails closed: without DEMO_PASSWORD every gated route answers 503.
// In development with no DEMO_PASSWORD set, the gate is off so local work needs no setup.

const REALM = 'Basic realm="Proofline demo", charset="UTF-8"';

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function credentialsMatch(header: string | null, user: string, password: string): boolean {
  if (!header?.startsWith('Basic ')) return false;
  let decoded: string;
  try {
    decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8');
  } catch {
    return false;
  }
  const colon = decoded.indexOf(':');
  if (colon < 0) return false;
  // Compare both parts even when the first fails, so timing doesn't reveal which one was wrong.
  const userOk = safeEqual(decoded.slice(0, colon), user);
  const passwordOk = safeEqual(decoded.slice(colon + 1), password);
  return userOk && passwordOk;
}

export function proxy(request: NextRequest) {
  const password = process.env.DEMO_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV !== 'production') return NextResponse.next();
    return new NextResponse('Demo access is not configured.', { status: 503 });
  }
  const user = process.env.DEMO_USER || 'demo';
  if (credentialsMatch(request.headers.get('authorization'), user, password)) return NextResponse.next();
  return new NextResponse('Authentication required.', {
    status: 401,
    headers: { 'WWW-Authenticate': REALM },
  });
}

export const config = {
  matcher: [
    // Everything except the self-authenticating routes above and static assets.
    '/((?!api/webhooks/paypal|api/cron/|api/delivery/|deliver/|api/paypal/return|api/health$|_next/static|_next/image|favicon\\.ico).*)',
  ],
};
