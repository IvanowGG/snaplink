import { randomInt } from 'node:crypto';

export const CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** Custom aliases: 3-64 chars of letters, digits, "-" and "_". */
export const ALIAS_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;

/** Paths owned by the service itself that can never be used as short codes. */
export const RESERVED_CODES: ReadonlySet<string> = new Set([
  'api',
  'docs',
  'health',
  'healthz',
  'favicon.ico',
  'robots.txt',
]);

/** Generates a cryptographically random base62 code. */
export function generateCode(length: number): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

export function isReservedCode(code: string): boolean {
  return RESERVED_CODES.has(code.toLowerCase());
}
