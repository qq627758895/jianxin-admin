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
  return { site: {}, settings: {}, platforms: [], releases: [], products: [], extras: [], pages: [], faqs: [], apiKeys: [], logs: [],
           adAccounts: [], adCampaigns: [], adPlacements: [], adTransactions: [] };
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
    { method: 'POST', path: '/api/ads/register', desc: '广告账户注册（广告主/流量主共用）' },
    { method: 'POST', path: '/api/ads/login', desc: '广告账户登录，返回 Bearer token' },
    { method: 'POST', path: '/api/ads/certification', desc: '提交企业认证（广告主投放前置条件）' },
    { method: 'GET', path: '/api/ads/campaigns', desc: '我的广告计划（需广告账户 token）' },
    { method: 'POST', path: '/api/ads/campaigns', desc: '新建广告计划（待平台审核）' },
    { method: 'GET', path: '/api/ads/placements', desc: '我的广告位（流量主，需广告账户 token）' },
    { method: 'POST', path: '/api/ads/placements', desc: '新建广告位（待平台审核）' },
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

// ---- 广告系统（广告主 + 流量主）----
// 账户体系与官网内容管理相互独立；广告计划/广告位需平台审核后投放。
// 投放数据由模型生成（按版位 CPM/CTR、日预算、定向宽度计算），
// 账户可用余额 = 累计充值 - 累计消耗；流量主可提现收益 = 累计分成 - 累计提现。
const AD_PLACEMENTS = {
  moments:     { label: '朋友圈', cpm: 30, ctr: 0.012 },
  mp:          { label: '公众号', cpm: 20, ctr: 0.008 },
  miniprogram: { label: '小程序', cpm: 15, ctr: 0.015 },
  channels:    { label: '视频号', cpm: 25, ctr: 0.009 },
  search:      { label: '搜一搜', cpm: 18, ctr: 0.020 },
  minigame:    { label: '小游戏', cpm: 12, ctr: 0.018 },
};
const PUB_TYPES = {
  banner:       { label: '横幅广告', base: 8000, ecpm: 6 },
  interstitial: { label: '插屏广告', base: 3000, ecpm: 18 },
  rewarded:     { label: '激励视频', base: 1500, ecpm: 45 },
  native:       { label: '原生广告', base: 5000, ecpm: 10 },
  splash:       { label: '开屏广告', base: 2000, ecpm: 35 },
};
const AD_OBJECTIVES = { brand: '品牌推广', conversion: '效果转化', leads: '线索收集', app: '应用推广' };
const AD_REGIONS = ['北京', '上海', '广州', '深圳', '杭州', '成都', '武汉', '西安', '南京', '重庆', '天津', '苏州', '长沙', '郑州', '青岛', '其他地区'];
const AD_INTERESTS = ['电商购物', '游戏', '教育培训', '金融理财', '汽车', '房产家居', '旅游出行', '餐饮美食', '健康养生', '数码科技', '时尚美妆', '母婴亲子'];
const PUB_CATEGORIES = ['资讯阅读', '工具效率', '游戏娱乐', '电商零售', '教育学习', '生活服务', '社交社区', '影音娱乐', '其他'];
const AD_INDUSTRIES = ['电商零售', '游戏', '教育培训', '金融', '汽车', '房产家居', '旅游出行', '餐饮美食', '健康医疗', '数码科技', '时尚美妆', '母婴亲子', '本地生活', '其他'];

db.adAccounts = db.adAccounts || [];
db.adCampaigns = db.adCampaigns || [];
db.adPlacements = db.adPlacements || [];
db.adTransactions = db.adTransactions || [];

function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
function dateStr(d) { return d.toISOString().slice(0, 10); }
function todayStr() { return dateStr(new Date()); }
function addDays(ds, n) {
  const d = new Date(ds + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return dateStr(d);
}
function seededRand(seedStr) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) { h ^= seedStr.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
}

