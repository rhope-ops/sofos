// Generated from worker/src/index.js by scripts/publish_pages.py — do not edit by hand.
/**
 * Sofos same-origin Cloudflare Worker for anonymous aggregate item telemetry.
 * Records daily first-try item outcome counters into D1 with zero PII, zero cookies,
 * zero IP/header logging, and constant-time bearer auth on /v1/export.
 */

const ITEM_ID_RE = /^[LT][0-9]{5}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MODES = new Set(['quiz', 'exam', 'adaptive']);
const PICKS = new Set(['A', 'B', 'C', 'D']);
const MAX_EVENTS = 90;
const MAX_BODY_BYTES = 32768;
const DEFAULT_ORIGIN = 'https://sofos.pages.dev';

const UPSERT_SQL = `
INSERT INTO item_daily_stats (
  day_utc, item_id,
  quiz_n, quiz_score_bp, quiz_assisted_n,
  exam_n, exam_score_bp, cat_n, cat_score_bp,
  pick_a, pick_b, pick_c, pick_d,
  part_miss_0, part_miss_1, part_miss_2, part_miss_3, part_miss_4, part_miss_5,
  tb_0, tb_1, tb_2, tb_3
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT(day_utc, item_id) DO UPDATE SET
  quiz_n = quiz_n + excluded.quiz_n,
  quiz_score_bp = quiz_score_bp + excluded.quiz_score_bp,
  quiz_assisted_n = quiz_assisted_n + excluded.quiz_assisted_n,
  exam_n = exam_n + excluded.exam_n,
  exam_score_bp = exam_score_bp + excluded.exam_score_bp,
  cat_n = cat_n + excluded.cat_n,
  cat_score_bp = cat_score_bp + excluded.cat_score_bp,
  pick_a = pick_a + excluded.pick_a,
  pick_b = pick_b + excluded.pick_b,
  pick_c = pick_c + excluded.pick_c,
  pick_d = pick_d + excluded.pick_d,
  part_miss_0 = part_miss_0 + excluded.part_miss_0,
  part_miss_1 = part_miss_1 + excluded.part_miss_1,
  part_miss_2 = part_miss_2 + excluded.part_miss_2,
  part_miss_3 = part_miss_3 + excluded.part_miss_3,
  part_miss_4 = part_miss_4 + excluded.part_miss_4,
  part_miss_5 = part_miss_5 + excluded.part_miss_5,
  tb_0 = tb_0 + excluded.tb_0,
  tb_1 = tb_1 + excluded.tb_1,
  tb_2 = tb_2 + excluded.tb_2,
  tb_3 = tb_3 + excluded.tb_3
`.trim();

/** Create a JSON HTTP response with no-store cache headers. */
function jsonResponse(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

/** Check whether an origin string is an allowed production or local dev origin. */
export function isAllowedOrigin(request, env) {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  const raw = (env && env.ALLOWED_ORIGINS) || DEFAULT_ORIGIN;
  const allowed = raw.split(',').map((s) => s.trim()).filter(Boolean);
  if (allowed.includes(origin)) return true;
  const allowLocal = env && String(env.ALLOW_LOCALHOST || '') === '1';
  if (allowLocal && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    return true;
  }
  return false;
}

/** Parse optional MANIFEST_IDS env binding into a Set of allowed item IDs. */
export function parseAllowlist(env) {
  const raw = env && env.MANIFEST_IDS;
  if (!raw) return null;
  if (raw instanceof Set) return raw;
  if (Array.isArray(raw)) return new Set(raw);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('[')) {
      return new Set(JSON.parse(trimmed));
    }
    return new Set(trimmed.split(/[\s,]+/).filter(Boolean));
  }
  return null;
}

/** Constant-time string comparison for bearer tokens. */
export function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ba.length, bb.length, 1);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i += 1) {
    const va = i < ba.length ? ba[i] : 0;
    const vb = i < bb.length ? bb[i] : 0;
    diff |= va ^ vb;
  }
  return diff === 0 && ba.length > 0;
}

