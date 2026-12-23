import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workflow = await readFile(new URL('../.github/workflows/wake-market-open.yml', import.meta.url), 'utf8');
const server = await readFile(new URL('./server.js', import.meta.url), 'utf8');

assert.match(workflow, /cron:\s*'45,50,55 3 \* \* 1-5'/, 'the first five-minute keepalives must cover 09:15–09:25 Asia/Kolkata');
assert.match(workflow, /cron:\s*'\*\/5 4-9 \* \* 1-5'/, 'five-minute keepalives must continue throughout the India market session');
assert.match(workflow, /cron:\s*'0 10 \* \* 1-5'/, 'the final 15:30 Asia/Kolkata boundary must be covered');
assert.match(workflow, /workflow_dispatch:/, 'manual workflow testing must remain available');
assert.match(workflow, /permissions:\s*\{\}/, 'the health wake must not request repository permissions');
assert.match(workflow, /https:\/\/oi-pulse-backend-60u1\.onrender\.com\/api\/health/, 'the wake must use only the public health endpoint');
assert.match(workflow, /--retry 2/, 'a Render cold start should receive bounded retry coverage');
assert.match(workflow, /--retry-all-errors/, 'transient Render transport and rate-limit errors must be retried');
assert.match(workflow, /2\?\?\|429/, 'Render HTTP 429 responses must not mark the keepalive as broken');
assert.match(workflow, /every five minutes/i, 'the workflow must document continuous market-hours keepalive rather than a one-time wake');
assert.doesNotMatch(workflow, /DHAN_|OI_HISTORY_DATABASE_URL|DATABASE_URL|Authorization:/, 'the wake workflow must not contain market or database credentials');
assert.match(server, /app\.get\('\/api\/health'/, 'the backend must expose a lightweight wake endpoint');
assert.match(server, /lastPollCompletedAt/, 'health must report the last completed background poll');
assert.match(server, /lastPollError/, 'health must report the last background poll error');
assert.match(server, /historyStorage: historyStore\.getStatus\(\)/, 'health must report durable history storage status');
console.log('market-open wake workflow tests passed');