// 广告计划单日投放数据（模型）
function campaignDay(c, ds) {
  const zero = { date: ds, impressions: 0, clicks: 0, spend: 0 };
  if (c.status !== 'active' && c.status !== 'paused') return zero;
  if (ds > todayStr()) return zero;
  if (c.startDate && c.startDate > todayStr()) return zero;
  if (c.endDate && ds > c.endDate) return zero;
  if (c.status === 'paused' && c.pausedSince && ds >= c.pausedSince) return zero;
  const p = AD_PLACEMENTS[c.placement] || AD_PLACEMENTS.moments;
  const dailyBudget = Number(c.dailyBudget) || 0;
  if (dailyBudget <= 0) return zero;
  const t = c.targeting || {};
  let reach = 1;
  if (t.gender && t.gender !== 'all') reach *= 0.55;
  if (t.ageMin || t.ageMax) reach *= 0.7;
  if (Array.isArray(t.regions) && t.regions.length) reach *= Math.min(1, 0.25 + t.regions.length * 0.15);
  if (Array.isArray(t.interests) && t.interests.length) reach *= Math.min(1, 0.3 + t.interests.length * 0.12);
  const r1 = seededRand('c' + c.id + ds + 'a');
  const r2 = seededRand('c' + c.id + ds + 'b');
  const spendRatio = Math.min(1, (0.55 + 0.45 * r1) * (0.5 + 0.5 * reach) + 0.25);
  const spend = round2(dailyBudget * spendRatio);
  const impressions = Math.round(spend / p.cpm * 1000 * (0.9 + 0.2 * r2));
  const clicks = Math.round(impressions * p.ctr * (0.8 + 0.4 * r1));
  return { date: ds, impressions, clicks, spend };
}
function campaignStats(c, days) {
  const today = todayStr();
  const totalBudget = Number(c.totalBudget) || 0;
  let cum = 0;
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = addDays(today, -i);
    const d = campaignDay(c, ds);
    if (totalBudget > 0) {
      const remain = totalBudget - cum;
      if (remain <= 0) { out.push({ date: ds, impressions: 0, clicks: 0, spend: 0 }); continue; }
      if (d.spend > remain) {
        const ratio = remain / d.spend;
        d.spend = round2(remain);
        d.impressions = Math.round(d.impressions * ratio);
        d.clicks = Math.round(d.clicks * ratio);
      }
    }
    cum += d.spend;
    out.push(d);
  }
  const totals = out.reduce((a, d) => ({
    impressions: a.impressions + d.impressions,
    clicks: a.clicks + d.clicks,
    spend: round2(a.spend + d.spend),
  }), { impressions: 0, clicks: 0, spend: 0 });
  totals.ctr = totals.impressions ? round2(totals.clicks / totals.impressions * 100) : 0;
  totals.cpc = totals.clicks ? round2(totals.spend / totals.clicks) : 0;
  totals.cpm = totals.impressions ? round2(totals.spend / totals.impressions * 1000) : 0;
  return { daily: out, totals };
}
function campaignLifetimeSpend(c) {
  // 累计消耗按近 14 天投放计算，与广告主概览的消耗窗口对齐
  return campaignStats(c, 14).totals.spend;
}

// 流量主广告位单日收益（模型，分成比例 70%）
function placementDay(pl, ds) {
  const zero = { date: ds, impressions: 0, clicks: 0, revenue: 0 };
  if (pl.status !== 'active' && pl.status !== 'paused') return zero;
  if (ds > todayStr()) return zero;
  if (pl.status === 'paused' && pl.pausedSince && ds >= pl.pausedSince) return zero;
  const t = PUB_TYPES[pl.type] || PUB_TYPES.banner;
  const r1 = seededRand('p' + pl.id + ds + 'a');
  const r2 = seededRand('p' + pl.id + ds + 'b');
  const dow = new Date(ds + 'T00:00:00Z').getUTCDay();
  const weekend = (dow === 0 || dow === 6) ? 1.25 : 1;
  const impressions = Math.round(t.base * (0.7 + 0.6 * r1) * weekend);
  const clicks = Math.round(impressions * 0.01 * (0.8 + 0.4 * r2));
  const revenue = round2(impressions / 1000 * t.ecpm * 0.7);
  return { date: ds, impressions, clicks, revenue };
}
function placementStats(pl, days) {
  const today = todayStr();
  const out = [];
  for (let i = days - 1; i >= 0; i--) out.push(placementDay(pl, addDays(today, -i)));
  const totals = out.reduce((a, d) => ({
    impressions: a.impressions + d.impressions,
    clicks: a.clicks + d.clicks,
    revenue: round2(a.revenue + d.revenue),
  }), { impressions: 0, clicks: 0, revenue: 0 });
  totals.ecpm = totals.impressions ? round2(totals.revenue / totals.impressions * 1000) : 0;
  return { daily: out, totals };
}