/** Validate a single telemetry event object and update the seen-ID set. */
export function validateEvent(ev, seen, allowlist, mode = null) {
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return 'invalid event object';
  if (typeof ev.id !== 'string' || !ITEM_ID_RE.test(ev.id)) return 'invalid item id';
  if (allowlist && !allowlist.has(ev.id)) return 'unknown item id';
  if (seen.has(ev.id)) return 'duplicate item id in batch';
  seen.add(ev.id);
  if (!Number.isInteger(ev.score_bp) || ev.score_bp < 0 || ev.score_bp > 10000) {
    return 'invalid score_bp';
  }
  if (typeof ev.assisted !== 'boolean') return 'invalid assisted flag';
  if (mode && mode !== 'quiz' && ev.assisted === true) {
    return 'assisted only allowed in quiz mode';
  }
  if (ev.pick !== null && (typeof ev.pick !== 'string' || !PICKS.has(ev.pick))) {
    return 'invalid pick';
  }
  if (!Number.isInteger(ev.miss_mask) || ev.miss_mask < 0 || ev.miss_mask > 63) {
    return 'invalid miss_mask';
  }
  if (!Number.isInteger(ev.tb) || ev.tb < 0 || ev.tb > 3) return 'invalid tb';
  return null;
}

/** Validate the full POST /v1/batch JSON payload. */
export function validatePayload(payload, allowlist) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'invalid payload';
  }
  if (payload.v !== 1) return 'unsupported version';
  if (typeof payload.mode !== 'string' || !MODES.has(payload.mode)) {
    return 'invalid mode';
  }
  if (!Array.isArray(payload.events)) return 'events must be an array';
  if (payload.events.length < 1 || payload.events.length > MAX_EVENTS) {
    return 'events length out of range';
  }
  const seen = new Set();
  for (const ev of payload.events) {
    const err = validateEvent(ev, seen, allowlist, payload.mode);
    if (err) return err;
  }
  return null;
}

/** Convert one validated event into its ordered D1 upsert bind parameter array. */
export function eventToBindValues(dayUtc, mode, ev) {
  const isAssistedQuiz = mode === 'quiz' && ev.assisted;
  const quizN = mode === 'quiz' && !ev.assisted ? 1 : 0;
  const quizBp = quizN ? ev.score_bp : 0;
  const quizAssistedN = isAssistedQuiz ? 1 : 0;
  const examN = mode === 'exam' ? 1 : 0;
  const examBp = examN ? ev.score_bp : 0;
  const catN = mode === 'adaptive' ? 1 : 0;
  const catBp = catN ? ev.score_bp : 0;
  const active = !isAssistedQuiz;
  const pickA = active && ev.pick === 'A' ? 1 : 0;
  const pickB = active && ev.pick === 'B' ? 1 : 0;
  const pickC = active && ev.pick === 'C' ? 1 : 0;
  const pickD = active && ev.pick === 'D' ? 1 : 0;
  const pm = [0, 1, 2, 3, 4, 5].map((b) => (active ? (ev.miss_mask >> b) & 1 : 0));
  const tb = [0, 1, 2, 3].map((t) => (active && ev.tb === t ? 1 : 0));
  return [
    dayUtc, ev.id,
    quizN, quizBp, quizAssistedN,
    examN, examBp, catN, catBp,
    pickA, pickB, pickC, pickD,
    ...pm, ...tb,
  ];
}

/** Check whether the request Content-Type is text/plain or application/json. */
function hasAllowedContentType(request) {
  const raw = (request.headers.get('content-type') || '').toLowerCase();
  const base = raw.split(';')[0].trim();
  return base === 'text/plain' || base === 'application/json';
}

const DEFAULT_EXPORT_LIMIT = 5000;
const MAX_EXPORT_LIMIT = 10000;

/** Return true only when live /v1/batch D1 writes are explicitly enabled via env flag (D-7A). */
export function isBatchEnabled(env) {
  return Boolean(env && String(env.TELEMETRY_BATCH_ENABLED || '') === '1');
}

/** Check whether the D1 database binding is present and usable. */
function hasDatabaseBinding(env) {
  return Boolean(env && env.DB && typeof env.DB.prepare === 'function' && typeof env.DB.batch === 'function');
}

