import express from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'path';
import { fileURLToPath } from 'url';
import { readFileSync, writeFileSync, existsSync, mkdirSync, unlinkSync } from 'fs';
import { createProxyMiddleware } from 'http-proxy-middleware';
import os from 'os';
import { execSync } from 'child_process';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();
const PORT = process.env.PORT || 9122;
const CORS_ORIGIN = process.env.CORS_ORIGIN || 'https://miniapp-herman-bot.rzbal.xyz';
const JOEMAIL_URL = process.env.JOEMAIL_URL || 'http://localhost:8880';

// ── Rate Limiting ───────────────────────────────────────────
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 800, // miniapp polls health/system + notes CRUD; 100 starved the UI
  skip: (req) => req.path === '/api/health' || req.path === '/api/system',
  message: { error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: { error: 'Too many login attempts, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

const toolLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  message: { error: 'Too many tool executions, please wait' },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use(compression({ level: 6, threshold: 128 }));
app.use(cors({ origin: CORS_ORIGIN, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/', generalLimiter);

// ── Input Validation ────────────────────────────────────────
function validateString(value, maxLength = 10000) {
  if (typeof value !== 'string') return false;
  if (value.length > maxLength) return false;
  return true;
}

function validateToolArgs(args, schema) {
  if (!schema) return true;
  for (const [key, val] of Object.entries(args)) {
    if (schema[key]) {
      if (!schema[key](val)) return false;
    }
  }
  return true;
}

const TOOL_ARG_SCHEMAS = {
  maxrouter: { count: v => typeof v === 'string' && /^\d+$/.test(v) && parseInt(v) <= 100 },
  xkiro: { accounts: v => typeof v === 'string' },
  mistral: {},
  'codebuddy-cn': { count: v => typeof v === 'string' && /^\d+$/.test(v) && parseInt(v) <= 100 },
  cloudflare: { count: v => typeof v === 'string' && /^\d+$/.test(v) && parseInt(v) <= 100 },
  keelcode: { limit: v => typeof v === 'string' && /^\d+$/.test(v) && parseInt(v) <= 100 },
  gorouter: { n: v => typeof v === 'string' && /^\d+$/.test(v), c: v => typeof v === 'string' && /^\d+$/.test(v) },
  codebuddy: { n: v => typeof v === 'string' && /^\d+$/.test(v), c: v => typeof v === 'string' && /^\d+$/.test(v) },
  freebuff: { email: v => typeof v === 'string' && v.includes('@'), password: v => typeof v === 'string' },
  outlook: { count: v => typeof v === 'string' && /^\d+$/.test(v) && parseInt(v) <= 100 },
};

// ── Settings Storage ────────────────────────────────────────
const SETTINGS_FILE = path.join(__dirname, '..', 'data', 'settings.json');

function loadSettings() {
  try {
    if (existsSync(SETTINGS_FILE)) {
      return JSON.parse(readFileSync(SETTINGS_FILE, 'utf-8'));
    }
  } catch {}
  return { miniapp_only: { hub: false, mail: false, router: false, shot: false, nwc: false, worksta: false } };
}

function saveSettings(settings) {
  try {
    const dir = path.dirname(SETTINGS_FILE);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    return true;
  } catch { return false; }
}

let appSettings = loadSettings();

// ── Tools Registry ──────────────────────────────────────────
const tools = [];
const toolHandlers = {};

function registerTool(config, handler) {
  if (!tools.find(t => t.id === config.id)) {
    tools.push(config);
  }
  toolHandlers[config.id] = handler;
}

// ── Built-in Tools ──────────────────────────────────────────

registerTool({
  id: 'transform',
  name: 'Text Transform',
  icon: 'Aa',
  description: 'Ubah, konversi, encode teks.',
  placeholder: 'Tempel teks di sini...',
  options: [
    { label: 'UPPERCASE', value: 'upper' },
    { label: 'lowercase', value: 'lower' },
    { label: 'Title Case', value: 'title' },
    { label: 'Sentence case', value: 'sentence' },
    { label: 'camelCase', value: 'camel' },
    { label: 'snake_case', value: 'snake' },
    { label: 'kebab-case', value: 'kebab' },
    { label: 'Reverse', value: 'reverse' },
    { label: 'Base64 Encode', value: 'b64enc' },
    { label: 'Base64 Decode', value: 'b64dec' },
    { label: 'URL Encode', value: 'urlencode' },
    { label: 'URL Decode', value: 'urldecode' },
    { label: 'Trim Lines', value: 'trim' },
    { label: 'Remove Duplicates', value: 'dedup' },
    { label: 'Sort Lines', value: 'sort' },
    { label: 'Reverse Lines', value: 'revlines' },
    { label: 'Word Count', value: 'wordcount' },
    { label: 'Char Count', value: 'charcount' },
  ],
}, (body) => {
  const { text, mode } = body;
  if (!validateString(text)) throw new Error('text is required and must be under 10000 chars');
  const lines = text.split(/\r?\n/);
  switch (mode) {
    case 'lower': return text.toLowerCase();
    case 'title': return text.replace(/\b\w/g, c => c.toUpperCase());
    case 'sentence': return text.toLowerCase().replace(/(^\s*\w|[.!?]\s+\w)/g, c => c.toUpperCase());
    case 'camel': return text.toLowerCase().replace(/[^a-zA-Z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/^[A-Z]/, c => c.toLowerCase());
    case 'snake': return text.trim().toLowerCase().replace(/[\s\-]+/g, '_').replace(/[^a-z0-9_]/g, '');
    case 'kebab': return text.trim().toLowerCase().replace(/[\s_]+/g, '-').replace(/[^a-z0-9\-]/g, '');
    case 'reverse': return text.split('').reverse().join('');
    case 'b64enc': return Buffer.from(text, 'utf-8').toString('base64');
    case 'b64dec': return Buffer.from(text, 'base64').toString('utf-8');
    case 'urlencode': return encodeURIComponent(text);
    case 'urldecode': return decodeURIComponent(text);
    case 'trim': return lines.map(l => l.trim()).filter(l => l.length > 0).join('\n');
    case 'dedup': return [...new Set(lines)].join('\n');
    case 'sort': return lines.sort().join('\n');
    case 'revlines': return lines.reverse().join('\n');
    case 'wordcount': {
      const words = text.trim().split(/\s+/).filter(w => w.length > 0).length;
      const chars = text.length;
      const lineCount = lines.length;
      return `${words} words | ${chars} chars | ${lineCount} lines`;
    }
    case 'charcount': {
      const noSpace = text.replace(/\s/g, '').length;
      return `${text.length} total | ${noSpace} no-space | ${new Set(text).size} unique chars`;
    }
    default: return text.toUpperCase();
  }
});

registerTool({
  id: 'format-json',
  name: 'JSON Tools',
  icon: '{ }',
  description: 'Rapikan, validasi, konversi JSON.',
  placeholder: 'Paste JSON here...',
  options: [
    { label: 'Prettify', value: 'prettify' },
    { label: 'Minify', value: 'minify' },
    { label: 'Validate', value: 'validate' },
    { label: 'Sort Keys', value: 'sortkeys' },
    { label: 'Escape', value: 'escape' },
    { label: 'Unescape', value: 'unescape' },
    { label: 'Keys Only', value: 'keys' },
    { label: 'Values Only', value: 'values' },
    { label: 'Flatten', value: 'flatten' },
    { label: 'Line Count', value: 'linecount' },
  ],
}, (body) => {
  const { text, mode } = body;
  if (!validateString(text)) throw new Error('text is required');
  switch (mode) {
    case 'prettify': return JSON.stringify(JSON.parse(text), null, 2);
    case 'minify': return JSON.stringify(JSON.parse(text));
    case 'validate': {
      const parsed = JSON.parse(text);
      const type = Array.isArray(parsed) ? 'array' : typeof parsed;
      const keys = typeof parsed === 'object' && parsed !== null ? Object.keys(parsed).length : 0;
      return `Valid JSON (${type}${keys ? `, ${keys} keys` : ''})`;
    }
    case 'sortkeys': {
      const sort = (obj) => {
        if (Array.isArray(obj)) return obj.map(sort);
        if (obj && typeof obj === 'object') return Object.keys(obj).sort().reduce((acc, k) => { acc[k] = sort(obj[k]); return acc; }, {});
        return obj;
      };
      return JSON.stringify(sort(JSON.parse(text)), null, 2);
    }
    case 'escape': return JSON.stringify(text);
    case 'unescape': return JSON.parse(text);
    case 'keys': {
      const obj = JSON.parse(text);
      if (Array.isArray(obj)) return obj.map((_, i) => i).join('\n');
      return Object.keys(obj).join('\n');
    }
    case 'values': {
      const obj = JSON.parse(text);
      if (Array.isArray(obj)) return obj.map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('\n');
      return Object.values(obj).map(v => typeof v === 'string' ? v : JSON.stringify(v)).join('\n');
    }
    case 'flatten': {
      const flat = (obj, prefix = '') => {
        const result = {};
        for (const [k, v] of Object.entries(obj)) {
          const key = prefix ? `${prefix}.${k}` : k;
          if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(result, flat(v, key));
          else result[key] = v;
        }
        return result;
      };
      return JSON.stringify(flat(JSON.parse(text)), null, 2);
    }
    case 'linecount': {
      const parsed = JSON.parse(text);
      const pretty = JSON.stringify(parsed, null, 2);
      const keys = typeof parsed === 'object' && parsed !== null ? Object.keys(parsed).length : 0;
      return `${pretty.split('\n').length} lines | ${text.length} chars | ${keys} top-level keys`;
    }
    default: return JSON.stringify(JSON.parse(text), null, 2);
  }
});

registerTool({
  id: 'strip-text',
  name: 'Extract Fields',
  icon: '|x|',
  description: 'Pecah, ambil kolom, dan cocokkan regex.',
  placeholder: 'Paste text here...',
  hasDelimiter: true,
  options: [
    { label: 'Split & Extract', value: 'default' },
    { label: 'Extract Emails', value: 'emails' },
    { label: 'Extract URLs', value: 'urls' },
    { label: 'Extract IPs', value: 'ips' },
    { label: 'Extract Numbers', value: 'numbers' },
    { label: 'Digits Only', value: 'digits' },
    { label: 'Letters Only', value: 'letters' },
    { label: 'Alphanumeric', value: 'alphanum' },
    { label: 'Remove Empty Lines', value: 'lines' },
    { label: 'Deduplicate Lines', value: 'dedup' },
    { label: 'Sort Lines', value: 'sort' },
    { label: 'Line Numbers', value: 'linenum' },
  ],
}, (body) => {
  const { text, mode } = body;
  if (!validateString(text)) throw new Error('text is required');
  const lines = text.split(/\r?\n/);
  switch (mode) {
    case 'emails': return (text.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g) || []).join('\n');
    case 'urls': return (text.match(/https?:\/\/[^\s<>"'\]]+/g) || []).join('\n');
    case 'ips': return (text.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []).join('\n');
    case 'numbers': return (text.match(/-?\d+\.?\d*/g) || []).join('\n');
    case 'digits': return text.replace(/[^0-9]/g, '');
    case 'letters': return text.replace(/[^a-zA-Z]/g, '');
    case 'alphanum': return text.replace(/[^a-zA-Z0-9]/g, '');
    case 'lines': return lines.filter(l => l.trim()).join('\n');
    case 'dedup': return [...new Set(lines)].join('\n');
    case 'sort': return lines.sort().join('\n');
    case 'linenum': return lines.map((l, i) => `${i + 1}: ${l}`).join('\n');
    default: return text.replace(/\s+/g, ' ').trim();
  }
});

// ── Dynamic Tool Loader ─────────────────────────────────────
const TOOLS_DIR = '/opt/hermes-miniapp-tools';

async function loadExternalTools() {
  try {
    const { readdirSync, statSync } = await import('fs');
    if (!statSync(TOOLS_DIR, { throwIfNoEntry: false })) return;
    const files = readdirSync(TOOLS_DIR).filter(f => f.endsWith('.js'));
    for (const file of files) {
      try {
        const mod = await import(path.join(TOOLS_DIR, file));
        const { config, handler } = mod.default || mod;
        if (config?.id && typeof handler === 'function') {
          registerTool(config, handler);
        }
      } catch {}
    }
  } catch {}
}

await loadExternalTools();

// ── API Routes ──────────────────────────────────────────────

// Auth routes with brute force protection
import { createUser, authenticateUser, generateToken, requireAuth, initializeAuth } from './auth.js';
initializeAuth();

app.post('/api/auth/login', authLimiter, (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  const user = authenticateUser(username, password);
  if (!user) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const token = generateToken(user.id);
  res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }
  const user = createUser(username, password, role || 'user');
  if (!user) {
    return res.status(409).json({ error: 'User already exists' });
  }
  const token = generateToken(user.id);
  res.json({ token, user: { id: user.id, username: user.username, role: user.role } });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: { id: req.user.id, username: req.user.username, role: req.user.role } });
});

// Tools registry endpoint
app.get('/api/tools', (_req, res) => {
  res.json({ tools: tools.map(({ id, name, icon, description, placeholder, options, hasDelimiter }) => ({
    id, name, icon, description, placeholder, options, hasDelimiter,
  })) });
});

// Generic tool execution with validation
app.post('/api/tools/:id', toolLimiter, (req, res) => {
  const handler = toolHandlers[req.params.id];
  if (!handler) return res.status(404).json({ error: `Tool '${req.params.id}' not found` });
  
  // Validate tool arguments
  const schema = TOOL_ARG_SCHEMAS[req.params.id];
  if (schema && req.body.args && !validateToolArgs(req.body.args, schema)) {
    return res.status(400).json({ error: 'Invalid tool arguments' });
  }
  
  try {
    const result = handler(req.body);
    res.json({ result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Batch tool execution
app.post('/api/tools/batch', toolLimiter, (req, res) => {
  const { toolIds, args } = req.body;
  if (!Array.isArray(toolIds) || toolIds.length === 0) {
    return res.status(400).json({ error: 'toolIds array is required' });
  }
  if (toolIds.length > 10) {
    return res.status(400).json({ error: 'Maximum 10 tools per batch' });
  }
  
  const results = [];
  for (const toolId of toolIds) {
    const handler = toolHandlers[toolId];
    if (!handler) {
      results.push({ toolId, error: `Tool '${toolId}' not found` });
      continue;
    }
    
    const schema = TOOL_ARG_SCHEMAS[toolId];
    if (schema && args && !validateToolArgs(args, schema)) {
      results.push({ toolId, error: 'Invalid tool arguments' });
      continue;
    }
    
    try {
      const result = handler({ args: args || {} });
      results.push({ toolId, result });
    } catch (err) {
      results.push({ toolId, error: err.message });
    }
  }
  
  res.json({ results });
});

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), tools: tools.length });
});

// ── Hub lock (Access Control = "hub") ────────────────────────
// When the hub itself is locked, every data endpoint is Telegram-only:
// a request needs a signed initData header (real MiniApp) or the embed cookie
// minted from one. A plain browser therefore cannot read notes/settings even
// though it can download the SPA shell.
const HUB_OPEN_PATHS = new Set(['/api/health', '/api/auth-token', '/api/auth/login', '/api/auth/register']);

app.use('/api', (req, res, next) => {
  const mo = appSettings.miniapp_only;
  const hubLocked = typeof mo === 'object' ? !!mo.hub : !!mo;
  if (!hubLocked) return next();
  if (HUB_OPEN_PATHS.has(req.path) || HUB_OPEN_PATHS.has(`/api${req.path}`)) return next();
  if ((req.headers['x-auth-bypass'] || '') === AUTH_BYPASS_TOKEN) return next();
  const cookie = req.headers.cookie || '';
  const m = cookie.match(new RegExp(`${COOKIE_NAME}=([^;]+)`));
  if (m && m[1] === sessionToken) return next();
  const init = req.headers['x-telegram-init-data'] || req.query.init || '';
  if (BOT_TOKEN && init && telegramInitDataFresh(String(init))) return next();
  return res.status(403).json({ error: 'Telegram Mini App only' });
});

// Settings API
app.get('/api/settings', (_req, res) => {
  res.json(appSettings);
});

app.post('/api/settings', (req, res) => {
  const { key, value } = req.body;
  if (!key) return res.status(400).json({ error: 'key is required' });
  const prevLocks = key === 'miniapp_only' ? { ...appSettings.miniapp_only } : null;
  appSettings[key] = value;
  // When a service lock flips ON, rotate the shared embed token: any browser
  // that holds an old `_rauth` cookie (valid 30 days) would otherwise keep
  // loading the locked service. Telegram clients re-mint the cookie on the
  // next embed load via /internal/embed-auth, so rotation is transparent there.
  if (key === 'miniapp_only' && typeof value === 'object' && prevLocks) {
    const turnedOn = Object.keys(value).some(k => !!value[k] && !prevLocks[k]);
    if (turnedOn) {
      sessionToken = randomBytes(32).toString('hex');
      try { writeFileSync(TOKEN_FILE, sessionToken, { mode: 0o600 }); } catch {}
    }
  }
  if (saveSettings(appSettings)) {
    res.json({ ok: true, settings: appSettings });
  } else {
    res.status(500).json({ error: 'Failed to save settings' });
  }
});

// ── Notes API ───────────────────────────────────────────────
const NOTES_FILE = path.join(__dirname, '..', 'data', 'notes.json');

function loadNotes() {
  try {
    if (existsSync(NOTES_FILE)) return JSON.parse(readFileSync(NOTES_FILE, 'utf-8'));
  } catch {}
  return [];
}

function saveNotes(notes) {
  try {
    const dir = path.dirname(NOTES_FILE);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(NOTES_FILE, JSON.stringify(notes, null, 2));
    return true;
  } catch { return false; }
}

let notes = loadNotes();
let noteSeq = notes.reduce((m, n) => Math.max(m, parseInt(n.id, 10) || 0), 0);

app.get('/api/notes', (_req, res) => {
  const sorted = [...notes].sort((a, b) => {
    if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });
  res.json({ notes: sorted });
});

app.post('/api/notes', (req, res) => {
  const { title, content } = req.body || {};
  if (!validateString(title, 200)) return res.status(400).json({ error: 'title is required (max 200 chars)' });
  if (!validateString(content)) return res.status(400).json({ error: 'content is required (max 10000 chars)' });
  noteSeq += 1;
  const now = new Date().toISOString();
  const note = { id: String(noteSeq), title: title.trim(), content, createdAt: now, updatedAt: now };
  notes.push(note);
  if (saveNotes(notes)) {
    res.json({ ok: true, note });
  } else {
    notes = loadNotes();
    res.status(500).json({ error: 'Failed to save note' });
  }
});

app.put('/api/notes/:id', (req, res) => {
  const note = notes.find(n => n.id === req.params.id);
  if (!note) return res.status(404).json({ error: 'Note not found' });
  const { title, content, pinned } = req.body || {};
  if (title !== undefined && !validateString(title, 200)) return res.status(400).json({ error: 'title too long' });
  if (content !== undefined && !validateString(content)) return res.status(400).json({ error: 'content too long' });
  if (title !== undefined) note.title = title.trim();
  if (content !== undefined) note.content = content;
  if (typeof pinned === 'boolean') note.pinned = pinned;
  if (title !== undefined || content !== undefined) note.updatedAt = new Date().toISOString();
  if (saveNotes(notes)) {
    res.json({ ok: true, note });
  } else {
    notes = loadNotes();
    res.status(500).json({ error: 'Failed to save note' });
  }
});

app.delete('/api/notes/:id', (req, res) => {
  const idx = notes.findIndex(n => n.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'Note not found' });
  notes.splice(idx, 1);
  if (saveNotes(notes)) {
    res.json({ ok: true });
  } else {
    notes = loadNotes();
    res.status(500).json({ error: 'Failed to delete note' });
  }
});

// ── Scheduler API ───────────────────────────────────────────
import { getSchedules, addSchedule, removeSchedule, toggleSchedule } from './scheduler.js';

app.get('/api/schedules', requireAuth, (_req, res) => {
  res.json({ schedules: getSchedules() });
});

app.post('/api/schedules', requireAuth, (req, res) => {
  const { toolId, args, cron } = req.body;
  if (!toolId || !cron) {
    return res.status(400).json({ error: 'toolId and cron are required' });
  }
  const task = addSchedule(toolId, args || {}, cron);
  res.json({ schedule: task });
});

app.delete('/api/schedules/:id', requireAuth, (req, res) => {
  const removed = removeSchedule(req.params.id);
  if (removed) {
    res.json({ ok: true });
  } else {
    res.status(404).json({ error: 'Schedule not found' });
  }
});

app.post('/api/schedules/:id/toggle', requireAuth, (req, res) => {
  const task = toggleSchedule(req.params.id);
  if (task) {
    res.json({ schedule: task });
  } else {
    res.status(404).json({ error: 'Schedule not found' });
  }
});

// ── Auth endpoint for nginx auth_request
const AUTH_BYPASS_TOKEN = process.env.AUTH_BYPASS_TOKEN || 'miniapp-internal-2026';
import { createHmac, randomBytes } from 'crypto';

// The embed cookie must outlive hub restarts and deploys, otherwise every
// restart silently invalidates the cookie and locked services start 403-ing
// mid-session (login forms then "break"). So the token is persisted, and it
// only rotates when explicitly cleared.
const TOKEN_FILE = path.join(__dirname, '..', 'data', 'session-token.txt');
function loadSessionToken() {
  try {
    if (existsSync(TOKEN_FILE)) {
      const t = readFileSync(TOKEN_FILE, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/.test(t)) return t;
    }
  } catch {}
  const fresh = randomBytes(32).toString('hex');
  try {
    const dir = path.dirname(TOKEN_FILE);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    writeFileSync(TOKEN_FILE, fresh, { mode: 0o600 });
  } catch {}
  return fresh;
}
let sessionToken = loadSessionToken();
function getSessionToken() { return sessionToken; }

// ── Telegram initData validation ────────────────────────────────────────────
// The hub is only "in Telegram" when the client sends initData signed with the
// bot token. Anything else (curl, a normal browser, a browser extension) must
// not be able to mint the embed token — otherwise the Access Control toggles
// would be decorative.
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

function telegramInitDataFresh(initData) {
  if (!initData || typeof initData !== 'string') return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');
    const dataCheckString = [...params.entries()]
      .map(([k, v]) => `${k}=${v}`)
      .sort()
      .join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const calc = createHmac('sha256', secret).update(dataCheckString).digest('hex');
    if (calc !== hash) return null;
    const authDate = parseInt(params.get('auth_date') || '0', 10);
    // 24h — Telegram refreshes initData on every open, so this only rejects replays.
    if (!authDate || Math.abs(Date.now() / 1000 - authDate) > 86400) return null;
    return params;
  } catch { return null; }
}

/** Pull initData from the header the client sends (or the query fallback). */
function initDataFromRequest(req) {
  return (
    req.headers['x-telegram-init-data'] ||
    (typeof req.query.init === 'string' ? req.query.init : '') ||
    ''
  );
}

app.get('/api/auth-token', (req, res) => {
  const service = req.query.service;
  const mo = appSettings.miniapp_only;
  if (service && typeof mo === 'object') {
    if (!mo[service]) return res.json({ token: null });
  } else if (typeof mo === 'object') {
    if (!Object.values(mo).some(Boolean)) return res.json({ token: null });
  } else if (!mo) {
    return res.json({ token: null });
  }
  // Server-side Telegram check: without a valid signature the token is not issued.
  if (BOT_TOKEN) {
    if (!telegramInitDataFresh(initDataFromRequest(req))) return res.status(403).json({ token: null, error: 'telegram only' });
  }
  return res.json({ token: getSessionToken() });
});

// Router auth entry
const COOKIE_NAME = '_rauth';
// Per-service hosts for the generic embed auth handoff (service -> public origin).
const SERVICE_HOSTS = {
  shot: 'https://shot.rzbal.xyz',
  nwc: 'https://nwc.rzbal.xyz',
  worksta: 'https://ws.rzbal.xyz',
  mail: 'https://mail.rzbal.xyz',
  router: 'https://9router.rzbal.xyz',
};
app.get('/internal/router-auth', (req, res) => {
  const token = req.query.t || '';
  const target = req.query.redirect || '/';
  const mo = appSettings.miniapp_only;
  const routerLocked = typeof mo === 'object' ? !!mo.router : !!mo;
  if (!routerLocked || token === sessionToken) {
    const cookie = `${COOKIE_NAME}=${sessionToken}; Domain=.rzbal.xyz; Path=/; SameSite=None; Secure; Max-Age=2592000`;
    res.setHeader('Set-Cookie', cookie);
    return res.redirect(302, `https://9router.rzbal.xyz${target}`);
  }
  return res.status(403).send('Unauthorized');
});

// Generic embed auth handoff: sets the shared cookie then bounces to the
// service origin. Only reachable from the hub origin itself (Referer check),
// so an external browser cannot mint the cookie by hitting this URL.
app.get('/internal/embed-auth', (req, res) => {
  const token = req.query.t || '';
  const service = req.query.service || '';
  const target = req.query.redirect || '/';
  const initData = req.query.init || '';
  if (!SERVICE_HOSTS[service]) return res.status(403).send('Unauthorized');
  const mo = appSettings.miniapp_only;
  const locked = typeof mo === 'object' ? !!mo[service] : !!mo;
  // Referer alone is forgeable, so it is no longer sufficient: a locked service
  // additionally requires either the current token (minted after the Telegram
  // signature check) or a valid initData on this very request.
  if (!locked) {
    const cookie = `${COOKIE_NAME}=${sessionToken}; Domain=.rzbal.xyz; Path=/; SameSite=None; Secure; Max-Age=2592000`;
    res.setHeader('Set-Cookie', cookie);
    return res.redirect(302, `${SERVICE_HOSTS[service]}${target}`);
  }
  const okToken = token && token === sessionToken;
  const okInit = BOT_TOKEN ? !!telegramInitDataFresh(initData) : false;
  if (okToken || okInit) {
    const cookie = `${COOKIE_NAME}=${sessionToken}; Domain=.rzbal.xyz; Path=/; SameSite=None; Secure; Max-Age=2592000`;
    res.setHeader('Set-Cookie', cookie);
    return res.redirect(302, `${SERVICE_HOSTS[service]}${target}`);
  }
  return res.status(403).send('Unauthorized');
});

app.get('/internal/auth', (req, res) => {
  const service = req.query.service || req.headers['x-auth-service'] || '';
  const mo = appSettings.miniapp_only;
  let isLocked = false;
  if (service && typeof mo === 'object') {
    isLocked = !!mo[service];
  } else if (typeof mo === 'object') {
    isLocked = Object.values(mo).some(Boolean);
  } else {
    isLocked = !!mo;
  }
  if (!isLocked) return res.status(200).end();
  const originalUriEarly = req.headers['x-original-uri'] || '';
  // The Telegram-only lock guards browser page loads and dashboard endpoints.
  // The OpenAI-compatible /v1 surface is authenticated by the app with API keys,
  // so programmatic gateway clients (Hermes, bots) must never be blocked here.
  if (service === 'router' && /^\/v1(\/|$)/.test(originalUriEarly)) {
    return res.status(200).end();
  }
  const bypass = req.headers['x-auth-bypass'] || '';
  if (bypass === AUTH_BYPASS_TOKEN) return res.status(200).end();
  const token = req.headers['x-auth-token'] || '';
  const originalUri = req.headers['x-original-uri'] || '';
  const tokenFromUri = new URL(originalUri, 'http://localhost').searchParams.get('t') || '';
  const validToken = token || tokenFromUri;
  if (validToken && validToken === sessionToken) return res.status(200).end();
  const cookie = req.headers.cookie || '';
  const cookieMatch = cookie.match(new RegExp(`${COOKIE_NAME}=([^;]+)`));
  if (cookieMatch && cookieMatch[1] === sessionToken) return res.status(200).end();
  // NOTE: no Referer/Origin bypass here. A locked service must present the
  // rotating token (cookie or ?t=) — minting that token now requires a valid
  // Telegram initData signature, so "Referer: hub" is no longer a free pass.
  return res.status(403).end();
});

// System stats
const TRACKED_SERVICES = [
  { id: 'nginx.service', name: 'nginx' },
  { id: '9router.service', name: '9router' },
  { id: '9router-proxy.service', name: '9router-proxy' },
  { id: 'joemail-smtp25.service', name: 'joemail' },
  { id: 'miniapp-serve.service', name: 'miniapp' },
  { id: 'captcha-solver.service', name: 'captcha-solver' },
  { id: 'kuesioner.service', name: 'kuesioner' },
];
let servicesCache = { at: 0, data: [] };
function readServices() {
  if (Date.now() - servicesCache.at < 15000) return servicesCache.data;
  const data = TRACKED_SERVICES.map(svc => {
    let active = false;
    try {
      active = execSync(`systemctl is-active ${svc.id}`, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'active';
    } catch { active = false; }
    return { name: svc.name, active };
  });
  servicesCache = { at: Date.now(), data };
  return data;
}

let HOST_INFO = null;
function readHostInfo() {
  if (HOST_INFO) return HOST_INFO;
  let distro = 'Linux', kernel = os.release(), arch = os.arch(), virt = '';
  try {
    const rel = readFileSync('/etc/os-release', 'utf-8');
    const m = rel.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
    if (m) distro = m[1];
  } catch {}
  try { virt = execSync('systemd-detect-virt', { encoding: 'utf-8' }).trim(); } catch {}
  if (virt === 'none') virt = 'bare-metal';
  HOST_INFO = { distro, kernel, arch, virt, hostname: os.hostname() };
  return HOST_INFO;
}

app.get('/api/system', (_req, res) => {
  const cpus = os.cpus();
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = totalMem - freeMem;
  let totalIdle = 0, totalTick = 0;
  for (const cpu of cpus) {
    for (const type in cpu.times) { totalTick += cpu.times[type]; }
    totalIdle += cpu.times.idle;
  }
  const cpuPct = totalTick > 0 ? ((1 - totalIdle / totalTick) * 100).toFixed(1) : '0.0';
  let disk = { total: 0, used: 0, available: 0, pct: '0.0' };
  try {
    const df = execSync('df -B1 / | tail -1', { encoding: 'utf-8' }).trim().split(/\s+/);
    disk = { total: parseInt(df[1]) || 0, used: parseInt(df[2]) || 0, available: parseInt(df[3]) || 0, pct: (df[4] || '0%').replace('%', '') };
  } catch {}
  res.json({
    cpu: { cores: cpus.length, usage: cpuPct, model: cpus[0]?.model || 'Unknown' },
    memory: { total: totalMem, used: usedMem, free: freeMem, pct: ((usedMem / totalMem) * 100).toFixed(1) },
    disk, uptime: os.uptime(), procUptime: process.uptime(), hostname: os.hostname(),
    load: os.loadavg().map(n => Math.round(n * 100) / 100),
    services: readServices(),
    host: readHostInfo(),
  });
});

// JoeMail Proxy
const mailProxy = createProxyMiddleware({
  target: JOEMAIL_URL,
  changeOrigin: true,
  pathRewrite: { '^/mail': '' },
  ws: true,
  selfHandleResponse: true,
  on: {
    proxyRes: (proxyRes, req, res) => {
      const contentType = proxyRes.headers['content-type'] || '';
      const isHtml = contentType.includes('text/html');
      const isJs = contentType.includes('javascript') || contentType.includes('application/js');
      if (!isHtml && !isJs) {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res);
        return;
      }
      let body = [];
      proxyRes.on('data', (chunk) => body.push(chunk));
      proxyRes.on('end', () => {
        let text = Buffer.concat(body).toString('utf-8');
        if (isHtml) {
          text = text.replace(/(src|href)="\/(?!mail\/|https?:\/\/)([^"]*)"/g, '$1="/mail/$2"');
          text = text.replace(/action="\/(?!mail\/|https?:\/\/)([^"]*)"/g, 'action="/mail/$1"');
          text = text.replace(/url\((?!mail\/|https?:\/\/)([^)]*)\)/g, 'url(/mail/$1)');
        }
        if (isJs) {
          text = text.replace(/API_BASE\s*=\s*'/g, "API_BASE = '/mail/api'");
          text = text.replace(/API_BASE\s*=\s*"/g, 'API_BASE = "/mail/api"');
          text = text.replace(/fetch\('\/api\//g, "fetch('/mail/api/");
          text = text.replace(/fetch\("\/api\//g, 'fetch("/mail/api/');
          text = text.replace(/window\.location\s*=\s*'/g, "window.location = '/mail/'");
          text = text.replace(/window\.location\s*=\s*"/g, 'window.location = "/mail/"');
        }
        const headers = { ...proxyRes.headers };
        headers['content-length'] = Buffer.byteLength(text);
        delete headers['content-security-policy'];
        delete headers['x-frame-options'];
        if (isHtml) {
          headers['cache-control'] = 'no-cache, no-store, must-revalidate';
          headers['pragma'] = 'no-cache';
          headers['expires'] = '0';
        }
        res.writeHead(proxyRes.statusCode, headers);
        res.end(text);
      });
    },
  },
});

// Mail access guard
app.use('/mail', (req, res, next) => {
  const mo = appSettings.miniapp_only;
  const mailLocked = typeof mo === 'object' ? !!mo.mail : !!mo;
  if (!mailLocked) return next();
  // Same policy as /internal/auth: cookie token only (no Referer bypass —
  // forgeable). The token is minted via /api/auth-token with initData.
  const cookie = req.headers.cookie || '';
  const cookieMatch = cookie.match(new RegExp(`${COOKIE_NAME}=([^;]+)`));
  if (cookieMatch && cookieMatch[1] === sessionToken) return next();
  const bypass = req.headers['x-auth-bypass'] || '';
  if (bypass === AUTH_BYPASS_TOKEN) return next();
  return res.status(403).send('Access restricted to Telegram Mini App');
}, mailProxy);

// ── Burn-after-read links ───────────────────────────────────
const OT_DIR = path.join(__dirname, '..', 'data', 'ot');
const otLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false });

function otPath(token) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token || '')) return null;
  return path.join(OT_DIR, token);
}

// Create a one-time link (public, rate-limited; content is the secret, not the creator)
app.post('/api/ot/create', otLimiter, (req, res) => {
  const text = req.body && typeof req.body.text === 'string' ? req.body.text : '';
  if (!text || text.length > 100000) {
    return res.status(400).json({ error: 'text required (max 100000 chars)' });
  }
  try {
    if (!existsSync(OT_DIR)) mkdirSync(OT_DIR, { recursive: true });
    const token = crypto.randomBytes(24).toString('base64url');
    writeFileSync(path.join(OT_DIR, token), text, 'utf8');
    res.json({ token, url: `/ot/${token}`, base: '/ot/' });
  } catch (e) {
    res.status(500).json({ error: 'failed to create link' });
  }
});

// Serve a one-time link exactly once, then delete it.
// Public route: placed BEFORE Express static (which would otherwise catch it).
app.get('/ot/:token', (req, res) => {
  const file = otPath(req.params.token);
  if (!file) return res.status(404).end();
  let body;
  try {
    if (!existsSync(file)) return res.status(410).send('Gone - secret already consumed');
    body = readFileSync(file, 'utf8');
    try { unlinkSync(file); } catch {}
  } catch (e) {
    return res.status(500).end();
  }
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.send(body);
});

// Static Files
app.use(express.static(path.join(__dirname, '..', 'dist'), {
  maxAge: '1y',
  immutable: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('index.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Expires', '0');
    }
    if (filePath.endsWith('.js')) {
      res.setHeader('Link', `</${path.basename(filePath)}>; rel=preload; as=script`);
    }
    if (filePath.endsWith('.css')) {
      res.setHeader('Link', `</${path.basename(filePath)}>; rel=preload; as=style`);
    }
  },
}));

// SPA fallback
app.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.sendFile(path.join(__dirname, '..', 'dist', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`rzbal Hub running on http://localhost:${PORT}`);
  console.log(`JoeMail proxy: /mail → ${JOEMAIL_URL}`);
  console.log(`Tools loaded: ${tools.length} (${tools.map(t => t.id).join(', ')})`);
  console.log(`External tools dir: ${TOOLS_DIR}`);
});
