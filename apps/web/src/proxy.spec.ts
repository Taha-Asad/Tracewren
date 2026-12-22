import { describe, it, expect, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy, config } from './proxy';
import { buildContentSecurityPolicy, generateNonce } from './lib/csp';
import nextConfig from '../next.config';

describe('Next.js proxy.ts & .well-known/security.txt rewrite (P0 hardened)', () => {
  const validHexSession = 'a'.repeat(64);
  const originalContact = process.env.SECURITY_CONTACT_EMAIL;

  afterEach(() => {
    process.env.SECURITY_CONTACT_EMAIL = originalContact;
  });

  it('covers proxy.ts public registration bypass, forged cookie rejection, query preservation, /api/github 401, and valid 64-hex passthrough', () => {
    const sources = config.matcher.map((m) => m.source);
    expect(sources).toContain('/workspace/:path*');
    expect(sources).toContain('/api/github/:path*');

    const regReq = new NextRequest('http://localhost:3000/workspace/new');
    expect(proxy(regReq).status).toBe(200);

    const regSubReq = new NextRequest('http://localhost:3000/workspace/new/step2');
    expect(proxy(regSubReq).status).toBe(200);

    const unauthReq = new NextRequest('http://localhost:3000/workspace?view=reports');
    const unauthRes = proxy(unauthReq);
    expect(unauthRes.status).toBe(307);
    expect(unauthRes.headers.get('location')).toBe(
      'http://localhost:3000/auth/login?next=%2Fworkspace%3Fview%3Dreports',
    );

    // Settings hold the keys, so they need a session too
    expect(sources).toContain('/settings/:path*');
    expect(proxy(new NextRequest('http://localhost:3000/settings')).status).toBe(307);

    // Trivially forged non-64-hex cookie must be rejected
    const forgedCookieReq = new NextRequest('http://localhost:3000/onboarding', {
      headers: { cookie: 'caulvyn_session=forged-token' },
    });
    expect(proxy(forgedCookieReq).status).toBe(307);

    // Unauthenticated /api/github/* returns 401 JSON (not 307)
    const apiReq = new NextRequest('http://localhost:3000/api/github/repos');
    expect(proxy(apiReq).status).toBe(401);

    // Valid 64-hex CSPRNG session token passes through
    const authReq = new NextRequest('http://localhost:3000/workspace', {
      headers: { cookie: `caulvyn_session=${validHexSession}` },
    });
    expect(proxy(authReq).status).toBe(200);
  });

  it('serves the one security.txt that the API builds from its own settings (G-17)', async () => {
    const rules = (await nextConfig.rewrites!()) as Array<{ source: string; destination: string }>;
    expect(rules.find((r) => r.source === '/.well-known/security.txt')?.destination).toBe('http://127.0.0.1:3001/.well-known/security.txt');
    process.env.API_URL = 'https://api.example.test/api';
    const configured = (await nextConfig.rewrites!()) as Array<{ source: string; destination: string }>;
    expect(configured.map((r) => r.destination)).toEqual(['https://api.example.test/api/:path*', 'https://api.example.test/.well-known/security.txt']);
    delete process.env.API_URL;
  });

  it('NFR-05: sets the SRS production CSP with a fresh nonce on every page response, and forwards it to rendering', () => {
    const a = proxy(new NextRequest('http://localhost:3000/programs/acme'));
    const b = proxy(new NextRequest('http://localhost:3000/programs/acme'));
    const cspA = a.headers.get('content-security-policy') ?? '';
    const cspB = b.headers.get('content-security-policy') ?? '';
    const nonceA = /'nonce-([^']+)'/.exec(cspA)?.[1];
    const nonceB = /'nonce-([^']+)'/.exec(cspB)?.[1];
    expect(nonceA).toBeTruthy();
    expect(nonceA).not.toBe(nonceB);
    expect(a.headers.get('x-middleware-request-x-nonce')).toBe(nonceA);
    expect(a.headers.get('x-middleware-request-content-security-policy')).toBe(cspA);
    expect(a.headers.get('x-content-type-options')).toBe('nosniff');

    // Authenticated workspace pages get the CSP too.
    const ws = proxy(new NextRequest('http://localhost:3000/workspace', { headers: { cookie: `caulvyn_session=${'b'.repeat(64)}` } }));
    expect(ws.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");

    // API passthrough is not given a page CSP.
    const api = proxy(new NextRequest('http://localhost:3000/api/github/repos', { headers: { cookie: `caulvyn_session=${'b'.repeat(64)}` } }));
    expect(api.headers.get('content-security-policy')).toBeNull();
  });

  it('NFR-05: production policy matches TC-SEC-02 exactly; development adds only dev tooling sources', () => {
    const nonce = 'AAAAAAAAAAAAAAAAAAAAAA==';
    expect(buildContentSecurityPolicy(nonce)).toBe(
      "default-src 'self'; script-src 'self' 'nonce-AAAAAAAAAAAAAAAAAAAAAA==' 'wasm-unsafe-eval' https://challenges.cloudflare.com; " +
        "frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com https://*.r2.cloudflarestorage.com; " +
        "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none';",
    );
    const dev = buildContentSecurityPolicy(nonce, { development: true });
    expect(dev).toContain("'unsafe-eval'");
    expect(dev).toContain('ws:');
    expect(buildContentSecurityPolicy(nonce)).not.toContain("'unsafe-eval'");
    expect(() => buildContentSecurityPolicy("x'; script-src *")).toThrow();
    expect(generateNonce()).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
