import { describe, expect, it } from 'vitest';
import { isMfaRequiredResponse } from './auth-login';

describe('isMfaRequiredResponse', () => {
  it('recognizes the API MFA challenge body even when returned with HTTP 200', () => {
    expect(
      isMfaRequiredResponse({
        success: false,
        mfaRequired: true,
        message: 'Step-up TOTP MFA required.',
      }),
    ).toBe(true);
  });

  it('does not classify a completed session response as an MFA challenge', () => {
    expect(isMfaRequiredResponse({ success: true, user: { id: 'user-1' } })).toBe(false);
  });
});
