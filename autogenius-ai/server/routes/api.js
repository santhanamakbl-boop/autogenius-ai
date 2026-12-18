import { URL } from 'node:url';
import { runConsultantTurn } from '../ai/claudeConsultant.js';
import { ACTION_SCHEMAS, executeValidatedAction } from '../services/actions.js';
import {
  calculateEmi,
  compareVehicles,
  getOrCreatePreferences,
  getSavedVehicles,
  getVehicleByIdentifier,
  listVehicles,
  markImageStatus,
  scoreVehicles,
  toggleSavedVehicle,
  updatePreferences,
} from '../services/vehicleService.js';

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 1024 * 1024) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return req.body.trim() ? JSON.parse(req.body) : {};
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function getSessionId(req, url, body = {}) {
  const raw =
    req.headers['x-session-id'] ||
    url.searchParams.get('sessionId') ||
    body.sessionId ||
    'default-session';
  return String(raw).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'default-session';
}

export async function handleApiRequest(req, res, db) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const method = req.method || 'GET';

  try {
    if (method === 'GET' && pathname === '/api/health') {
      const vehicles = db.prepare('SELECT COUNT(*) AS count FROM vehicles').get().count;
      const verifiedImages = db
        .prepare("SELECT COUNT(*) AS count FROM vehicle_images WHERE verification_status = 'verified'")
        .get().count;
      return sendJson(res, 200, {
        status: 'ok',
        vehicles,
        verifiedImages,
        claudeConfigured: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
        ttsProvider: process.env.TTS_PROVIDER || 'browser',
      });
    }

    if (method === 'GET' && pathname === '/api/vehicles') {
      const maxP = url.searchParams.get('maxPrice');
      const minP = url.searchParams.get('minPrice');
      const minS = url.searchParams.get('minSeats');
      const vehicles = listVehicles(db, {
        q: url.searchParams.get('q') || undefined,
        body_type: url.searchParams.get('body') || undefined,
        fuel_type: url.searchParams.get('fuel') || undefined,
        max_price: maxP !== null && maxP !== '' ? Number(maxP) : undefined,
        min_price: minP !== null && minP !== '' ? Number(minP) : undefined,
        min_seats: minS !== null && minS !== '' ? Number(minS) : undefined,
        tag: url.searchParams.get('tag') || undefined,
      });
      return sendJson(res, 200, { vehicles });
    }

    const imgStatusMatch = pathname.match(/^\/api\/vehicles\/([^/]+)\/images\/(\d+)\/status$/);
    if (method === 'POST' && imgStatusMatch) {
      const body = await readJsonBody(req);
      const status = body.status === 'broken' ? 'broken' : body.status === 'unavailable' ? 'unavailable' : 'verified';
      const updated = markImageStatus(db, Number(imgStatusMatch[2]), status);
      return sendJson(res, updated ? 200 : 404, { ok: updated, status });
    }

    const vehicleMatch = pathname.match(/^\/api\/vehicles\/([^/]+)$/);
    if (method === 'GET' && vehicleMatch) {
      const vehicle = getVehicleByIdentifier(db, decodeURIComponent(vehicleMatch[1]));
      if (!vehicle) return sendJson(res, 404, { error: 'Vehicle not found' });
      return sendJson(res, 200, { vehicle });
    }

    if (method === 'POST' && pathname === '/api/finder/score') {
      const body = await readJsonBody(req);
      const sessionId = getSessionId(req, url, body);
      const prefs = body.preferences
        ? updatePreferences(db, sessionId, body.preferences)
        : getOrCreatePreferences(db, sessionId);
      const weights = body.weights || prefs.weights;
      const ranked = scoreVehicles(listVehicles(db), prefs, weights);
      return sendJson(res, 200, { preferences: prefs, results: ranked });
    }

    if (method === 'GET' && pathname === '/api/compare') {
      const listParam = url.searchParams.get('vehicles') || '';
      const identifiers = listParam
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const comparison = compareVehicles(db, identifiers);
      return sendJson(res, 200, comparison);
    }

    if (method === 'POST' && pathname === '/api/emi/calculate') {
      const body = await readJsonBody(req);
      const result = calculateEmi(body);
      if (result.error) return sendJson(res, 400, result);
      return sendJson(res, 200, result);
    }

    if (method === 'GET' && pathname === '/api/preferences') {
      const sessionId = getSessionId(req, url);
      return sendJson(res, 200, { preferences: getOrCreatePreferences(db, sessionId) });
    }

    if (method === 'PUT' && pathname === '/api/preferences') {
      const body = await readJsonBody(req);
      const sessionId = getSessionId(req, url, body);
      const preferences = updatePreferences(db, sessionId, body);
      return sendJson(res, 200, { preferences });
    }

    if (method === 'GET' && pathname === '/api/saved') {
      const sessionId = getSessionId(req, url);
      return sendJson(res, 200, { saved: getSavedVehicles(db, sessionId) });
    }

    if (method === 'POST' && pathname === '/api/saved') {
      const body = await readJsonBody(req);
      const sessionId = getSessionId(req, url, body);
      const resSave = toggleSavedVehicle(db, sessionId, body.vehicle_name || body.slug, body.saved ?? null);
      if (resSave.error) return sendJson(res, 404, resSave);
      return sendJson(res, 200, resSave);
    }

    if (method === 'GET' && pathname === '/api/assistant/history') {
      const sessionId = getSessionId(req, url);
      const rows = db
        .prepare(
          'SELECT id, role, content, actions_json, page_context_json, provider, created_at FROM conversation_messages WHERE session_id = ? ORDER BY id ASC'
        )
        .all(sessionId)
        .map((r) => ({
          id: r.id,
          role: r.role,
          content: r.content,
          actions: JSON.parse(r.actions_json || '[]'),
          pageContext: JSON.parse(r.page_context_json || '{}'),
          provider: r.provider,
          created_at: r.created_at,
        }));
      return sendJson(res, 200, { messages: rows });
    }

    if (method === 'DELETE' && pathname === '/api/assistant/history') {
      const sessionId = getSessionId(req, url);
      db.prepare('DELETE FROM conversation_messages WHERE session_id = ?').run(sessionId);
      return sendJson(res, 200, { cleared: true });
    }

    if (method === 'POST' && pathname === '/api/assistant/action') {
      const body = await readJsonBody(req);
      const sessionId = getSessionId(req, url, body);
      const result = executeValidatedAction(db, sessionId, body.action, body.input || {});
      return sendJson(res, result.ok ? 200 : 400, result);
    }

    if (method === 'POST' && pathname === '/api/assistant/chat') {
      const body = await readJsonBody(req);
      const sessionId = getSessionId(req, url, body);
      const message = String(body.message || '').trim();
      if (!message) {
        return sendJson(res, 400, { error: 'Message is required' });
      }
      const pageContext = body.pageContext && typeof body.pageContext === 'object' ? body.pageContext : {};

      const history = db
        .prepare('SELECT role, content FROM conversation_messages WHERE session_id = ? ORDER BY id ASC LIMIT 30')
        .all(sessionId);

      db.prepare(
        'INSERT INTO conversation_messages (session_id, role, content, page_context_json) VALUES (?, ?, ?, ?)'
      ).run(sessionId, 'user', message, JSON.stringify(pageContext));

      const turn = await runConsultantTurn({
        db,
        sessionId,
        message,
        pageContext,
        history,
      });

      db.prepare(
        'INSERT INTO conversation_messages (session_id, role, content, actions_json, page_context_json, provider) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        sessionId,
        'assistant',
        turn.reply,
        JSON.stringify(turn.actions || []),
        JSON.stringify(pageContext),
        turn.provider
      );

      return sendJson(res, 200, {
        reply: turn.reply,
        actions: turn.actions,
        uiDirectives: turn.uiDirectives,
        provider: turn.provider,
        fallbackReason: turn.fallbackReason || null,
        preferences: getOrCreatePreferences(db, sessionId),
      });
    }

    if (method === 'GET' && pathname === '/api/voice/config') {
      const hasElevenLabs = Boolean(process.env.ELEVENLABS_API_KEY?.trim());
      const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());
      return sendJson(res, 200, {
        aiProvider: process.env.ANTHROPIC_API_KEY?.trim() ? 'claude-api' : 'local-grounded',
        serverTtsAvailable: hasElevenLabs || hasOpenAI,
        serverTtsProvider: hasElevenLabs ? 'elevenlabs' : hasOpenAI ? 'openai' : 'browser',
        serverSttAvailable: hasOpenAI,
        supportedLanguages: [
          { code: 'en-IN', label: 'English (India)', status: 'active' },
          { code: 'en-US', label: 'English (Global)', status: 'active' },
          { code: 'hi-IN', label: 'Hindi (हिन्दी)', status: 'planned' },
          { code: 'te-IN', label: 'Telugu (తెలుగు)', status: 'planned' },
          { code: 'kn-IN', label: 'Kannada (ಕನ್ನಡ)', status: 'planned' },
        ],
        availableActions: ACTION_SCHEMAS.map((a) => a.name),
      });
    }

    if (method === 'POST' && pathname === '/api/voice/tts') {
      const body = await readJsonBody(req);
      const text = String(body.text || '').trim().slice(0, 1500);
      if (!text) return sendJson(res, 400, { error: 'text is required' });

      const elevenKey = process.env.ELEVENLABS_API_KEY?.trim();
      const openAiKey = process.env.OPENAI_API_KEY?.trim();
      const preferredProvider = process.env.TTS_PROVIDER || 'browser';

      if ((preferredProvider === 'elevenlabs' || elevenKey) && elevenKey) {
        const voiceId = body.voiceId || process.env.ELEVENLABS_VOICE_ID || 'EXAVITQu4vr4xnSDxMaL';
        const resp = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
          method: 'POST',
          headers: {
            'xi-api-key': elevenKey,
            'content-type': 'application/json',
            accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text,
            model_id: 'eleven_multilingual_v2',
          }),
        });
        if (!resp.ok) {
          return sendJson(res, 502, {
            error: `ElevenLabs TTS failed (${resp.status})`,
            useBrowserFallback: true,
          });
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
        return res.end(buf);
      }

      if ((preferredProvider === 'openai' || openAiKey) && openAiKey) {
        const resp = await fetch('https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {
            authorization: `Bearer ${openAiKey}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({
            model: 'gpt-4o-mini-tts',
            voice: body.voiceId || process.env.OPENAI_TTS_VOICE || 'alloy',
            input: text,
            speed: Math.max(0.5, Math.min(2.0, Number(body.rate || 1.0))),
          }),
        });
        if (!resp.ok) {
          return sendJson(res, 502, {
            error: `OpenAI TTS failed (${resp.status})`,
            useBrowserFallback: true,
          });
        }
        const buf = Buffer.from(await resp.arrayBuffer());
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'cache-control': 'no-store' });
        return res.end(buf);
      }

      return sendJson(res, 200, {
        provider: 'browser',
        useBrowserFallback: true,
        message: 'No paid server TTS credentials configured; using browser Web Speech synthesis.',
      });
    }

    if (method === 'POST' && pathname === '/api/voice/transcribe') {
      const openAiKey = process.env.OPENAI_API_KEY?.trim();
      if (!openAiKey) {
        return sendJson(res, 501, {
          error: 'Server speech recognition provider is not configured (set OPENAI_API_KEY on server). Use browser Web Speech API.',
        });
      }
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      if (!body.audioBase64) {
        return sendJson(res, 400, { error: 'audioBase64 is required' });
      }
      const audioBuf = Buffer.from(body.audioBase64, 'base64');
      const form = new FormData();
      form.append('file', new Blob([audioBuf], { type: body.mimeType || 'audio/webm' }), 'speech.webm');
      form.append('model', process.env.OPENAI_STT_MODEL || 'whisper-1');
      if (body.language) form.append('language', String(body.language).split('-')[0]);

      const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: { authorization: `Bearer ${openAiKey}` },
        body: form,
      });
      if (!resp.ok) {
        return sendJson(res, 502, { error: `STT provider returned ${resp.status}` });
      }
      const data = await resp.json();
      return sendJson(res, 200, { transcript: data.text || '', provider: 'openai-whisper' });
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${pathname}` });
  } catch (error) {
    return sendJson(res, 500, { error: error.message || 'Internal server error' });
  }
}
