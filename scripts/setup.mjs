#!/usr/bin/env node
// Interactive first-run setup: writes .env with a freshly generated API key.
// Usage: npm run setup            (asks questions, Enter accepts defaults)
//        npm run setup -- --yes   (non-interactive, defaults only)
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';

const envPath = new URL('../.env', import.meta.url);
const examplePath = new URL('../.env.example', import.meta.url);
const nonInteractive = process.argv.includes('--yes') || !process.stdin.isTTY;
const force = process.argv.includes('--force');

if (existsSync(envPath) && !force) {
  console.log('.env already exists; leaving it untouched (use --force to overwrite).');
  process.exit(0);
}

const rl = nonInteractive ? null : createInterface({ input: process.stdin, output: process.stdout });
const ask = async (question, fallback) => {
  if (!rl) return fallback;
  const answer = (await rl.question(`${question} [${fallback}]: `)).trim();
  return answer || fallback;
};

const port = await ask('Port to listen on', '3000');
if (!/^\d+$/.test(port) || Number(port) > 65535) {
  console.error(`Invalid port: ${port}`);
  process.exit(1);
}
const baseUrl = await ask('Public base URL for short links', `http://localhost:${port}`);
try {
  new URL(baseUrl);
} catch {
  console.error(`Invalid URL: ${baseUrl}`);
  process.exit(1);
}
rl?.close();

const apiKey = randomBytes(24).toString('hex');
const values = { PORT: port, BASE_URL: baseUrl, API_KEYS: apiKey };

const env = readFileSync(examplePath, 'utf8')
  .split(/\r?\n/)
  .map((line) => {
    const key = line.split('=')[0];
    return key && key in values ? `${key}=${values[key]}` : line;
  })
  .join('\n');

writeFileSync(envPath, env, { mode: 0o600 });
console.log(`\nWrote .env (port ${port}, base URL ${baseUrl}).`);
console.log(`Your API key: ${apiKey}`);
console.log('Next: docker compose up -d   or   npm run dev');