/** Handle POST /v1/batch by enforcing Origin, D-7A pause flag, DB guard, validation, and D1 upserts. */
async function handleBatch(request, env) {
  if (!isAllowedOrigin(request, env)) return jsonResponse({ error: 'forbidden origin' }, 403);
  if (!isBatchEnabled(env)) {
    return jsonResponse({ status: 'paused', message: 'telemetry writes disabled' }, 503);
  }
  if (!hasDatabaseBinding(env)) {
    return jsonResponse({ error: 'database unavailable' }, 503);
  }
  if (!hasAllowedContentType(request)) return jsonResponse({ error: 'unsupported media type' }, 415);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) {
    return jsonResponse({ error: 'payload too large' }, 413);
  }
  let payload;
  try {
    payload = JSON.parse(text);
  } catch {
    return jsonResponse({ error: 'malformed json' }, 400);
  }
  const allowlist = parseAllowlist(env);
  const err = validatePayload(payload, allowlist);
  if (err) return jsonResponse({ error: err }, 400);
  const dayUtc = new Date().toISOString().slice(0, 10);
  const stmts = payload.events.map((ev) =>
    env.DB.prepare(UPSERT_SQL).bind(...eventToBindValues(dayUtc, payload.mode, ev)),
  );
  await env.DB.batch(stmts);
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

/** Parse optional non-negative integer query param with bounds. */
function parseBoundedInt(raw, fallback, min, max) {
  if (raw === null || raw === '') return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return num;
}

/** Handle GET /v1/export with constant-time bearer auth, DB guard, ?since filter, and pagination. */
async function handleExport(request, env) {
  const expected = env && typeof env.EXPORT_TOKEN === 'string' ? env.EXPORT_TOKEN : '';
  const auth = request.headers.get('authorization') || '';
  const prefix = 'Bearer ';
  const provided = auth.startsWith(prefix) ? auth.slice(prefix.length) : '';
  if (!expected || !timingSafeEqualStr(provided, expected)) {
    return jsonResponse({ error: 'unauthorized' }, 401);
  }
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    return jsonResponse({ error: 'database unavailable' }, 503);
  }
  const url = new URL(request.url);
  const since = url.searchParams.get('since');
  if (since !== null && !DAY_RE.test(since)) {
    return jsonResponse({ error: 'invalid since date' }, 400);
  }
  const limit = parseBoundedInt(url.searchParams.get('limit'), DEFAULT_EXPORT_LIMIT, 1, MAX_EXPORT_LIMIT);
  const offset = parseBoundedInt(url.searchParams.get('offset'), 0, 0, 10000000);
  if (limit === null || offset === null) {
    return jsonResponse({ error: 'invalid pagination parameters' }, 400);
  }
  const fetchLimit = limit + 1;
  const stmt = since
    ? env.DB.prepare(
      'SELECT * FROM item_daily_stats WHERE day_utc >= ? ORDER BY day_utc ASC, item_id ASC LIMIT ? OFFSET ?',
    ).bind(since, fetchLimit, offset)
    : env.DB.prepare(
      'SELECT * FROM item_daily_stats ORDER BY day_utc ASC, item_id ASC LIMIT ? OFFSET ?',
    ).bind(fetchLimit, offset);
  const result = await stmt.all();
  const allRows = result.results || [];
  const hasMore = allRows.length > limit;
  const rows = hasMore ? allRows.slice(0, limit) : allRows;
  return jsonResponse({ rows, limit, offset, hasMore }, 200);
}

const worker = {
  /** Route incoming HTTP requests for /v1/batch and /v1/export. */
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/batch' && request.method === 'POST') {
      return handleBatch(request, env);
    }
    if (url.pathname === '/v1/export' && request.method === 'GET') {
      return handleExport(request, env);
    }
    return jsonResponse({ error: 'not found' }, 404);
  },
};

export default worker;

/** Cloudflare Pages Functions handler for same-origin /v1/* telemetry routes. */
export async function onRequest(context) {
  return worker.fetch(context.request, context.env);
}
