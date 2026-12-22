/** An armored key packet as the browser writes it: one OpenPGP v6 PKESK (X25519) for each recipient fingerprint. */
export function keyPacketFor(...fingerprints: string[]): string {
  const packets = fingerprints.map((fingerprint) => {
    // version 6, length of the key identifier, key version 6, fingerprint, algorithm 25 (X25519), then opaque key material
    const body = Buffer.concat([Buffer.from([6, 33, 6]), Buffer.from(fingerprint, 'hex'), Buffer.from([25]), Buffer.alloc(73, 7)]);
    return Buffer.concat([Buffer.from([0xc1, body.length]), body]);
  });
  return `-----BEGIN PGP MESSAGE-----\n\n${Buffer.concat(packets).toString('base64')}\n-----END PGP MESSAGE-----`;
}
