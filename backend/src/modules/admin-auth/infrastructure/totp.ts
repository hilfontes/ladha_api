import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import * as QRCode from 'qrcode';
import { EnvironmentVariables } from '@/config/env.validation';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;
/** Aceita o código anterior e o seguinte (relógios ligeiramente desacertados). */
const WINDOW = 1;
const ISSUER = 'LADHA';

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text: string): Buffer {
  const clean = text.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Código TOTP (RFC 6238, HMAC-SHA1, 6 dígitos, 30 s) para um contador. */
export function totpAt(secretBase32: string, counter: number): string {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', base32Decode(secretBase32))
    .update(buffer)
    .digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

export function verifyTotp(
  secretBase32: string,
  code: string,
  now: Date,
): boolean {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const counter = Math.floor(now.getTime() / 1000 / STEP_SECONDS);
  for (let delta = -WINDOW; delta <= WINDOW; delta++) {
    const expected = Buffer.from(totpAt(secretBase32, counter + delta));
    if (timingSafeEqual(expected, Buffer.from(clean))) return true;
  }
  return false;
}

/**
 * 2FA por aplicação autenticadora (UC-A01, TOTP). O segredo fica guardado
 * cifrado com AES-256-GCM; a chave deriva de ADMIN_SESSION_SECRET.
 */
@Injectable()
export class TotpService {
  private readonly key: Buffer;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.key = createHash('sha256')
      .update(
        `ladha-totp:${config.get('ADMIN_SESSION_SECRET', { infer: true })}`,
      )
      .digest();
  }

  generateSecret(): string {
    return base32Encode(randomBytes(20));
  }

  verify(secretBase32: string, code: string, now: Date): boolean {
    return verifyTotp(secretBase32, code, now);
  }

  /** Ligação `otpauth://` e o QR code correspondente (para o onboarding). */
  async enrolment(
    secretBase32: string,
    accountName: string,
  ): Promise<{ otpauthUrl: string; qrDataUrl: string }> {
    const label = encodeURIComponent(`${ISSUER}:${accountName}`);
    const otpauthUrl = `otpauth://totp/${label}?secret=${secretBase32}&issuer=${ISSUER}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`;
    const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
      margin: 1,
      width: 220,
    });
    return { otpauthUrl, qrDataUrl };
  }

  encrypt(secretBase32: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const data = Buffer.concat([
      cipher.update(secretBase32, 'utf8'),
      cipher.final(),
    ]);
    return [iv, cipher.getAuthTag(), data]
      .map((part) => part.toString('base64url'))
      .join('.');
  }

  decrypt(payload: string): string | null {
    try {
      const [iv, tag, data] = payload
        .split('.')
        .map((part) => Buffer.from(part, 'base64url'));
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString(
        'utf8',
      );
    } catch {
      return null;
    }
  }
}
