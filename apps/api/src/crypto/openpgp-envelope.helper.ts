import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import * as openpgp from 'openpgp';

interface ParsedPacket {
  tag: number;
  body: Buffer;
}

function decodeRadix64Armor(armor: string, expectedLabel: 'PGP PUBLIC KEY BLOCK' | 'PGP MESSAGE'): Buffer {
  const escaped = expectedLabel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`-----BEGIN ${escaped}-----\\r?\\n([\\s\\S]+?)\\r?\\n-----END ${escaped}-----`);
  const match = armor.match(regex);
  if (!match) {
    throw new BadRequestException(`Invalid ASCII-armored ${expectedLabel}.`);
  }
  const rawLines = match[1].split(/\r?\n/);
  const blankIdx = rawLines.findIndex((line) => line.trim() === '');
  const bodyLines = (blankIdx >= 0 ? rawLines.slice(blankIdx + 1) : rawLines)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('='));
  const base64Str = bodyLines.join('');
  if (!base64Str || !/^[A-Za-z0-9+/]+=*$/.test(base64Str)) {
    throw new BadRequestException(`Armored ${expectedLabel} contains invalid Radix-64 data.`);
  }
  return Buffer.from(base64Str, 'base64');
}

function parseOpenPgpPackets(bytes: Buffer): ParsedPacket[] {
  const packets: ParsedPacket[] = [];
  let offset = 0;

  while (offset < bytes.length) {
    const header = bytes[offset];
    if ((header & 0x80) === 0) {
      throw new BadRequestException('Invalid OpenPGP packet header byte.');
    }
    const isNewFormat = (header & 0x40) !== 0;

    if (isNewFormat) {
      const tag = header & 0x3f;
      offset += 1;
      if (offset >= bytes.length) throw new BadRequestException('Truncated OpenPGP packet length.');

      const chunks: Buffer[] = [];
      let done = false;
      while (!done) {
        if (offset >= bytes.length) throw new BadRequestException('Truncated OpenPGP packet length.');
        const lenOctet = bytes[offset];
        if (lenOctet < 192) {
          offset += 1;
          if (offset + lenOctet > bytes.length) throw new BadRequestException('Truncated OpenPGP packet body.');
          chunks.push(bytes.subarray(offset, offset + lenOctet));
          offset += lenOctet;
          done = true;
        } else if (lenOctet < 224) {
          if (offset + 1 >= bytes.length) throw new BadRequestException('Truncated OpenPGP 2-octet length.');
          const len = ((lenOctet - 192) << 8) + bytes[offset + 1] + 192;
          offset += 2;
          if (offset + len > bytes.length) throw new BadRequestException('Truncated OpenPGP packet body.');
          chunks.push(bytes.subarray(offset, offset + len));
          offset += len;
          done = true;
        } else if (lenOctet === 255) {
          if (offset + 4 >= bytes.length) throw new BadRequestException('Truncated OpenPGP 5-octet length.');
          const len = bytes.readUInt32BE(offset + 1);
          offset += 5;
          if (offset + len > bytes.length) throw new BadRequestException('Truncated OpenPGP packet body.');
          chunks.push(bytes.subarray(offset, offset + len));
          offset += len;
          done = true;
        } else {
          // Partial body length (224..254): 1 << (lenOctet & 0x1f)
          const partialLen = 1 << (lenOctet & 0x1f);
          offset += 1;
          if (offset + partialLen > bytes.length) throw new BadRequestException('Truncated OpenPGP partial packet body.');
          chunks.push(bytes.subarray(offset, offset + partialLen));
          offset += partialLen;
        }
      }
      packets.push({ tag, body: chunks.length === 1 ? chunks[0] : Buffer.concat(chunks) });
    } else {
      const tag = (header >> 2) & 0x0f;
      const lenType = header & 0x03;
      offset += 1;
      let len: number;
      if (lenType === 0) {
        if (offset >= bytes.length) throw new BadRequestException('Truncated legacy packet length.');
        len = bytes[offset];
        offset += 1;
      } else if (lenType === 1) {
        if (offset + 1 >= bytes.length) throw new BadRequestException('Truncated legacy packet length.');
        len = bytes.readUInt16BE(offset);
        offset += 2;
      } else if (lenType === 2) {
        if (offset + 3 >= bytes.length) throw new BadRequestException('Truncated legacy packet length.');
        len = bytes.readUInt32BE(offset);
        offset += 4;
      } else {
        throw new BadRequestException('Indeterminate-length OpenPGP packets are not supported.');
      }
      if (offset + len > bytes.length) throw new BadRequestException('Truncated legacy packet body.');
      packets.push({ tag, body: bytes.subarray(offset, offset + len) });
      offset += len;
    }
  }

  return packets;
}

