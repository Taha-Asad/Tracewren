import { createHash, randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';

export const RECOVERY_CODE_COUNT = 10;
// 30 symbols without 0/O, 1/I/L and U. Sixteen of them carry 78 bits, so a plain SHA-256 cannot be guessed back.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

export function generateRecoveryCode(): string {
  const chars = Array.from({ length: 16 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return chars.match(/.{4}/g)!.join('-');
}

export function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(`bbt-recovery:${code.toUpperCase().replace(/[^A-Z0-9]/g, '')}`).digest('hex');
}

type CodesTx = Pick<Prisma.TransactionClient, 'userRecoveryCode'>;

/** Replaces every earlier code. The returned codes are shown once and never stored in readable form. */
export async function issueRecoveryCodes(tx: CodesTx, userId: string): Promise<string[]> {
  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, generateRecoveryCode);
  await tx.userRecoveryCode.deleteMany({ where: { userId } });
  await tx.userRecoveryCode.createMany({ data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(code) })) });
  return codes;
}

/** Uses a code up. The conditional update makes it single-use even when two requests race. */
export async function consumeRecoveryCode(tx: CodesTx, userId: string, code: string): Promise<boolean> {
  const used = await tx.userRecoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(code), usedAt: null },
    data: { usedAt: new Date() },
  });
  return used.count === 1;
}
