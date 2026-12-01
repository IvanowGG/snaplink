import { createHash } from 'node:crypto';
import { generateCode, isReservedCode } from '../lib/codes.js';
import { badRequest, conflict, gone, notFound } from '../lib/errors.js';
import type { Link, LinkRepository, LinkStats } from '../repositories/links.js';

export interface CreateLinkInput {
  url: string;
  alias?: string | undefined;
  expiresAt?: string | undefined;
  expiresIn?: number | undefined;
}

export interface UpdateLinkInput {
  url?: string | undefined;
  expiresAt?: string | null | undefined;
}

export interface LinkServiceOptions {
  baseUrl: string;
  codeLength: number;
  now?: () => Date;
}

const MAX_GENERATION_ATTEMPTS = 5;

/** Business rules for creating, resolving and managing short links. */
export class LinkService {
  private readonly baseUrl: URL;
  private readonly now: () => Date;

  constructor(
    private readonly repo: LinkRepository,
    private readonly options: LinkServiceOptions,
  ) {
    this.baseUrl = new URL(options.baseUrl);
    this.now = options.now ?? (() => new Date());
  }

  shortUrl(code: string): string {
    return `${this.baseUrl.href.replace(/\/+$/, '')}/${encodeURIComponent(code)}`;
  }

  create(input: CreateLinkInput): Link {
    this.assertNotSelfReferencing(input.url);
    const expiresAt = this.resolveExpiry(input.expiresAt, input.expiresIn);

    if (input.alias) {
      if (isReservedCode(input.alias)) {
        throw badRequest(`Alias "${input.alias}" is reserved`);
      }
      if (this.repo.exists(input.alias)) {
        throw conflict(`Alias "${input.alias}" is already taken`);
      }
      return this.repo.create({ code: input.alias, targetUrl: input.url, expiresAt }, this.now());
    }

    for (let attempt = 0; attempt < MAX_GENERATION_ATTEMPTS; attempt++) {
      const code = generateCode(this.options.codeLength);
      if (!this.repo.exists(code) && !isReservedCode(code)) {
        return this.repo.create({ code, targetUrl: input.url, expiresAt }, this.now());
      }
    }
    throw new Error('Could not generate a unique short code; consider increasing CODE_LENGTH');
  }

  get(code: string): Link {
    const link = this.repo.findByCode(code);
    if (!link) throw notFound(`Link "${code}" not found`);
    return link;
  }

  list(limit: number, offset: number) {
    return this.repo.list({ limit, offset });
  }

  update(code: string, input: UpdateLinkInput): Link {
    if (input.url !== undefined) this.assertNotSelfReferencing(input.url);
    if (input.expiresAt) this.resolveExpiry(input.expiresAt, undefined);
    const link = this.repo.update(code, {
      ...(input.url !== undefined && { targetUrl: input.url }),
      ...(input.expiresAt !== undefined && {
        expiresAt: input.expiresAt === null ? null : new Date(input.expiresAt).toISOString(),
      }),
    });
    if (!link) throw notFound(`Link "${code}" not found`);
    return link;
  }

  delete(code: string): void {
    if (!this.repo.delete(code)) throw notFound(`Link "${code}" not found`);
  }

  /**
   * Resolves a code for redirection and records the click (unless `click` is null,
   * e.g. for HEAD requests from link-preview bots). Throws 404/410 as appropriate.
   */
  resolve(
    code: string,
    click: { referrer: string | null; userAgent: string | null; ip?: string | null } | null,
  ): Link {
    const link = this.get(code);
    const now = this.now();
    if (link.expiresAt && new Date(link.expiresAt) <= now) {
      throw gone(`Link "${code}" has expired`);
    }
    if (click) {
      this.repo.recordClick(link.id, {
        referrer: click.referrer,
        userAgent: click.userAgent,
        clickedAt: now.toISOString(),
        visitorHash: click.ip ? visitorHash(click.ip, click.userAgent, now) : null,
      });
    }
    return link;
  }

  stats(code: string, days: number): LinkStats & { code: string } {
    const link = this.get(code);
    return { code: link.code, ...this.repo.stats(link.id, days, this.now()) };
  }

  private resolveExpiry(expiresAt: string | undefined, expiresIn: number | undefined): string | null {
    const now = this.now();
    if (expiresIn !== undefined) {
      return new Date(now.getTime() + expiresIn * 1000).toISOString();
    }
    if (expiresAt !== undefined) {
      const date = new Date(expiresAt);
      if (date <= now) throw badRequest('expiresAt must be in the future');
      return date.toISOString();
    }
    return null;
  }

  private assertNotSelfReferencing(url: string): void {
    if (new URL(url).host === this.baseUrl.host) {
      throw badRequest('Cannot shorten a URL that points to this service');
    }
  }
}

/**
 * Privacy-friendly visitor id: a truncated SHA-256 of the UTC day, IP and user agent.
 * Raw IPs are never stored, and ids cannot be linked across days.
 */
export function visitorHash(ip: string, userAgent: string | null, now: Date): string {
  const day = now.toISOString().slice(0, 10);
  return createHash('sha256').update(`${day}|${ip}|${userAgent ?? ''}`).digest('hex').slice(0, 16);
}

/** Normalises a Referer header to its hostname, or null when absent/invalid. */
export function referrerHost(header: string | undefined): string | null {
  if (!header) return null;
  try {
    return new URL(header).hostname || null;
  } catch {
    return null;
  }
}