function computeV6KeyPacketFingerprint(body: Buffer): string {
  const prefix = Buffer.alloc(5);
  prefix[0] = 0x9b;
  prefix.writeUInt32BE(body.length, 1);
  return createHash('sha256').update(prefix).update(body).digest('hex');
}

/**
 * Extracts all RFC 9580 v6 key fingerprints (Tag 6 primary key + Tag 14 encryption subkeys)
 * from an ASCII-armored OpenPGP public key block.
 */
export function extractOpenPgpV6KeyFingerprintsFromArmor(armor: string): {
  primaryFingerprint: string;
  subkeyFingerprints: string[];
  allFingerprints: string[];
} {
  const bytes = decodeRadix64Armor(armor, 'PGP PUBLIC KEY BLOCK');
  const packets = parseOpenPgpPackets(bytes);
  if (packets.length === 0 || packets[0].tag !== 6 || packets[0].body[0] !== 6) {
    throw new BadRequestException('Public key armor must begin with an RFC 9580 v6 Public-Key Packet (Tag 6).');
  }
  const primaryFingerprint = computeV6KeyPacketFingerprint(packets[0].body);
  const subkeyFingerprints: string[] = [];
  for (let i = 1; i < packets.length; i++) {
    if (packets[i].tag === 14 && packets[i].body.length >= 42 && packets[i].body[0] === 6) {
      subkeyFingerprints.push(computeV6KeyPacketFingerprint(packets[i].body));
    }
  }
  return {
    primaryFingerprint,
    subkeyFingerprints,
    allFingerprints: [primaryFingerprint, ...subkeyFingerprints],
  };
}

/**
 * Recipients of an armored message that holds only wrapped session keys (FR-3.5b encrypted_file_key_packet):
 * one or more v6 PKESK packets and nothing else.
 */
export function parseOpenPgpV6KeyPacket(armor: string): { recipientFingerprints: string[] } {
  const packets = parseOpenPgpPackets(decodeRadix64Armor(armor, 'PGP MESSAGE'));
  const recipientFingerprints = packets.map((pkt) => {
    if (pkt.tag !== 1 || pkt.body.length < 35 || pkt.body[0] !== 6 || pkt.body[1] !== 33 || pkt.body[2] !== 6) {
      throw new BadRequestException('encryptedFileKeyPacket may hold only identified OpenPGP v6 PKESK packets.');
    }
    return pkt.body.subarray(3, 35).toString('hex').toLowerCase();
  });
  if (recipientFingerprints.length === 0) throw new BadRequestException('encryptedFileKeyPacket has no recipient.');
  return { recipientFingerprints };
}

/**
 * Parses an ASCII-armored RFC 9580 OpenPGP v6 encrypted message (`-----BEGIN PGP MESSAGE-----`),
 * verifying at least one v6 PKESK packet (Tag 1, v6) and a single SEIPDv2 AEAD packet (Tag 18, v2).
 */
