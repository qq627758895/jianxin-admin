// 简信 JianXin API + Admin 管理平台
// Render Web Service：Node 20 + Express，JSON 文件存储（data/db.json）。
// 首次启动若 db.json 不存在，会从 data/seed.json 复制一份初始数据。
const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
app.use(express.json({ limit: '2mb' }));

// ---- CORS（公开 API 允许官网跨域调用）----
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-API-Key');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// ---- 数据存储 ----
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_FILE = path.join(DATA_DIR, 'seed.json');

function emptyDb() {
  return { site: {}, settings: {}, platforms: [], releases: [], products: [], extras: [], pages: [], faqs: [], apiKeys: [], logs: [] };
}
function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (e) { console.error('读取 db.json 失败，使用种子数据:', e.message); }
  try {
    const seed = JSON.parse(fs.readFileSync(SEED_FILE, 'utf8'));
    const db = { ...emptyDb(), ...seed, apiKeys: seed.apiKeys || [], logs: seed.logs || [] };
    saveDb(db);
    console.log('db.json 不存在，已从 seed.json 初始化');
    return db;
  } catch (e) {
    console.error('读取 seed.json 失败，使用空库:', e.message);
    return emptyDb();
  }
}
function saveDb(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
}
let db = loadDb();

function sorted(list) {
  return [...(list || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || (a.id ?? 0) - (b.id ?? 0));
}
function published(list) {
  return sorted(list).filter((x) => x.status === 'published');
}
function nextId(list) {
  return (list || []).reduce((m, x) => Math.max(m, x.id || 0), 0) + 1;
}
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

// ---- API 调用日志（保留最近 200 条）----
function logApi(endpoint, status, keyPrefix) {
  db.logs.unshift({ time: new Date().toISOString(), endpoint, status, key: keyPrefix || null });
  if (db.logs.length > 200) db.logs.length = 200;
  saveDb(db);
}

// ---- 公开 API 的可选 API Key 校验 ----
function checkApiKey(req, res, next) {
  const key = req.header('X-API-Key');
  if (!key) { req.apiKeyPrefix = null; return next(); }
  const rec = (db.apiKeys || []).find((k) => k.hash === sha256(key) && k.status !== 'revoked');
  if (!rec) {
    logApi(req.path, 401, key.slice(0, 8));
    return res.status(401).json({ ok: false, error: 'invalid api key' });
  }
  rec.lastUsedAt = new Date().toISOString();
  req.apiKeyPrefix = rec.prefix;
  res.locals.keyPrefix = rec.prefix;
  next();
}
function apiOk(res, endpoint, data, statusCode) {
  logApi(endpoint, statusCode || 200, res.locals.keyPrefix);
  return res.status(statusCode || 200).json({ ok: true, data });
}
// 每个公开接口都记日志：用 res.locals 透传 key 前缀
app.use('/api', (req, res, next) => {
  res.locals.keyPrefix = req.apiKeyPrefix || null;
  next();
});

// ---- 公开 API ----
app.get('/api/health', (req, res) => {
  logApi('/api/health', 200, null);
  res.json({ ok: true, service: 'jianxin-admin', time: new Date().toISOString() });
});

app.get('/api/docs', (req, res) => {
  const docs = [
    { method: 'GET', path: '/api/health', desc: '服务健康检查' },
    { method: 'GET', path: '/api/site', desc: '站点信息（名称、口号、域名、客服邮箱）' },
    { method: 'GET', path: '/api/home', desc: '首页全量数据：site + platforms + headlines + extras + products' },
    { method: 'GET', path: '/api/platforms', desc: '已发布平台下载列表' },
    { method: 'GET', path: '/api/platforms/:key', desc: '单个平台下载详情（android/ios/harmony/windows/macos/linux/web）' },
    { method: 'GET', path: '/api/releases', desc: '已发布更新日志（最新在前）' },
    { method: 'GET', path: '/api/products', desc: '已发布生态产品列表（含各产品 page 页面文案）' },
    { method: 'GET', path: '/api/products/:id', desc: '单个生态产品（含 page 页面文案），id 为数字 1–20' },
    { method: 'GET', path: '/api/extras', desc: '已发布特色版本（手表版/车载版/输入法）' },
    { method: 'GET', path: '/api/pages/:key', desc: '单个内容页面（about/security/terms/rules/support/privacy）' },
    { method: 'GET', path: '/api/faqs', desc: '已发布常见问题' },
    { method: 'GET', path: '/api/docs', desc: '本接口文档' },
  ];
  logApi('/api/docs', 200, null);
  res.json({ ok: true, data: { endpoints: docs, auth: '公开读取接口可选 X-API-Key 请求头；提供无效 key 时返回 401。管理接口需 Bearer token。' } });
});

app.get('/api/site', checkApiKey, (req, res) => apiOk(res, '/api/site', db.site));
app.get('/api/platforms', checkApiKey, (req, res) => apiOk(res, '/api/platforms', { platforms: published(db.platforms) }));
app.get('/api/platforms/:key', checkApiKey, (req, res) => {
  const p = published(db.platforms).find((x) => x.key === req.params.key);
  if (!p) { logApi('/api/platforms/' + req.params.key, 404, null); return res.status(404).json({ ok: false, error: 'platform not found' }); }
  apiOk(res, '/api/platforms/' + req.params.key, p);
});
app.get('/api/releases', checkApiKey, (req, res) => apiOk(res, '/api/releases', { releases: published(db.releases) }));
app.get('/api/products', checkApiKey, (req, res) => apiOk(res, '/api/products', { products: published(db.products) }));
app.get('/api/products/:id', checkApiKey, (req, res) => {
  const p = published(db.products).find((x) => String(x.id) === req.params.id);
  if (!p) { logApi('/api/products/' + req.params.id, 404, null); return res.status(404).json({ ok: false, error: 'product not found' }); }
  apiOk(res, '/api/products/' + req.params.id, p);
});
app.get('/api/extras', checkApiKey, (req, res) => apiOk(res, '/api/extras', { extras: published(db.extras) }));
app.get('/api/pages/:key', checkApiKey, (req, res) => {
  const p = published(db.pages).find((x) => x.key === req.params.key);
  if (!p) { logApi('/api/pages/' + req.params.key, 404, null); return res.status(404).json({ ok: false, error: 'page not found' }); }
  apiOk(res, '/api/pages/' + req.params.key, p);
});
app.get('/api/faqs', checkApiKey, (req, res) => apiOk(res, '/api/faqs', { faqs: published(db.faqs) }));
app.get('/api/home', checkApiKey, (req, res) => {
  const rel = published(db.releases);
  const headlines = rel.slice(0, 3).map((r) => ({
    id: r.id, versionLabel: r.versionLabel, dateLabel: r.dateLabel,
    platformKey: r.platformKey, notes: r.notes, notesEn: r.notesEn,
  }));
  apiOk(res, '/api/home', {
    site: db.site,
    platforms: published(db.platforms),
    headlines,
    extras: published(db.extras),
    products: published(db.products),
  });
});

// ---- 管理后台鉴权 ----
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const tokens = new Map(); // token -> expiresAt (ms)
function newToken() {
  const t = crypto.randomBytes(24).toString('hex');
  tokens.set(t, Date.now() + 12 * 60 * 60 * 1000);
  return t;
}
function requireAuth(req, res, next) {
  const h = req.header('Authorization') || '';
  const t = h.replace(/^Bearer\s+/i, '');
  const exp = tokens.get(t);
  if (!t || !exp || exp < Date.now()) return res.status(401).json({ ok: false, error: 'unauthorized' });
  next();
}
app.post('/api/admin/login', (req, res) => {
  const pw = (req.body && req.body.password) || '';
  if (pw !== ADMIN_PASSWORD) return res.status(401).json({ ok: false, error: '密码错误' });
  const token = newToken();
  res.json({ ok: true, data: { token, expiresAt: new Date(tokens.get(token)).toISOString() } });
});

// ---- 站点设置 ----
app.get('/api/admin/settings', requireAuth, (req, res) => res.json({ ok: true, data: db.settings || {} }));
app.put('/api/admin/settings', requireAuth, (req, res) => {
  const body = req.body || {};
  db.settings = { ...(db.settings || {}), ...(body.settings || body) };
  // 设置改动同步到 site（官网读 site）
  db.site = {
    name: db.settings.site_name || db.site.name,
    nameEn: db.settings.site_name_en || db.site.nameEn,
    slogan: db.settings.slogan || db.site.slogan,
    sloganEn: db.settings.slogan_en || db.site.sloganEn,
    domain: db.settings.domain || db.site.domain,
    siteUrl: db.settings.site_url || db.site.siteUrl,
    webUrl: db.settings.web_url || db.site.webUrl,
    supportEmail: db.settings.support_email || db.site.supportEmail,
  };
  saveDb(db);
  res.json({ ok: true, data: db.settings });
});

// ---- API 密钥 ----
app.get('/api/admin/api-keys', requireAuth, (req, res) => {
  const list = (db.apiKeys || []).map(({ hash, ...rest }) => rest);
  res.json({ ok: true, data: list });
});
app.post('/api/admin/api-keys', requireAuth, (req, res) => {
  const full = 'jx_live_' + crypto.randomBytes(16).toString('hex');
  const rec = {
    id: nextId(db.apiKeys || []), name: (req.body && req.body.name) || '默认密钥',
    prefix: full.slice(0, 12), hash: sha256(full),
    status: 'active', createdAt: new Date().toISOString(), lastUsedAt: null,
  };
  db.apiKeys = db.apiKeys || [];
  db.apiKeys.push(rec);
  saveDb(db);
  res.status(201).json({ ok: true, data: { ...rec, hash: undefined, key: full, note: '完整密钥只显示一次，请立即复制保存' } });
});
app.delete('/api/admin/api-keys/:id', requireAuth, (req, res) => {
  db.apiKeys = (db.apiKeys || []).filter((k) => String(k.id) !== req.params.id);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});

// ---- 调用日志 ----
app.get('/api/admin/logs', requireAuth, (req, res) => {
  const limit = Math.min(parseInt(req.query.limit || '100', 10) || 100, 200);
  res.json({ ok: true, data: db.logs.slice(0, limit) });
});
app.post('/api/admin/logs/clear', requireAuth, (req, res) => {
  db.logs = [];
  saveDb(db);
  res.json({ ok: true, data: { cleared: true } });
});

// ---- 管理后台通用 CRUD ----
const COLLECTIONS = ['platforms', 'releases', 'products', 'extras', 'pages', 'faqs'];
function coll(name) {
  if (!COLLECTIONS.includes(name)) return null;
  return db[name];
}
app.get('/api/admin/dashboard', requireAuth, (req, res) => {
  const counts = {};
  for (const c of COLLECTIONS) {
    counts[c] = { total: db[c].length, published: db[c].filter((x) => x.status === 'published').length };
  }
  // 14 天调用序列
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    const key = d.toISOString().slice(0, 10);
    days.push({ date: key, count: db.logs.filter((l) => (l.time || '').slice(0, 10) === key).length });
  }
  const top = {};
  for (const l of db.logs) top[l.endpoint] = (top[l.endpoint] || 0) + 1;
  const topEndpoints = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([endpoint, count]) => ({ endpoint, count }));
  res.json({ ok: true, data: { counts, totalCalls: db.logs.length, dailySeries: days, topEndpoints, recentCalls: db.logs.slice(0, 20) } });
});

