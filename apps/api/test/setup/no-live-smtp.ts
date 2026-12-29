/**
 * Unit-test guard (Taha decision, brain memory #24): the API test process must never
 * open a real SMTP connection or see real mail credentials.
 *
 * 1. Strips every mail credential variable before each test, whatever loaded them
 *    (shell, ConfigModule reading apps/api/.env, another spec).
 * 2. Replaces nodemailer.createTransport with a spy that throws, so a test that forgets
 *    to mock the transport fails loudly instead of logging in to a live server.
 *    Tests that need a transport keep using vi.spyOn(nodemailer, 'createTransport').
 */
import nodemailer from 'nodemailer';
import { beforeEach, vi } from 'vitest';

export const MAIL_ENV_KEYS = [
  'EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_USER', 'EMAIL_PASS', 'EMAIL_SECURE',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE',
  'GMAIL_USER', 'GMAIL_APP_PASSWORD',
] as const;

export const LIVE_SMTP_BLOCKED = 'Live SMTP is blocked in tests: mock nodemailer.createTransport.';

beforeEach(() => {
  for (const key of MAIL_ENV_KEYS) delete process.env[key];
  vi.spyOn(nodemailer, 'createTransport').mockImplementation(() => {
    throw new Error(LIVE_SMTP_BLOCKED);
  });
});