export function parseOpenPgpV6EncryptedMessage(armor: string): {
  recipientFingerprints: string[];
  /** Recipients whose key is not named, so nobody can tell who they are. */
  anonymousRecipients: number;
  seipdv2BodySha256: string;
  fullMessageSha256: string;
} {
  if (!armor || typeof armor !== 'string') {
    throw new BadRequestException('Encrypted payload must be an ASCII-armored OpenPGP v6 message.');
  }
  const bytes = decodeRadix64Armor(armor, 'PGP MESSAGE');
  const packets = parseOpenPgpPackets(bytes);

  const recipientFingerprints: string[] = [];
  let anonymousRecipients = 0;
  let seipdv2Body: Buffer | null = null;

  for (const pkt of packets) {
    if (pkt.tag === 1) {
      // RFC 9580 §5.1 v6 PKESK: [0]=6, [1]=keyInfoLen (0 or 33), [2]=keyVersion(6), [3..34]=32-byte v6 fingerprint
      if (pkt.body.length < 3 || pkt.body[0] !== 6) {
        throw new BadRequestException('Only RFC 9580 v6 PKESK recipient envelopes are accepted.');
      }
      const keyInfoLen = pkt.body[1];
      if (keyInfoLen === 33 && pkt.body.length >= 35 && pkt.body[2] === 6) {
        recipientFingerprints.push(pkt.body.subarray(3, 35).toString('hex').toLowerCase());
      } else if (keyInfoLen !== 0) {
        throw new BadRequestException('Malformed RFC 9580 v6 PKESK recipient key identifier.');
      } else {
        anonymousRecipients += 1;
      }
    } else if (pkt.tag === 18) {
      // RFC 9580 §5.13.2 SEIPDv2: [0]=2 (AEAD)
      if (pkt.body.length < 38 || pkt.body[0] !== 2) {
        throw new BadRequestException('Only RFC 9580 SEIPDv2 (version 2 AEAD) encrypted payloads are accepted.');
      }
      if (seipdv2Body) {
        throw new BadRequestException('OpenPGP message must contain exactly one SEIPDv2 ciphertext packet.');
      }
      seipdv2Body = pkt.body;
    }
  }

  if (recipientFingerprints.length === 0) {
    throw new BadRequestException('OpenPGP v6 message must include at least one identified v6 PKESK recipient.');
  }
  if (!seipdv2Body) {
    throw new BadRequestException('OpenPGP v6 message must contain a SEIPDv2 AEAD encrypted data packet.');
  }

  return {
    recipientFingerprints,
    anonymousRecipients,
    seipdv2BodySha256: createHash('sha256').update(seipdv2Body).digest('hex'),
    fullMessageSha256: createHash('sha256').update(armor, 'utf8').digest('hex'),
  };
}

/**
 * Encrypts guest credentials `{ report_id, guest_actor_id, access_token }` to the guest's
 * ephemeral RFC 9580 v6 public key (FR-1.6b) so raw tokens are never stored in plaintext.
 */
export async function encryptGuestCredentialsToPublicKey(
  guestPublicKeyArmor: string,
  credentials: { report_id: string; guest_actor_id: string; access_token: string },
): Promise<string> {
  const publicKey = await openpgp.readKey({ armoredKey: guestPublicKeyArmor });
  const message = await openpgp.createMessage({ text: JSON.stringify(credentials) });
  const encrypted = await openpgp.encrypt({
    message,
    encryptionKeys: publicKey,
    format: 'armored',
    config: { aeadProtect: true, v6Keys: true },
  });
  return String(encrypted);
}

/**
 * Verifies a Cloudflare Turnstile token outside any database transaction (FR-3.5a / BYP-003).
 * Always fails closed when missing, invalid, or unconfigured in production.
 */
export async function verifyCloudflareTurnstile(token: string | undefined, remoteIp?: string): Promise<void> {
  const cleanToken = token?.trim();
  if (!cleanToken) {
    throw new BadRequestException('Cloudflare Turnstile verification token is required.');
  }

  const secretKey = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secretKey) {
    if (process.env.NODE_ENV === 'production') {
      throw new ServiceUnavailableException('Turnstile verification is not configured on this server.');
    }
    // Non-production deterministic test token (official Cloudflare always-pass dummy token)
    if (cleanToken === 'XXXX.DUMMY.TOKEN.XXXX') {
      return;
    }
    throw new ForbiddenException('Cloudflare Turnstile verification failed.');
  }

  const form = new URLSearchParams();
  form.set('secret', secretKey);
  form.set('response', cleanToken);
  if (remoteIp) form.set('remoteip', remoteIp);

  let res: Response;
  try {
    res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
  } catch {
    throw new ServiceUnavailableException('Unable to reach Cloudflare Turnstile verification service.');
  }

  if (!res.ok) {
    throw new ServiceUnavailableException(`Turnstile verification upstream returned HTTP ${res.status}.`);
  }

  const data = (await res.json()) as { success?: boolean };
  if (!data?.success) {
    throw new ForbiddenException('Cloudflare Turnstile challenge verification failed.');
  }
}
