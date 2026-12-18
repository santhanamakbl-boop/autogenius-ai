import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createDatabase } from '../server/db/database.js';
import { seedDatabase } from '../server/db/seed.js';
import { handleApiRequest } from '../server/routes/api.js';

function invokeApi(db, { method = 'GET', url = '/api/health', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const rawBody = body === null ? '' : typeof body === 'string' ? body : JSON.stringify(body);
    const req = Readable.from(rawBody ? [Buffer.from(rawBody, 'utf8')] : []);
    req.method = method;
    req.url = url;
    req.headers = { host: 'localhost:3000', ...headers };

    const chunks = [];
    let statusCode = 200;
    let resHeaders = {};

    const res = {
      writeHead(status, hdrs = {}) {
        statusCode = status;
        resHeaders = hdrs;
      },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({
          status: statusCode,
          headers: resHeaders,
          text,
          json: () => JSON.parse(text),
        });
      },
    };

    Promise.resolve(handleApiRequest(req, res, db)).catch(reject);
  });
}

test('HTTP API endpoints handle vehicles, voice config, assistant chat, EMI, and errors cleanly', async () => {
  const db = createDatabase(':memory:');
  seedDatabase(db);

  const healthRes = await invokeApi(db, { method: 'GET', url: '/api/health' });
  assert.equal(healthRes.status, 200);
  const health = healthRes.json();
  assert.equal(health.status, 'ok');
  assert.equal(health.vehicles, 11);

  // Search vehicles under 10L
  const vehRes = await invokeApi(db, { method: 'GET', url: '/api/vehicles?maxPrice=10' });
  assert.equal(vehRes.status, 200);
  const vehJson = vehRes.json();
  assert.ok(vehJson.vehicles.length > 0);
  assert.ok(vehJson.vehicles.every((v) => v.price_lakh <= 10));

  // Vehicle details & gallery
  const detRes = await invokeApi(db, { method: 'GET', url: '/api/vehicles/hyundai-creta' });
  assert.equal(detRes.status, 200);
  assert.equal(detRes.json().vehicle.name, 'Hyundai Creta');

  // Assistant chat voice-to-comparison
  const chatRes = await invokeApi(db, {
    method: 'POST',
    url: '/api/assistant/chat',
    headers: { 'content-type': 'application/json', 'x-session-id': 'api-test' },
    body: {
      message: 'Compare Hyundai Creta and Kia Seltos',
      pageContext: { currentPage: 'home' },
    },
  });
  assert.equal(chatRes.status, 200);
  const chat = chatRes.json();
  assert.equal(chat.uiDirectives[0].view, 'compare');

  // Empty chat message validation error
  const badChatRes = await invokeApi(db, {
    method: 'POST',
    url: '/api/assistant/chat',
    headers: { 'content-type': 'application/json' },
    body: { message: '   ' },
  });
  assert.equal(badChatRes.status, 400);

  // EMI calculation validation & success
  const emiRes = await invokeApi(db, {
    method: 'POST',
    url: '/api/emi/calculate',
    headers: { 'content-type': 'application/json' },
    body: { price_lakh: 11, down_payment_inr: 200000, years: 5, interest_rate: 9.5 },
  });
  assert.equal(emiRes.status, 200);
  assert.ok(emiRes.json().monthly_emi_inr > 0);

  const badEmi = await invokeApi(db, {
    method: 'POST',
    url: '/api/emi/calculate',
    headers: { 'content-type': 'application/json' },
    body: { price_inr: 500000, down_payment_inr: 700000 },
  });
  assert.equal(badEmi.status, 400);

  // Voice config never leaks secrets
  const cfgRes = await invokeApi(db, { method: 'GET', url: '/api/voice/config' });
  assert.equal(cfgRes.status, 200);
  const cfg = cfgRes.json();
  assert.ok(!cfgRes.text.includes('API_KEY'));
  assert.ok(cfg.supportedLanguages.some((l) => l.code === 'en-IN'));

  // Server TTS gracefully falls back when no paid key is configured
  const ttsRes = await invokeApi(db, {
    method: 'POST',
    url: '/api/voice/tts',
    headers: { 'content-type': 'application/json' },
    body: { text: 'Hello from AutoGenius' },
  });
  assert.equal(ttsRes.status, 200);
  assert.equal(ttsRes.json().useBrowserFallback, true);
});
