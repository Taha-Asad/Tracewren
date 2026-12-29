const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(secret: string): Uint8Array | null {
  const clean = secret.toUpperCase().replace(/[\s=]+/g, "");
  if (!clean || !/^[A-Z2-7]+$/.test(clean)) {
    return null;
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return new Uint8Array(bytes);
}

async function computeTotpAtCounter(
  cryptoKey: CryptoKey,
  counter: number,
): Promise<string> {
  const counterBuf = new ArrayBuffer(8);
  const view = new DataView(counterBuf);
  view.setUint32(0, Math.floor(counter / 0x100000000), false);
  view.setUint32(4, counter >>> 0, false);

  const signature = await window.crypto.subtle.sign("HMAC", cryptoKey, counterBuf);
  const hmac = new Uint8Array(signature);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return (binary % 1_000_000).toString().padStart(6, "0");
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code against a Base32 secret using WebCrypto HMAC-SHA1.
 */
export async function verifyTotpClient(
  secret: string,
  code: string,
): Promise<boolean> {
  const cleanCode = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleanCode)) {
    return false;
  }

  const keyBytes = decodeBase32(secret);
  if (!keyBytes || keyBytes.length === 0 || typeof window === "undefined" || !window.crypto?.subtle) {
    return false;
  }

  const cryptoKey = await window.crypto.subtle.importKey(
    "raw",
    keyBytes.buffer as ArrayBuffer,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );

  const currentCounter = Math.floor(Date.now() / 1000 / 30);
  for (let delta = -1; delta <= 1; delta += 1) {
    const expected = await computeTotpAtCounter(cryptoKey, currentCounter + delta);
    if (expected === cleanCode) {
      return true;
    }
  }

  return false;
}
