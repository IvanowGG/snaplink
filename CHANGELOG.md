# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0] - 2026-12-01

### Added

- `POST /api/links/bulk` creates up to 100 links in one request. Each item succeeds or fails on its own (for example, `409` for a taken alias), and the response reports a result per index.

### Changed

- Release workflow: release-notes step passes actionlint/shellcheck cleanly.

## [1.1.0] - 2026-12-01

### Added

- `GET /api/links/:code/qr` returns a QR code for the short URL as SVG or PNG (`size`, `margin` options).
- Click stats now include `uniqueVisitors` and per-day `visitors`, based on an anonymous, daily-rotating hash of IP and user agent. Raw IPs are never stored.
- Migration 3 adds `clicks.visitor_hash`. Existing databases upgrade automatically on startup.

## [1.0.0] - 2026-12-01

### Added

- REST API to create, list, read, update and delete short links (`/api/links`).
- Random base62 short codes and custom aliases with reserved-path protection.
- Absolute (`expiresAt`) and relative (`expiresIn`) link expiry; expired links return `410 Gone`.
- `GET /:code` redirect that records clicks with referrer hostname and user agent (`HEAD` requests are not counted).
- Click analytics endpoint with totals, top referrers and zero-filled daily buckets.
- API-key authentication via `X-API-Key` or `Authorization: Bearer`, compared in constant time.
- Per-IP rate limiting with `Retry-After`, configurable limit and window.
- OpenAPI 3.1 document generated from Zod schemas, Swagger UI at `/docs`.
- SQLite storage through `node:sqlite` with transactional, versioned migrations.
- Zod-validated environment configuration and `npm run setup`, which writes `.env` with a generated API key.
- Health check endpoint, structured logging and graceful shutdown.
- Multi-stage, non-root Docker image and docker-compose file.
- GitHub Actions for CI (lint, typecheck, tests, Docker build) and tagged releases with a GHCR image.

[Unreleased]: https://github.com/IvanowGG/snaplink/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/IvanowGG/snaplink/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/IvanowGG/snaplink/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/IvanowGG/snaplink/releases/tag/v1.0.0
