import { describe, expect, it } from 'vitest';
import { ALIAS_PATTERN, CODE_ALPHABET, generateCode, isReservedCode } from '../src/lib/codes.js';

describe('generateCode', () => {
  it('produces codes of the requested length from the base62 alphabet', () => {
    for (const length of [4, 7, 12]) {
      const code = generateCode(length);
      expect(code).toHaveLength(length);
      expect([...code].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
    }
  });

  it('is practically collision-free for small samples', () => {
    const codes = new Set(Array.from({ length: 1000 }, () => generateCode(7)));
    expect(codes.size).toBe(1000);
  });
});

describe('aliases', () => {
  it('accepts valid aliases and rejects invalid ones', () => {
    expect(ALIAS_PATTERN.test('my-link_2')).toBe(true);
    expect(ALIAS_PATTERN.test('ab')).toBe(false);
    expect(ALIAS_PATTERN.test('has space')).toBe(false);
    expect(ALIAS_PATTERN.test('slash/path')).toBe(false);
  });

  it('detects reserved codes case-insensitively', () => {
    expect(isReservedCode('API')).toBe(true);
    expect(isReservedCode('docs')).toBe(true);
    expect(isReservedCode('hello')).toBe(false);
  });
});