app.get('/api/admin/:collection', requireAuth, (req, res) => {
  const list = coll(req.params.collection);
  if (!list) return res.status(404).json({ ok: false, error: 'unknown collection' });
  res.json({ ok: true, data: sorted(list) });
});
app.post('/api/admin/:collection', requireAuth, (req, res) => {
  const list = coll(req.params.collection);
  if (!list) return res.status(404).json({ ok: false, error: 'unknown collection' });
  const item = { ...req.body, id: nextId(list) };
  if (!item.status) item.status = 'published';
  if (item.sortOrder == null) item.sortOrder = list.length;
  list.push(item);
  saveDb(db);
  res.status(201).json({ ok: true, data: item });
});
app.put('/api/admin/:collection/:id', requireAuth, (req, res) => {
  const list = coll(req.params.collection);
  if (!list) return res.status(404).json({ ok: false, error: 'unknown collection' });
  const item = list.find((x) => String(x.id) === req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'not found' });
  Object.assign(item, req.body, { id: item.id });
  saveDb(db);
  res.json({ ok: true, data: item });
});
app.delete('/api/admin/:collection/:id', requireAuth, (req, res) => {
  const list = coll(req.params.collection);
  if (!list) return res.status(404).json({ ok: false, error: 'unknown collection' });
  const i = list.findIndex((x) => String(x.id) === req.params.id);
  if (i < 0) return res.status(404).json({ ok: false, error: 'not found' });
  list.splice(i, 1);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});
