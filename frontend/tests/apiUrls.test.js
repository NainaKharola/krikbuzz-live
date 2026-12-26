import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const apiSourcePath = path.resolve(__dirname, '../src/services/api.js');
const apiSource = fs.readFileSync(apiSourcePath, 'utf8');

function loadExportedFn(name) {
  const match = apiSource.match(new RegExp(`export function ${name}\\([\\s\\S]*?\\n\\}`));
  assert.ok(match, `Expected ${name} to be exported from frontend/src/services/api.js`);
  const fnCode = match[0].replace(/^export\s+/, '');
  return new Function(`${fnCode}; return ${name};`)();
}

const normalizeApiBaseUrl = loadExportedFn('normalizeApiBaseUrl');
const normalizeWsBaseUrl = loadExportedFn('normalizeWsBaseUrl');

const PROD_ORIGIN = 'https://krikbuzz-live-api-mm2x.onrender.com';
const PROD_API = `${PROD_ORIGIN}/api`;
const PROD_WS = 'wss://krikbuzz-live-api-mm2x.onrender.com/ws';

test('api.js wires normalizeApiBaseUrl directly into axios baseURL without stripping /api', () => {
  assert.match(apiSource, /const API_BASE_URL = normalizeApiBaseUrl\(import\.meta\.env\.VITE_API_URL\);/);
  assert.match(apiSource, /export const api = axios\.create\(\{\s*baseURL:\s*API_BASE_URL,/);
  assert.match(apiSource, /signup:\s*\(payload\)\s*=>\s*api\.post\('\/auth\/signup'/);
  assert.match(apiSource, /get:\s*\(id\)\s*=>\s*api\.get\(`\/matches\/\$\{id\}`\)/);
  assert.match(apiSource, /ballsSince:\s*\(id,\s*since = 0\)\s*=>\s*api\.get\(`\/matches\/\$\{id\}\/balls`/);
  assert.match(apiSource, /list:\s*\(matchId,\s*limit = 60\)\s*=>\s*api\.get\(`\/matches\/\$\{matchId\}\/chat`/);
});

test('normalizeApiBaseUrl guarantees /api suffix without duplication', () => {
  assert.equal(normalizeApiBaseUrl(undefined), '/api');
  assert.equal(normalizeApiBaseUrl(''), '/api');
  assert.equal(normalizeApiBaseUrl('   '), '/api');
  assert.equal(normalizeApiBaseUrl('/api'), '/api');
  assert.equal(normalizeApiBaseUrl('/api/'), '/api');
  assert.equal(normalizeApiBaseUrl(PROD_ORIGIN), PROD_API);
  assert.equal(normalizeApiBaseUrl(`${PROD_ORIGIN}/`), PROD_API);
  assert.equal(normalizeApiBaseUrl(PROD_API), PROD_API);
  assert.equal(normalizeApiBaseUrl(`${PROD_API}/`), PROD_API);
});

test('normalizeWsBaseUrl enforces ws(s):// scheme and /ws path', () => {
  assert.equal(normalizeWsBaseUrl(PROD_WS, PROD_API), PROD_WS);
  assert.equal(normalizeWsBaseUrl('wss://krikbuzz-live-api-mm2x.onrender.com/', PROD_API), PROD_WS);
  assert.equal(normalizeWsBaseUrl(PROD_ORIGIN, PROD_API), PROD_WS);
  assert.equal(normalizeWsBaseUrl('', PROD_API), PROD_WS);
  assert.equal(normalizeWsBaseUrl('http://localhost:5000', 'http://localhost:5000/api'), 'ws://localhost:5000/ws');
});

test('axios resolves signup, login, me, match, balls, and chat under /api for both with/without /api env', () => {
  for (const rawEnv of [PROD_API, `${PROD_API}/`, PROD_ORIGIN, `${PROD_ORIGIN}/`]) {
    const client = axios.create({
      baseURL: normalizeApiBaseUrl(rawEnv),
      headers: { 'Content-Type': 'application/json' },
    });

    assert.equal(client.getUri({ url: '/auth/signup' }), `${PROD_API}/auth/signup`);
    assert.equal(client.getUri({ url: '/auth/login' }), `${PROD_API}/auth/login`);
    assert.equal(client.getUri({ url: '/auth/me' }), `${PROD_API}/auth/me`);
    assert.equal(client.getUri({ url: '/matches/demo' }), `${PROD_API}/matches/demo`);
    assert.equal(
      client.getUri({ url: '/matches/demo/balls', params: { since: 0 } }),
      `${PROD_API}/matches/demo/balls?since=0`
    );
    assert.equal(
      client.getUri({ url: '/matches/demo/chat', params: { limit: 60 } }),
      `${PROD_API}/matches/demo/chat?limit=60`
    );
  }
});
