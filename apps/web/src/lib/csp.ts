/**
 * NFR-05 production Content Security Policy (SRS TC-SEC-02), with a fresh nonce per request.
 * Supports Next.js nonced scripts, OpenPGP.js WebAssembly ('wasm-unsafe-eval'), Cloudflare Turnstile
 * and presigned R2 uploads. Development adds only what Next.js dev tooling needs ('unsafe-eval' for
 * React's error overlay and ws: for hot reload); production uses the SRS policy verbatim.
 */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function buildContentSecurityPolicy(nonce: string, options: { development?: boolean } = {}): string {
  if (!/^[A-Za-z0-9+/]{16,}={0,2}$/.test(nonce)) {
    throw new Error('CSP nonce must be base64.');
  }
  const dev = options.development === true;
  const directives: Array<[string, string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", `'nonce-${nonce}'`, "'wasm-unsafe-eval'", 'https://challenges.cloudflare.com', ...(dev ? ["'unsafe-eval'"] : [])]],
    ['frame-src', ['https://challenges.cloudflare.com']],
    ['connect-src', ["'self'", 'https://challenges.cloudflare.com', 'https://*.r2.cloudflarestorage.com', ...(dev ? ['ws:'] : [])]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', ["'self'", 'data:', 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(' ')};`).join(' ');
}
