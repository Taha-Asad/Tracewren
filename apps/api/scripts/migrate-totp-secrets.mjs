import { PrismaClient } from '@prisma/client';
import {
  decryptTotpSecret,
  encryptTotpSecret,
  isTotpSecretEnvelope,
} from '../dist/auth/totp-encryption.js';
import { isValidTotpSecret } from '../dist/auth/totp.util.js';

const apply = process.argv.includes('--apply');
const prisma = new PrismaClient();
let migrated = 0;
let alreadyEncrypted = 0;
let invalid = 0;
let changedConcurrently = 0;

try {
  const users = await prisma.user.findMany({
    where: { mfaEnabled: true, totpSecretCipher: { not: null } },
    select: { id: true, totpSecretCipher: true },
  });

  for (const user of users) {
    const stored = user.totpSecretCipher;
    if (!stored) continue;

    let plaintext;
    if (isTotpSecretEnvelope(stored)) {
      try {
        plaintext = decryptTotpSecret(stored);
      } catch {
        invalid += 1;
        continue;
      }
    } else if (isValidTotpSecret(stored)) {
      plaintext = stored;
    } else {
      invalid += 1;
      continue;
    }

    if (isTotpSecretEnvelope(stored) && !process.env.TOTP_ENCRYPTION_KEY_PREVIOUS) {
      alreadyEncrypted += 1;
      continue;
    }

    if (apply) {
      const result = await prisma.user.updateMany({
        where: { id: user.id, totpSecretCipher: stored },
        data: { totpSecretCipher: encryptTotpSecret(plaintext) },
      });
      if (result.count === 0) {
        changedConcurrently += 1;
        continue;
      }
    }
    migrated += 1;
  }

  console.log(JSON.stringify({ mode: apply ? 'apply' : 'dry-run', migrated, alreadyEncrypted, invalid, changedConcurrently }));
  if (!apply) console.log('No rows changed. Re-run with --apply to encrypt valid legacy seeds.');
} finally {
  await prisma.$disconnect();
}
