import { PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import type { Readable } from 'node:stream';

/** The database refuses more than this as well. The browser cuts the picture to size before it is sent. */
export const MAX_BANNER_BYTES = 500 * 1024;
export type BannerType = 'image/webp' | 'image/jpeg';

/** What the bytes are, not what the request says they are. Anything that could carry a script, such as SVG, is refused. */
export function bannerType(bytes: Buffer): BannerType | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 16 && bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 15) === 'WEBPVP8') return 'image/webp';
  return null;
}

/** Reads the request body, and stops as soon as it is too large. */
export async function readBanner(body: Readable): Promise<{ bytes: Buffer; type: BannerType }> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of body) {
    size += (part as Buffer).length;
    if (size > MAX_BANNER_BYTES) throw new PayloadTooLargeException('The banner is larger than 500 KB.');
    parts.push(part as Buffer);
  }
  const bytes = Buffer.concat(parts);
  const type = bannerType(bytes);
  if (!type) throw new UnsupportedMediaTypeException('The banner has to be a JPEG or WebP picture.');
  return { bytes, type };
}