app.post('/api/admin/:collection/:id/move', requireAuth, (req, res) => {
  const list = coll(req.params.collection);
  if (!list) return res.status(404).json({ ok: false, error: 'unknown collection' });
  const arr = sorted(list);
  const i = arr.findIndex((x) => String(x.id) === req.params.id);
  if (i < 0) return res.status(404).json({ ok: false, error: 'not found' });
  const j = req.body.direction === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= arr.length) return res.json({ ok: true, data: { moved: false } });
  const a = arr[i].sortOrder ?? i, b = arr[j].sortOrder ?? j;
  arr[i].sortOrder = b; arr[j].sortOrder = a;
  saveDb(db);
  res.json({ ok: true, data: { moved: true } });
});

// ---- 页面 ----
app.get('/', (req, res) => {
  res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>简信 JianXin API</title><style>body{font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:60px auto;padding:0 20px;color:#222}h1{color:#07c160}a{color:#07c160}code{background:#f2f2f2;padding:2px 6px;border-radius:4px}</style></head><body><h1>简信 JianXin API</h1><p>简信（jianim.com）公开 API 与管理后台服务。官网：<a href="https://jianxin.onrender.com/">jianxin.onrender.com</a></p><ul><li><a href="/api/docs">接口文档 /api/docs</a></li><li><a href="/api/health">健康检查 /api/health</a></li><li><a href="/api/home">首页数据 /api/home</a></li><li><a href="/admin">管理后台 /admin</a></li></ul><p>管理后台：<a href="/admin">/admin</a>（密码在 Render 环境变量 ADMIN_PASSWORD 中设置）。</p></body></html>`);
});
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`jianxin-admin listening on ${PORT}`));
