import * as openpgp from 'openpgp';
import { beforeAll, describe, expect, it } from 'vitest';
import { keyPacketFor } from '../../test/setup/key-packet.js';
import { extractOpenPgpV6KeyFingerprintsFromArmor } from '../crypto/openpgp-envelope.helper.js';
import { assertRecipientsFitArea, isResearcherVisible, sameLimit } from './file-areas.js';

describe('DEC-048 file areas', () => {
  const TEAM = 'ab'.repeat(32);
  let researcher = '', own: string[] = [];
  beforeAll(async () => {
    const key = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'R' }], config: { v6Keys: true } });
    researcher = key.publicKey;
    own = extractOpenPgpV6KeyFingerprintsFromArmor(researcher).allFingerprints;
  });

  it('shows the researcher only what is named, and older files', () => {
    expect([null, undefined, 'RESEARCHER', 'TEAM_SHARED'].every(isResearcherVisible)).toBe(true);
    expect(['TEAM_ONLY', 'FIX_PROOF', 'ANYTHING_ELSE', ''].some(isResearcherVisible)).toBe(false);
    expect(sameLimit('FIX_PROOF')).toEqual({ area: 'FIX_PROOF' });
  });

  it('wants a shared file sealed to the researcher, and a team file not, by any of their keys', () => {
    expect(own.length).toBeGreaterThan(1);
    for (const fp of own) {
      expect(() => assertRecipientsFitArea('TEAM_SHARED', keyPacketFor(TEAM, fp), researcher, [TEAM])).not.toThrow();
      for (const area of ['TEAM_ONLY', 'FIX_PROOF']) expect(() => assertRecipientsFitArea(area, keyPacketFor(TEAM, fp), researcher, [TEAM])).toThrow(/must not be encrypted for the researcher/);
    }
    for (const area of [null, 'RESEARCHER', 'TEAM_SHARED']) expect(() => assertRecipientsFitArea(area, keyPacketFor(TEAM), researcher, [TEAM])).toThrow(/must also be encrypted/);
    expect(() => assertRecipientsFitArea('FIX_PROOF', keyPacketFor(TEAM), researcher, [TEAM])).not.toThrow();
  });

  it('allows a team file for someone who reports to their own team with the same key', () => {
    expect(() => assertRecipientsFitArea('FIX_PROOF', keyPacketFor(own[1]), researcher, [own[0].toUpperCase()])).not.toThrow();
  });
});