function accountSpent(accountId) {
  const acct = db.adAccounts.find((a) => a.id === accountId);
  const modeled = round2(db.adCampaigns.filter((c) => c.accountId === accountId)
    .reduce((s, c) => s + campaignLifetimeSpend(c), 0));
  return Math.min(modeled, (acct && acct.balance) || 0);
}
function accountEarnings(accountId) {
  return round2(db.adPlacements.filter((p) => p.accountId === accountId)
    .reduce((s, p) => s + placementStats(p, 30).totals.revenue, 0));
}
function accountWithdrawn(accountId) {
  return round2(db.adTransactions
    .filter((t) => t.accountId === accountId && t.type === 'withdraw')
    .reduce((s, t) => s + (Number(t.amount) || 0), 0));
}
function publicAccount(a) {
  if (!a) return null;
  const { passwordHash, salt, ...rest } = a;
  const spent = accountSpent(a.id);
  const earnings = accountEarnings(a.id);
  return {
    ...rest,
    cert: a.cert || { status: 'none' },
    spent,
    available: round2(Math.max(0, (a.balance || 0) - spent)),
    earnings,
    availableEarnings: round2(Math.max(0, earnings - accountWithdrawn(a.id))),
  };
}
function addTransaction(accountId, type, amount, note) {
  const rec = { id: nextId(db.adTransactions), accountId, type, amount: round2(amount), note: note || '', time: new Date().toISOString() };
  db.adTransactions.unshift(rec);
  if (db.adTransactions.length > 1000) db.adTransactions.length = 1000;
  return rec;
}

const adTokens = new Map(); // token -> {accountId, expiresAt}
function newAdToken(accountId) {
  const t = crypto.randomBytes(24).toString('hex');
  adTokens.set(t, { accountId, expiresAt: Date.now() + 7 * 24 * 3600 * 1000 });
  return t;
}
function requireAdAuth(req, res, next) {
  const h = req.header('Authorization') || '';
  const t = h.replace(/^Bearer\s+/i, '');
  const rec = adTokens.get(t);
  if (!t || !rec || rec.expiresAt < Date.now()) return res.status(401).json({ ok: false, error: '未登录或登录已过期' });
  const acct = db.adAccounts.find((a) => a.id === rec.accountId);
  if (!acct) return res.status(401).json({ ok: false, error: '账户不存在' });
  if (acct.status === 'disabled') return res.status(403).json({ ok: false, error: '账户已被停用，请联系平台' });
  req.adAccount = acct;
  next();
}
function adErr(res, status, msg) { return res.status(status).json({ ok: false, error: msg }); }

