import { describe, expect, it } from 'vitest';
import { visitorHash } from '../src/services/link-service.js';

describe('visitorHash', () => {
  const day1 = new Date('2026-03-10T08:00:00Z');
  const day1Later = new Date('2026-03-10T23:59:00Z');
  const day2 = new Date('2026-03-11T00:01:00Z');

  it('is stable within a UTC day and does not contain the IP', () => {
    const hash = visitorHash('203.0.113.7', 'UA', day1);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(visitorHash('203.0.113.7', 'UA', day1Later)).toBe(hash);
    expect(hash).not.toContain('203');
  });

  it('rotates daily and differs per IP and user agent', () => {
    const base = visitorHash('203.0.113.7', 'UA', day1);
    expect(visitorHash('203.0.113.7', 'UA', day2)).not.toBe(base);
    expect(visitorHash('203.0.113.8', 'UA', day1)).not.toBe(base);
    expect(visitorHash('203.0.113.7', null, day1)).not.toBe(base);
  });
});
