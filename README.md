<div align="center">

# 🔗 snaplink

**A production-style URL shortener API: custom aliases, expiring links, click analytics,<br>API-key auth, rate limiting and OpenAPI docs, in one small Docker image.**

[![CI](https://github.com/IvanowGG/snaplink/actions/workflows/ci.yml/badge.svg)](https://github.com/IvanowGG/snaplink/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/IvanowGG/snaplink?sort=semver)](https://github.com/IvanowGG/snaplink/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%3E%3D22.13-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)

<img src="docs/screenshots/terminal-demo.png" alt="Creating a short link, following it and reading its click analytics with curl" width="820">

</div>

Built with Fastify 5, TypeScript (strict), Zod 4 and the SQLite driver built into Node (`node:sqlite`), so there are no native modules to compile.

## Features

- **Short links**: random base62 codes or custom aliases (`/launch-2026`), reserved-path protection, and a guard against shortening the service's own URLs.
- **Expiry**: absolute (`expiresAt`) or relative (`expiresIn` seconds). Expired links answer `410 Gone`.
- **Click analytics**: total clicks, **unique visitors**, last click, top referrers (by hostname) and per-day buckets with zero-filled gaps. Visitors are counted with a daily-rotating SHA-256 fingerprint, so raw IPs are never stored.
- **Bulk creation** of up to 100 links per request, with a result for each item.
- **QR codes** for every short link, as SVG or PNG in any size from 64 to 2048 px.
- **Management API**: create, list (paginated), read, update and delete links, protected by API keys (`X-API-Key` or `Authorization: Bearer`). Keys are compared in constant time.
- **Rate limiting** per client IP (`429` + `Retry-After`), with a configurable limit and window. `/health` is never limited.
- **OpenAPI 3.1** generated from the Zod schemas, with Swagger UI at `/docs`.
- **Consistent JSON errors** with field-level validation details.
- **SQLite storage** with versioned, transactional migrations (WAL mode).
- **Operations**: health check, structured JSON logs (pino), graceful shutdown, non-root multi-stage Docker image, docker-compose.

## Quick start

### Docker (recommended)

```bash
git clone https://github.com/IvanowGG/snaplink.git && cd snaplink
npm run setup            # asks for port + base URL, generates an API key, writes .env
docker compose up -d --build
```

Then open <http://localhost:3000/docs>. `npm run setup` only needs Node; without Node, copy `.env.example` to `.env` and set `API_KEYS` yourself.

Or use the published image:

```bash
docker run -d -p 3000:3000 -e API_KEYS=my-secret-key -v snaplink-data:/data ghcr.io/ivanowgg/snaplink:latest
```

### Local (Node 22.13+)

```bash
npm install
cp .env.example .env          # then set API_KEYS
npm run dev                   # http://localhost:3000, auto-reload
# or
npm run build && npm start
```

Both `npm run dev` and `npm start` load `.env` automatically when it exists (`--env-file-if-exists`); real environment variables work too.

## Usage

The examples below set `KEY` to one of your `API_KEYS`. The responses are real output from a local run.

**Create a link with a custom alias that expires in an hour**

```bash
curl -s -X POST http://localhost:3000/api/links \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://github.com","alias":"github","expiresIn":3600}'
```

```json
{
  "code": "github",
  "shortUrl": "http://localhost:3000/github",
  "targetUrl": "https://github.com",
  "createdAt": "2026-12-01T02:18:21.512Z",
  "expiresAt": "2026-12-01T03:18:21.512Z",
  "clickCount": 0
}
```

**Create a link with a random code**

```bash
curl -s -X POST http://localhost:3000/api/links \
  -H "X-API-Key: $KEY" -H "Content-Type: application/json" \
  -d '{"url":"https://nodejs.org/en"}'
```

```json
{ "code": "juLSLOE", "shortUrl": "http://localhost:3000/juLSLOE", "targetUrl": "https://nodejs.org/en", "createdAt": "2026-12-01T02:18:21.542Z", "expiresAt": null, "clickCount": 0 }
```

**Follow it**

```bash
curl -i http://localhost:3000/github -H "Referer: https://news.ycombinator.com/item?id=1"
```

```http
HTTP/1.1 302 Found
location: https://github.com
cache-control: private, max-age=0, no-store
```

**Read the analytics**

```bash
curl -s "http://localhost:3000/api/links/github/stats?days=2" -H "X-API-Key: $KEY"
```

```json
{
  "code": "github",
  "totalClicks": 1,
  "uniqueVisitors": 1,
  "lastClickAt": "2026-12-01T02:18:21.571Z",
  "referrers": [{ "referrer": "news.ycombinator.com", "clicks": 1 }],
  "daily": [
    { "date": "2026-11-30", "clicks": 0, "visitors": 0 },
    { "date": "2026-12-01", "clicks": 1, "visitors": 1 }
  ]
}
```

**Get a QR code**

```bash
curl "http://localhost:3000/api/links/github/qr?format=png&size=512" -H "X-API-Key: $KEY" -o github.png
```

`format` is `svg` (default) or `png`; `size` (64-2048 px, PNG only) and `margin` (quiet-zone modules) are optional.

**Errors** always have the same shape:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Request validation failed",
  "details": [{ "path": "body.url", "message": "Must be an absolute http(s) URL" }]
}
```

## Screenshots

| Swagger UI at `/docs` | curl walkthrough | QR code endpoint |
| --- | --- | --- |
| <img src="docs/screenshots/swagger-ui.png" alt="Swagger UI listing the snaplink endpoints" width="300"> | <img src="docs/screenshots/terminal-demo.png" alt="Terminal session against snaplink" width="300"> | <img src="docs/screenshots/qr-code.png" alt="QR code generated for a short link" width="300"> |

## API reference

Interactive docs: **`/docs`** (Swagger UI). Raw spec: **`/docs/json`**.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/links` | key | Create a link. Body: `url`, optional `alias`, `expiresAt` or `expiresIn`. Returns `201` and a `Location` header. |
| `POST` | `/api/links/bulk` | key | Create up to 100 links (`{"links":[...]}`). Items are independent; the response has `created`, `failed` and a per-index `results` array. |
| `GET` | `/api/links?limit=20&offset=0` | key | List links, newest first, with `total`. |
| `GET` | `/api/links/:code` | key | Get one link. |
| `PATCH` | `/api/links/:code` | key | Change `url` and/or `expiresAt` (`null` removes the expiry). |
| `DELETE` | `/api/links/:code` | key | Delete a link and its click history (`204`). |
| `GET` | `/api/links/:code/stats?days=30` | key | Totals, unique visitors, top 10 referrers, and daily buckets for the last 1-365 days (UTC). |
| `GET` | `/api/links/:code/qr?format=svg\|png&size=512` | key | QR code that encodes the short URL. |
| `GET` | `/:code` | none | `302` redirect and record a click. `404` if unknown, `410` if expired. |
| `GET` | `/health` | none | Liveness and database check. |

Status codes in use: `400` validation, `401` missing or invalid key, `404` not found, `409` alias taken, `410` expired, `429` rate limited.

## Configuration

All configuration comes from environment variables, validated at startup. Invalid values stop the process with a message that lists every problem.

| Variable | Default | Description |
| --- | --- | --- |
| `API_KEYS` | *(empty)* | Comma-separated keys for `/api/*`. If empty, every management request is rejected. |
| `BASE_URL` | `http://localhost:3000` | Public origin used to build `shortUrl`. |
| `PORT` | `3000` | HTTP port. |
| `HOST` | `0.0.0.0` | Bind address. |
| `DATABASE_PATH` | `./data/snaplink.db` | SQLite file. The directory is created if missing. `/data/snaplink.db` in Docker. |
| `RATE_LIMIT_MAX` | `100` | Requests allowed per client IP per window. |
| `RATE_LIMIT_WINDOW` | `1 minute` | Window length (`ms`-style string or milliseconds). |
| `CODE_LENGTH` | `7` | Length of generated codes (4-32). |
| `TRUST_PROXY` | `false` | Set to `true` behind a reverse proxy so client IPs come from `X-Forwarded-For`. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |

## Development

```bash
npm run lint            # ESLint (type-aware typescript-eslint rules)
npm run typecheck       # tsc --noEmit
npm test                # Vitest: unit + HTTP integration tests (in-memory SQLite)
npm run test:coverage   # with V8 coverage report
```

The integration tests drive the real Fastify app through `app.inject()` with an injectable clock, so expiry and daily-bucket logic are tested deterministically.

## Project structure

```
src/
├── index.ts               # entry point: config, listen, graceful shutdown
├── app.ts                 # buildApp(): plugins, error handling, OpenAPI, routes
├── config.ts              # Zod-validated environment configuration
├── schemas.ts             # request/response schemas (shared with OpenAPI)
├── db/
│   ├── database.ts        # node:sqlite connection + migration runner
│   └── migrations.ts      # ordered, append-only schema migrations
├── repositories/links.ts  # all SQL: links, clicks, aggregations
├── services/link-service.ts # business rules: aliases, expiry, resolution
├── routes/
│   ├── links.ts           # /api/links management + stats
│   └── public.ts          # /:code redirect, /health
├── plugins/auth.ts        # API-key guard (constant-time compare)
└── lib/                   # code generator, HTTP errors
test/                      # Vitest suites
```

## Roadmap

- [ ] Per-key scopes (read-only keys) and key rotation endpoint
- [ ] Country and device breakdowns in stats
- [x] QR code endpoint for each short link (v1.1.0)
- [x] Unique visitor counts (v1.1.0)
- [ ] Optional Redis store for rate limiting across replicas
- [x] Bulk link creation (v1.2.0)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and pull requests are welcome.

## License

[MIT](LICENSE) © Ivailo Ivanov
