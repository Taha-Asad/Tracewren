import * as openpgp from 'openpgp';
import { beforeAll, describe, expect, it } from 'vitest';
import { keyPacketFor } from '../../test/setup/key-packet.js';
import { extractOpenPgpV6KeyFingerprintsFromArmor } from '../crypto/openpgp-envelope.helper.js';
import { assertRecipientsFitArea, isResearcherVisible, sameLimit } from './file-areas.js';

describe('DEC-048 file areas', () => {
  const TEAM = 'ab'.repeat(32);
  let researcher = '', own: string[] = [];
  /** The sealed file name: for the team, for the team and the researcher, and for them without naming the researcher's key. */
  let forTeam = '', forBoth = '', hidden = '';
  beforeAll(async () => {
    const key = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'R' }], config: { v6Keys: true, aeadProtect: true } });
    researcher = key.publicKey;
    const team = await openpgp.generateKey({ type: 'curve25519', userIDs: [{ name: 'T' }], format: 'object', config: { v6Keys: true, aeadProtect: true } });
    const them = await openpgp.readKey({ armoredKey: researcher });
    const seal = async (keys: openpgp.PublicKey[]) =>
      (await openpgp.encrypt({ message: await openpgp.createMessage({ text: 'proof.png' }), encryptionKeys: keys, config: { aeadProtect: true } })) as string;
    [forTeam, forBoth] = [await seal([team.publicKey]), await seal([team.publicKey, them])];
    // Tag 1, version 6, no key identifier: a recipient that names nobody, put in front of an honest message.
    const { data } = await openpgp.unarmor(forTeam);
    const nobody = Buffer.concat([Buffer.from([0xc1, 76, 6, 0, 25]), Buffer.alloc(73, 7)]);
    hidden = `-----BEGIN PGP MESSAGE-----\n\n${Buffer.concat([nobody, Buffer.from(data as Uint8Array)]).toString('base64')}\n-----END PGP MESSAGE-----`;
    own = extractOpenPgpV6KeyFingerprintsFromArmor(researcher).allFingerprints;
  });

  it('shows the researcher only what is named, and older files', () => {
    expect([null, undefined, 'RESEARCHER', 'TEAM_SHARED'].every(isResearcherVisible)).toBe(true);
    expect(['TEAM_ONLY', 'FIX_PROOF', 'ANYTHING_ELSE', ''].some(isResearcherVisible)).toBe(false);
    expect(sameLimit('FIX_PROOF')).toEqual({ area: 'FIX_PROOF' });
  });

  it('wants a shared file and its name sealed to the researcher, and a team file not, by any of their keys', async () => {
    expect(own.length).toBeGreaterThan(1);
    const check = (area: string | null, keyPacket: string, name: string, teamKeys = [TEAM]) => () => assertRecipientsFitArea(area, { keyPacket, name }, researcher, teamKeys);
    for (const fp of own) {
      expect(check('TEAM_SHARED', keyPacketFor(TEAM, fp), forBoth)).not.toThrow();
      for (const area of ['TEAM_ONLY', 'FIX_PROOF']) expect(check(area, keyPacketFor(TEAM, fp), forTeam)).toThrow(/must not be encrypted for the researcher/);
    }
    for (const area of [null, 'RESEARCHER', 'TEAM_SHARED']) expect(check(area, keyPacketFor(TEAM), forBoth)).toThrow(/must also be encrypted/);
    expect(check('FIX_PROOF', keyPacketFor(TEAM), forTeam)).not.toThrow();
    // Audit #184 F3: the name follows the same rule as the file, and cannot hide who it is for.
    for (const area of ['TEAM_ONLY', 'FIX_PROOF']) expect(check(area, keyPacketFor(TEAM), forBoth)).toThrow(/must not be encrypted for the researcher/);
    expect(check('TEAM_SHARED', keyPacketFor(TEAM, own[1]), forTeam)).toThrow(/must also be encrypted/);
    expect(check('FIX_PROOF', keyPacketFor(TEAM), hidden)).toThrow(/must say which keys/);
    expect(check('FIX_PROOF', keyPacketFor(TEAM), 'proof.png')).toThrow();
  });

  it('allows a team file for someone who reports to their own team with the same key', () => {
    expect(() => assertRecipientsFitArea('FIX_PROOF', { keyPacket: keyPacketFor(own[1]), name: forBoth }, researcher, [own[0].toUpperCase()])).not.toThrow();
  });
});
