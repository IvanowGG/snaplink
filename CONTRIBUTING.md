# Contributing to snaplink

Thanks for taking the time to contribute!

## Getting started

1. Fork the repository and create a branch from `main`: `git checkout -b feat/my-change`.
2. Install dependencies with `npm install` (Node 22.13 or newer).
3. Copy `.env.example` to `.env` and set `API_KEYS`.
4. Run `npm run dev` to start the server with auto-reload.

## Before opening a pull request

Make sure all checks pass locally, the same ones CI runs:

```bash
npm run lint
npm run typecheck
npm test
```

- Add or update tests for any behaviour change. HTTP behaviour is tested through `app.inject()` in `test/api.test.ts`.
- Database changes go in a **new** migration in `src/db/migrations.ts`. Never edit a migration that has been released.
- Keep request and response shapes in `src/schemas.ts` so the OpenAPI document stays accurate.
- Update `CHANGELOG.md` under `[Unreleased]`.

## Commit messages

This project uses [Conventional Commits](https://www.conventionalcommits.org/), for example
`feat: add QR code endpoint`, `fix: handle empty referrer`, `docs: clarify rate limits`.

## Reporting bugs

Open an issue with steps to reproduce, the expected behaviour and what actually happened.
Include the request and response (with API keys removed) if relevant.
