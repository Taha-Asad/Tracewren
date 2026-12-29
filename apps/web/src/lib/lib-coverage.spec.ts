import { describe, it, expect, vi, afterEach } from 'vitest';
import { webcrypto } from 'node:crypto';
import { isMfaRequiredResponse } from './auth-login';
import { clearCachedAuthUser, getCachedAuthUser, setCachedAuthUser } from './auth-session-cache';
import { project } from './project';
import { generateTotpSecret } from './totp-secret';
import { verifyTotpClient } from './totp-verify';

describe('Web lib/ complete line coverage', () => {
  const originalWindow = (globalThis as any).window;
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as any).window;
    } else {
      (globalThis as any).window = originalWindow;
    }
    if (originalCrypto) {
      Object.defineProperty(globalThis, 'crypto', originalCrypto);
    }
    vi.restoreAllMocks();
  });

  it('covers auth-login.ts branches', () => {
    expect(isMfaRequiredResponse(null)).toBe(false);
    expect(isMfaRequiredResponse(undefined)).toBe(false);
    expect(isMfaRequiredResponse('str')).toBe(false);
    expect(isMfaRequiredResponse({ success: true, mfaRequired: true })).toBe(false);
    expect(isMfaRequiredResponse({ success: false, mfaRequired: false })).toBe(false);
    expect(isMfaRequiredResponse({ success: false, mfaRequired: true, message: 'Enter code' })).toBe(true);
  });

  it('covers project.ts export', () => {
    expect(project.projectId).toBe('PRO-01');
    expect(typeof project.displayName).toBe('string');
  });

  it('covers totp-secret.ts happy path and missing CSPRNG error', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);

    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    expect(() => generateTotpSecret()).toThrow(
      'A cryptographically secure random number generator is required for TOTP setup.',
    );
  });

  it('covers auth-session-cache.ts SSR, browser storage, malformed JSON, and quota/access errors', () => {
    // SSR (window undefined)
    delete (globalThis as any).window;
    expect(getCachedAuthUser()).toBeNull();
    expect(() => setCachedAuthUser({ id: 'u1', email: 'a@b.com', fullName: 'Alice' })).not.toThrow();
    expect(() => clearCachedAuthUser()).not.toThrow();

    // Browser mock
    const store = new Map<string, string>();
    const localStorage = {
      getItem: vi.fn((k: string) => store.get(k) ?? null),
      setItem: vi.fn((k: string, v: string) => {
        store.set(k, v);
      }),
      removeItem: vi.fn((k: string) => {
        store.delete(k);
      }),
    };
    (globalThis as any).window = { localStorage };

    expect(getCachedAuthUser()).toBeNull();

    setCachedAuthUser({ id: 'u1', email: 'a@b.com', fullName: 'Alice' });
    expect(getCachedAuthUser()).toEqual({ id: 'u1', email: 'a@b.com', fullName: 'Alice' });

    setCachedAuthUser({ id: 'u2', email: 'b@b.com', fullName: null });
    expect(getCachedAuthUser()).toEqual({ id: 'u2', email: 'b@b.com', fullName: null });

    store.set('caulvyn_nav_user', JSON.stringify({ id: 123 }));
    expect(getCachedAuthUser()).toBeNull();

    store.set('caulvyn_nav_user', '{not-valid-json');
    expect(getCachedAuthUser()).toBeNull();

    clearCachedAuthUser();
    expect(store.has('caulvyn_nav_user')).toBe(false);

    // Storage throws
    localStorage.setItem.mockImplementationOnce(() => {
      throw new Error('QuotaExceeded');
    });
    expect(() => setCachedAuthUser({ id: 'u3', email: 'c@b.com', fullName: null })).not.toThrow();

    localStorage.removeItem.mockImplementationOnce(() => {
      throw new Error('SecurityError');
    });
    expect(() => clearCachedAuthUser()).not.toThrow();
  });

  it('covers totp-verify.ts valid, invalid, drift window, and missing subtle crypto branches', async () => {
    expect(await verifyTotpClient('JBSWY3DPEHPK3PXP', '12345')).toBe(false);
    expect(await verifyTotpClient('', '123456')).toBe(false);
    expect(await verifyTotpClient('INVALID0189!', '123456')).toBe(false);

    // Window missing -> false
    delete (globalThis as any).window;
    expect(await verifyTotpClient('JBSWY3DPEHPK3PXP', '123456')).toBe(false);

    // Real WebCrypto subtle with RFC 6238 vector (secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', t=59s -> counter=1 -> 287082)
    (globalThis as any).window = { crypto: webcrypto };
    vi.spyOn(Date, 'now').mockReturnValue(59_000);
    expect(await verifyTotpClient('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082')).toBe(true);
    expect(await verifyTotpClient('gezd gnbv gy3t qojq gezd gnbv gy3t qojq====', '287 082')).toBe(true);
    expect(await verifyTotpClient('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '000000')).toBe(false);
  });
});