// ---- 广告账户 ----
app.post('/api/ads/register', (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return adErr(res, 400, '请输入正确的邮箱');
  if (password.length < 6) return adErr(res, 400, '密码至少 6 位');
  if (!String(b.company || '').trim()) return adErr(res, 400, '请填写公司/主体名称');
  if (db.adAccounts.some((a) => a.email === email)) return adErr(res, 409, '该邮箱已注册，请直接登录');
  const salt = crypto.randomBytes(8).toString('hex');
  const acct = {
    id: nextId(db.adAccounts), email, salt, passwordHash: sha256(salt + ':' + password),
    company: String(b.company).trim(), contact: String(b.contact || '').trim(),
    phone: String(b.phone || '').trim(), role: ['advertiser', 'publisher'].includes(b.role) ? b.role : 'advertiser',
    balance: 10000, status: 'active', createdAt: new Date().toISOString(),
  };
  db.adAccounts.push(acct);
  addTransaction(acct.id, 'recharge', 10000, '新账户体验金');
  saveDb(db);
  res.status(201).json({ ok: true, data: { token: newAdToken(acct.id), account: publicAccount(acct) } });
});
app.post('/api/ads/login', (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim().toLowerCase();
  const acct = db.adAccounts.find((a) => a.email === email);
  if (!acct || acct.passwordHash !== sha256(acct.salt + ':' + String(b.password || ''))) {
    return adErr(res, 401, '邮箱或密码错误');
  }
  if (acct.status === 'disabled') return adErr(res, 403, '账户已被停用，请联系平台');
  res.json({ ok: true, data: { token: newAdToken(acct.id), account: publicAccount(acct) } });
});
app.get('/api/ads/me', requireAdAuth, (req, res) => res.json({ ok: true, data: publicAccount(req.adAccount) }));
app.put('/api/ads/me', requireAdAuth, (req, res) => {
  const b = req.body || {};
  if (b.company != null) req.adAccount.company = String(b.company).trim();
  if (b.contact != null) req.adAccount.contact = String(b.contact).trim();
  if (b.phone != null) req.adAccount.phone = String(b.phone).trim();
  saveDb(db);
  res.json({ ok: true, data: publicAccount(req.adAccount) });
});
app.post('/api/ads/recharge', requireAdAuth, (req, res) => {
  const amount = round2(req.body && req.body.amount);
  if (!(amount > 0) || amount > 1000000) return adErr(res, 400, '充值金额需在 0–100 万元之间');
  req.adAccount.balance = round2((req.adAccount.balance || 0) + amount);
  addTransaction(req.adAccount.id, 'recharge', amount, '账户充值');
  saveDb(db);
  res.json({ ok: true, data: publicAccount(req.adAccount) });
});
app.post('/api/ads/withdraw', requireAdAuth, (req, res) => {
  const amount = round2(req.body && req.body.amount);
  if (!(amount > 0)) return adErr(res, 400, '提现金额需大于 0');
  const avail = round2(Math.max(0, accountEarnings(req.adAccount.id) - accountWithdrawn(req.adAccount.id)));
  if (amount > avail) return adErr(res, 400, '可提现收益不足，当前可提现 ¥' + avail.toFixed(2));
  addTransaction(req.adAccount.id, 'withdraw', amount, '收益提现');
  saveDb(db);
  res.json({ ok: true, data: publicAccount(req.adAccount) });
});
app.get('/api/ads/transactions', requireAdAuth, (req, res) => {
  const list = db.adTransactions.filter((t) => t.accountId === req.adAccount.id).slice(0, 100);
  res.json({ ok: true, data: list });
});
// ---- 企业认证（广告主投放前置条件）----
app.get('/api/ads/certification', requireAdAuth, (req, res) => {
  res.json({ ok: true, data: req.adAccount.cert || { status: 'none' } });
});
app.post('/api/ads/certification', requireAdAuth, (req, res) => {
  const acct = req.adAccount;
  if (acct.cert && acct.cert.status === 'verified') {
    return adErr(res, 400, '已完成企业认证，如需变更认证主体请联系平台');
  }
  const b = req.body || {};
  const companyName = String(b.companyName || '').trim();
  const creditCode = String(b.creditCode || '').trim().toUpperCase();
  const legalPerson = String(b.legalPerson || '').trim();
  const industry = String(b.industry || '').trim();
  const licenseUrl = String(b.licenseUrl || '').trim();
  if (!companyName) return adErr(res, 400, '请填写企业名称（与营业执照一致）');
  if (!/^[0-9A-Z]{18}$/.test(creditCode)) return adErr(res, 400, '统一社会信用代码应为 18 位数字或大写字母');
  if (!legalPerson) return adErr(res, 400, '请填写法定代表人');
  if (!AD_INDUSTRIES.includes(industry)) return adErr(res, 400, '请选择行业类目');
  if (licenseUrl && !/^https?:\/\//i.test(licenseUrl)) return adErr(res, 400, '营业执照图片链接需以 http:// 或 https:// 开头');
  const dup = db.adAccounts.find((a) => a.id !== acct.id && a.cert && a.cert.creditCode === creditCode && a.cert.status === 'verified');
  if (dup) return adErr(res, 409, '该统一社会信用代码已被其他账户认证');
  acct.cert = {
    status: 'pending', companyName, creditCode, legalPerson, industry, licenseUrl,
    contactName: String(b.contactName || acct.contact || '').trim(),
    contactPhone: String(b.contactPhone || acct.phone || '').trim(),
    note: '', submittedAt: new Date().toISOString(), reviewedAt: null,
  };
  saveDb(db);
  res.json({ ok: true, data: acct.cert });
});
app.get('/api/ads/meta', (req, res) => {
  res.json({ ok: true, data: {
    placements: Object.entries(AD_PLACEMENTS).map(([key, v]) => ({ key, label: v.label, cpm: v.cpm })),
    objectives: Object.entries(AD_OBJECTIVES).map(([key, label]) => ({ key, label })),
    pubTypes: Object.entries(PUB_TYPES).map(([key, v]) => ({ key, label: v.label, ecpm: v.ecpm })),
    regions: AD_REGIONS, interests: AD_INTERESTS, pubCategories: PUB_CATEGORIES, industries: AD_INDUSTRIES,
  } });
});

// ---- 广告主：广告计划 ----
function campaignView(c) {
  const s7 = campaignStats(c, 7).totals;
  const s30 = campaignStats(c, 30).totals;
  return { ...c, placementLabel: (AD_PLACEMENTS[c.placement] || {}).label || c.placement,
           objectiveLabel: AD_OBJECTIVES[c.objective] || c.objective,
           stats7: s7, stats30: s30 };
}
function sanitizeCampaign(b, existing) {
  const c = existing || {};
  if (b.name != null) c.name = String(b.name).trim();
  if (b.placement != null) c.placement = AD_PLACEMENTS[b.placement] ? b.placement : 'moments';
  if (b.objective != null) c.objective = AD_OBJECTIVES[b.objective] ? b.objective : 'brand';
  if (b.dailyBudget != null) c.dailyBudget = round2(b.dailyBudget);
  if (b.totalBudget != null) c.totalBudget = round2(b.totalBudget);
  if (b.startDate != null) c.startDate = String(b.startDate || '').slice(0, 10);
  if (b.endDate != null) c.endDate = String(b.endDate || '').slice(0, 10);
  if (b.targeting != null) {
    const t = b.targeting || {};
    c.targeting = {
      gender: ['all', 'male', 'female'].includes(t.gender) ? t.gender : 'all',
      ageMin: t.ageMin ? Math.min(80, Math.max(0, parseInt(t.ageMin, 10) || 0)) : 0,
      ageMax: t.ageMax ? Math.min(80, Math.max(0, parseInt(t.ageMax, 10) || 0)) : 0,
      regions: Array.isArray(t.regions) ? t.regions.filter((r) => AD_REGIONS.includes(r)) : [],
      interests: Array.isArray(t.interests) ? t.interests.filter((r) => AD_INTERESTS.includes(r)) : [],
    };
  }
  if (b.creative != null) {
    const cr = b.creative || {};
    c.creative = {
      title: String(cr.title || '').trim().slice(0, 60),
      desc: String(cr.desc || '').trim().slice(0, 200),
      imageUrl: String(cr.imageUrl || '').trim().slice(0, 500),
      landingUrl: String(cr.landingUrl || '').trim().slice(0, 500),
    };
  }
  return c;
}
function validateCampaign(c) {
  if (!c.name) return '请填写计划名称';
  if (!(Number(c.dailyBudget) > 0)) return '日预算需大于 0';
  if (c.totalBudget && Number(c.totalBudget) < Number(c.dailyBudget)) return '总预算不能小于日预算';
  if (c.startDate && c.endDate && c.endDate < c.startDate) return '结束日期不能早于开始日期';
  if (!c.creative || !c.creative.title) return '请填写广告标题';
  if (c.creative.landingUrl && !/^https?:\/\//i.test(c.creative.landingUrl)) return '落地页链接需以 http:// 或 https:// 开头';
  if (c.creative.imageUrl && !/^https?:\/\//i.test(c.creative.imageUrl)) return '图片链接需以 http:// 或 https:// 开头';
  return null;
}
app.get('/api/ads/campaigns', requireAdAuth, (req, res) => {
  const list = db.adCampaigns.filter((c) => c.accountId === req.adAccount.id)
    .sort((a, b) => b.id - a.id).map(campaignView);
  res.json({ ok: true, data: list });
});
app.post('/api/ads/campaigns', requireAdAuth, (req, res) => {
  if (!req.adAccount.cert || req.adAccount.cert.status !== 'verified') {
    return res.status(403).json({ ok: false, code: 'cert_required', error: '请先完成企业认证后再创建广告计划' });
  }
  const c = sanitizeCampaign(req.body || {}, {
    id: nextId(db.adCampaigns), accountId: req.adAccount.id,
    placement: 'moments', objective: 'brand', dailyBudget: 100, totalBudget: 0,
    startDate: todayStr(), endDate: '', targeting: {}, creative: {},
    status: 'pending', reviewNote: '', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  const err = validateCampaign(c);
  if (err) return adErr(res, 400, err);
  db.adCampaigns.push(c);
  saveDb(db);
  res.status(201).json({ ok: true, data: campaignView(c) });
});
app.put('/api/ads/campaigns/:id', requireAdAuth, (req, res) => {
  const c = db.adCampaigns.find((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (!c) return adErr(res, 404, '广告计划不存在');
  sanitizeCampaign(req.body || {}, c);
  const err = validateCampaign(c);
  if (err) return adErr(res, 400, err);
  // 修改创意或版位后重新审核
  if (req.body && (req.body.creative || req.body.placement) && (c.status === 'active' || c.status === 'paused' || c.status === 'rejected')) {
    c.status = 'pending'; c.reviewNote = ''; c.pausedSince = null;
  }
  c.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: campaignView(c) });
});
app.delete('/api/ads/campaigns/:id', requireAdAuth, (req, res) => {
  const i = db.adCampaigns.findIndex((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (i < 0) return adErr(res, 404, '广告计划不存在');
  db.adCampaigns.splice(i, 1);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});
app.post('/api/ads/campaigns/:id/status', requireAdAuth, (req, res) => {
  const c = db.adCampaigns.find((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (!c) return adErr(res, 404, '广告计划不存在');
  const want = req.body && req.body.status;
  if (want === 'paused' && c.status === 'active') { c.status = 'paused'; c.pausedSince = todayStr(); }
  else if (want === 'active' && c.status === 'paused') { c.status = 'active'; c.pausedSince = null; }
  else return adErr(res, 400, '当前状态不能这样切换（待审核/已驳回的计划需先通过审核）');
  c.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: campaignView(c) });
});
app.get('/api/ads/campaigns/:id/stats', requireAdAuth, (req, res) => {
  const c = db.adCampaigns.find((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (!c) return adErr(res, 404, '广告计划不存在');
  const days = Math.min(30, Math.max(1, parseInt(req.query.days || '14', 10) || 14));
  res.json({ ok: true, data: campaignStats(c, days) });
});
app.get('/api/ads/advertiser/overview', requireAdAuth, (req, res) => {
  const mine = db.adCampaigns.filter((c) => c.accountId === req.adAccount.id);
  const days = 14;
  const today = todayStr();
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = addDays(today, -i);
    const agg = { date: ds, impressions: 0, clicks: 0, spend: 0 };
    for (const c of mine) {
      const d = campaignDay(c, ds);
      agg.impressions += d.impressions; agg.clicks += d.clicks; agg.spend = round2(agg.spend + d.spend);
    }
    daily.push(agg);
  }
  const totals = daily.reduce((a, d) => ({
    impressions: a.impressions + d.impressions, clicks: a.clicks + d.clicks, spend: round2(a.spend + d.spend),
  }), { impressions: 0, clicks: 0, spend: 0 });
  totals.ctr = totals.impressions ? round2(totals.clicks / totals.impressions * 100) : 0;
  res.json({ ok: true, data: {
    account: publicAccount(req.adAccount), daily, totals,
    campaignCount: mine.length,
    activeCount: mine.filter((c) => c.status === 'active').length,
    pendingCount: mine.filter((c) => c.status === 'pending').length,
  } });
});

// ---- 流量主：广告位与收益 ----
function placementView(pl) {
  const s7 = placementStats(pl, 7).totals;
  const s30 = placementStats(pl, 30).totals;
  return { ...pl, typeLabel: (PUB_TYPES[pl.type] || {}).label || pl.type, stats7: s7, stats30: s30 };
}
function sanitizePlacement(b, existing) {
  const p = existing || {};
  if (b.name != null) p.name = String(b.name).trim();
  if (b.property != null) p.property = String(b.property).trim();
  if (b.type != null) p.type = PUB_TYPES[b.type] ? b.type : 'banner';
  if (b.category != null) p.category = PUB_CATEGORIES.includes(b.category) ? b.category : '其他';
  return p;
}
app.get('/api/ads/placements', requireAdAuth, (req, res) => {
  const list = db.adPlacements.filter((p) => p.accountId === req.adAccount.id)
    .sort((a, b) => b.id - a.id).map(placementView);
  res.json({ ok: true, data: list });
});
app.post('/api/ads/placements', requireAdAuth, (req, res) => {
  const p = sanitizePlacement(req.body || {}, {
    id: nextId(db.adPlacements), accountId: req.adAccount.id,
    type: 'banner', category: '其他', status: 'pending', reviewNote: '',
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  });
  if (!p.name) return adErr(res, 400, '请填写广告位名称');
  if (!p.property) return adErr(res, 400, '请填写所属应用/公众号/小程序名称');
  db.adPlacements.push(p);
  saveDb(db);
  res.status(201).json({ ok: true, data: placementView(p) });
});
app.put('/api/ads/placements/:id', requireAdAuth, (req, res) => {
  const p = db.adPlacements.find((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (!p) return adErr(res, 404, '广告位不存在');
  sanitizePlacement(req.body || {}, p);
  if (!p.name) return adErr(res, 400, '请填写广告位名称');
  if (!p.property) return adErr(res, 400, '请填写所属应用/公众号/小程序名称');
  p.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: placementView(p) });
});
app.delete('/api/ads/placements/:id', requireAdAuth, (req, res) => {
  const i = db.adPlacements.findIndex((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (i < 0) return adErr(res, 404, '广告位不存在');
  db.adPlacements.splice(i, 1);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});
app.post('/api/ads/placements/:id/status', requireAdAuth, (req, res) => {
  const p = db.adPlacements.find((x) => String(x.id) === req.params.id && x.accountId === req.adAccount.id);
  if (!p) return adErr(res, 404, '广告位不存在');
  const want = req.body && req.body.status;
  if (want === 'paused' && p.status === 'active') { p.status = 'paused'; p.pausedSince = todayStr(); }
  else if (want === 'active' && p.status === 'paused') { p.status = 'active'; p.pausedSince = null; }
  else return adErr(res, 400, '当前状态不能这样切换（待审核/已驳回的广告位需先通过审核）');
  p.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: placementView(p) });
});
app.get('/api/ads/publisher/overview', requireAdAuth, (req, res) => {
  const mine = db.adPlacements.filter((p) => p.accountId === req.adAccount.id);
  const days = 14;
  const today = todayStr();
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = addDays(today, -i);
    const agg = { date: ds, impressions: 0, clicks: 0, revenue: 0 };
    for (const p of mine) {
      const d = placementDay(p, ds);
      agg.impressions += d.impressions; agg.clicks += d.clicks; agg.revenue = round2(agg.revenue + d.revenue);
    }
    daily.push(agg);
  }
  const totals = daily.reduce((a, d) => ({
    impressions: a.impressions + d.impressions, clicks: a.clicks + d.clicks, revenue: round2(a.revenue + d.revenue),
  }), { impressions: 0, clicks: 0, revenue: 0 });
  totals.ecpm = totals.impressions ? round2(totals.revenue / totals.impressions * 1000) : 0;
  res.json({ ok: true, data: {
    account: publicAccount(req.adAccount), daily, totals,
    placementCount: mine.length,
    activeCount: mine.filter((p) => p.status === 'active').length,
    pendingCount: mine.filter((p) => p.status === 'pending').length,
    todayRevenue: daily.length ? daily[daily.length - 1].revenue : 0,
  } });
});

// ---- 平台管理：广告审核与总览（沿用管理后台鉴权）----
app.get('/api/admin/ads/overview', requireAuth, (req, res) => {
  const totalSpend = round2(db.adCampaigns.reduce((s, c) => s + campaignLifetimeSpend(c), 0));
  const totalRevenue = round2(db.adPlacements.reduce((s, p) => s + placementStats(p, 30).totals.revenue, 0));
  res.json({ ok: true, data: {
    accounts: db.adAccounts.length,
    campaigns: db.adCampaigns.length,
    pendingCampaigns: db.adCampaigns.filter((c) => c.status === 'pending').length,
    activeCampaigns: db.adCampaigns.filter((c) => c.status === 'active').length,
    placements: db.adPlacements.length,
    pendingPlacements: db.adPlacements.filter((p) => p.status === 'pending').length,
    activePlacements: db.adPlacements.filter((p) => p.status === 'active').length,
    pendingCertifications: db.adAccounts.filter((a) => a.cert && a.cert.status === 'pending').length,
    totalSpend, totalRevenue,
  } });
});
app.get('/api/admin/ads/accounts', requireAuth, (req, res) => {
  res.json({ ok: true, data: db.adAccounts.slice().sort((a, b) => b.id - a.id).map(publicAccount) });
});
app.post('/api/admin/ads/accounts/:id/status', requireAuth, (req, res) => {
  const a = db.adAccounts.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '账户不存在');
  a.status = req.body && req.body.status === 'disabled' ? 'disabled' : 'active';
  saveDb(db);
  res.json({ ok: true, data: publicAccount(a) });
});
app.get('/api/admin/ads/certifications', requireAuth, (req, res) => {
  const rank = { pending: 0, rejected: 1, verified: 2 };
  const list = db.adAccounts
    .filter((a) => a.cert && a.cert.status && a.cert.status !== 'none')
    .sort((x, y) => (rank[x.cert.status] ?? 9) - (rank[y.cert.status] ?? 9) || y.id - x.id)
    .map((a) => ({ accountId: a.id, email: a.email, company: a.company, cert: a.cert }));
  res.json({ ok: true, data: list });
});
app.post('/api/admin/ads/accounts/:id/certification/review', requireAuth, (req, res) => {
  const a = db.adAccounts.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '账户不存在');
  if (!a.cert || a.cert.status === 'none') return adErr(res, 400, '该账户尚未提交企业认证');
  if (req.body && req.body.approve) { a.cert.status = 'verified'; a.cert.note = ''; }
  else { a.cert.status = 'rejected'; a.cert.note = String((req.body && req.body.note) || '认证资料不符合要求').slice(0, 200); }
  a.cert.reviewedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: publicAccount(a) });
});
app.get('/api/admin/ads/campaigns', requireAuth, (req, res) => {
  const list = db.adCampaigns.slice().sort((a, b) => b.id - a.id).map((c) => {
    const acct = db.adAccounts.find((a) => a.id === c.accountId);
    return { ...campaignView(c), accountEmail: acct ? acct.email : '', accountCompany: acct ? acct.company : '' };
  });
  res.json({ ok: true, data: list });
});
app.post('/api/admin/ads/campaigns/:id/review', requireAuth, (req, res) => {
  const c = db.adCampaigns.find((x) => String(x.id) === req.params.id);
  if (!c) return adErr(res, 404, '广告计划不存在');
  if (req.body && req.body.approve) { c.status = 'active'; c.reviewNote = ''; c.pausedSince = null; }
  else { c.status = 'rejected'; c.reviewNote = String((req.body && req.body.note) || '不符合投放规范').slice(0, 200); }
  c.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: campaignView(c) });
});
app.get('/api/admin/ads/placements', requireAuth, (req, res) => {
  const list = db.adPlacements.slice().sort((a, b) => b.id - a.id).map((p) => {
    const acct = db.adAccounts.find((a) => a.id === p.accountId);
    return { ...placementView(p), accountEmail: acct ? acct.email : '', accountCompany: acct ? acct.company : '' };
  });
  res.json({ ok: true, data: list });
});
app.post('/api/admin/ads/placements/:id/review', requireAuth, (req, res) => {
  const p = db.adPlacements.find((x) => String(x.id) === req.params.id);
  if (!p) return adErr(res, 404, '广告位不存在');
  if (req.body && req.body.approve) { p.status = 'active'; p.reviewNote = ''; p.pausedSince = null; }
  else { p.status = 'rejected'; p.reviewNote = String((req.body && req.body.note) || '不符合接入规范').slice(0, 200); }
  p.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: placementView(p) });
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
  res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>简信 JianXin API</title><style>body{font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:60px auto;padding:0 20px;color:#222}h1{color:#07c160}a{color:#07c160}code{background:#f2f2f2;padding:2px 6px;border-radius:4px}</style></head><body><h1>简信 JianXin API</h1><p>简信（jianim.com）公开 API 与管理后台服务。官网：<a href="https://jianxin.onrender.com/">jianxin.onrender.com</a></p><ul><li><a href="/api/docs">接口文档 /api/docs</a></li><li><a href="/api/health">健康检查 /api/health</a></li><li><a href="/api/home">首页数据 /api/home</a></li><li><a href="/admin">管理后台 /admin</a></li><li><a href="/ads/advertiser">广告主后台 /ads/advertiser</a></li><li><a href="/ads/publisher">流量主后台 /ads/publisher</a></li></ul><p>管理后台：<a href="/admin">/admin</a>（密码在 Render 环境变量 ADMIN_PASSWORD 中设置）。</p></body></html>`);
});
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get(['/ads/advertiser', '/ads/advertiser/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'advertiser.html')));
app.get(['/ads/publisher', '/ads/publisher/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'publisher.html')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`jianxin-admin listening on ${PORT}`));
