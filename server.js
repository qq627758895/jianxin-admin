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
    { method: 'GET', path: '/api/mp/accounts', desc: '我的公众号列表（需账户 token）' },
    { method: 'POST', path: '/api/mp/accounts', desc: '创建公众号（待平台审核）' },
    { method: 'GET', path: '/api/mp/articles', desc: '我的文章列表（需账户 token）' },
    { method: 'POST', path: '/api/mp/articles', desc: '新建文章草稿/提交审核' },
    { method: 'GET', path: '/mp/oa/:id', desc: '公众号公开主页' },
    { method: 'GET', path: '/mp/article/:id', desc: '文章公开阅读页' },
    { method: 'GET', path: '/api/ads/serve', desc: 'SDK 广告下发（placementId + format，test 为联调位）' },
    { method: 'POST', path: '/api/ads/track', desc: 'SDK 事件追踪（impression/click/close/reward）' },
    { method: 'GET', path: '/sdk/jianxin-ads.js', desc: '简信广告 JS SDK' },
    { method: 'GET', path: '/sdk/docs', desc: '广告 SDK 接入文档' },
    { method: 'GET', path: '/sdk/moments', desc: '朋友圈广告演示（信息流原生广告）' },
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
           stats7: s7, stats30: s30,
           sdk: adSdkCounts((e) => e.campaignId === c.id) };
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
  return { ...pl, typeLabel: (PUB_TYPES[pl.type] || {}).label || pl.type, stats7: s7, stats30: s30, sdk: adSdkCounts((e) => e.placementId === pl.id) };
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

// ---- 广告 SDK：下发与追踪 ----
// 流量主在网站/应用中嵌入 SDK（/sdk/jianxin-ads.js），按广告位 ID 请求广告；
// 平台从投放中的广告计划中选取创意下发，曝光/点击/关闭/奖励事件真实记录。
// 无可投放计划时下发平台自有推广（house ad）。placementId=test 为联调测试位。
db.adEvents = db.adEvents || []; // {id, placementId, campaignId, event, time}
const adServeTokens = new Map(); // token -> {placementId, campaignId, format, createdAt, impressed, clicked}
const AD_HOUSE = {
  title: '简信广告 · 让好产品被看见',
  desc: '朋友圈、公众号、小程序多版位投放，新账户送 ¥10,000 体验金',
  imageUrl: '',
  landingUrl: 'https://jianim.com/ad/',
};
function adSdkCounts(filterFn) {
  let impressions = 0, clicks = 0;
  for (const e of db.adEvents) {
    if (!filterFn(e)) continue;
    if (e.event === 'impression') impressions++;
    else if (e.event === 'click') clicks++;
  }
  return { impressions, clicks };
}
app.get('/api/ads/serve', (req, res) => {
  const placementId = String(req.query.placementId || '');
  const format = String(req.query.format || '');
  if (!PUB_TYPES[format]) {
    return res.status(400).json({ ok: false, code: 'FORMAT_INVALID', error: '广告形式不正确' });
  }
  let placement = null;
  if (placementId !== 'test') {
    placement = db.adPlacements.find((p) => String(p.id) === placementId);
    if (!placement) return res.status(404).json({ ok: false, code: 'PLACEMENT_NOT_FOUND', error: '广告位不存在' });
    if (placement.status !== 'active') return res.status(403).json({ ok: false, code: 'PLACEMENT_INACTIVE', error: '广告位尚未启用（待审核或已下线）' });
    if (placement.type !== format) {
      return res.status(400).json({ ok: false, code: 'FORMAT_MISMATCH', error: '广告形式与广告位类型不一致，该广告位为' + PUB_TYPES[placement.type].label });
    }
  }
  // scene：投放场景（moments 朋友圈 / mp 公众号 / miniprogram 小程序 / channels 视频号 /
  // search 搜一搜 / minigame 小游戏）；传了 scene 只下发投该版位的计划
  const scene = AD_PLACEMENTS[req.query.scene] ? String(req.query.scene) : '';
  // 选取投放中的计划：状态 active、在投放期内；按日预算加权随机
  const today = todayStr();
  const candidates = db.adCampaigns.filter((c) =>
    c.status === 'active' && c.creative && c.creative.title &&
    (!scene || c.placement === scene) &&
    (!c.startDate || c.startDate <= today) && (!c.endDate || c.endDate >= today));
  let campaign = null;
  if (candidates.length) {
    const totalWeight = candidates.reduce((s, c) => s + Math.max(10, Number(c.dailyBudget) || 10), 0);
    let r = Math.random() * totalWeight;
    for (const c of candidates) {
      r -= Math.max(10, Number(c.dailyBudget) || 10);
      if (r <= 0) { campaign = c; break; }
    }
    if (!campaign) campaign = candidates[candidates.length - 1];
  }
  const creative = campaign ? {
    title: campaign.creative.title || '',
    desc: campaign.creative.desc || '',
    imageUrl: campaign.creative.imageUrl || '',
    landingUrl: campaign.creative.landingUrl || 'https://jianim.com/',
  } : { ...AD_HOUSE };
  const token = crypto.randomBytes(16).toString('hex');
  adServeTokens.set(token, {
    placementId: placement ? placement.id : 'test',
    campaignId: campaign ? campaign.id : null,
    format, createdAt: Date.now(), impressed: false, clicked: false,
  });
  // 清理过期 token（1 小时）
  if (adServeTokens.size > 500) {
    const cutoff = Date.now() - 3600 * 1000;
    for (const [k, v] of adServeTokens) if (v.createdAt < cutoff) adServeTokens.delete(k);
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    data: {
      token, format, placementId: placement ? placement.id : 'test',
      campaignId: campaign ? campaign.id : null, house: !campaign, creative,
      rewardSeconds: format === 'rewarded' ? 5 : undefined,
    },
  });
});
app.post('/api/ads/track', (req, res) => {
  const b = req.body || {};
  const rec = adServeTokens.get(String(b.token || ''));
  const event = String(b.event || '');
  if (!rec) return res.status(404).json({ ok: false, code: 'TOKEN_INVALID', error: '广告令牌无效或已过期' });
  if (!['impression', 'click', 'close', 'reward'].includes(event)) {
    return res.status(400).json({ ok: false, error: '事件类型不正确' });
  }
  if (event === 'impression') { if (rec.impressed) return res.json({ ok: true, data: { deduped: true } }); rec.impressed = true; }
  if (event === 'click') { if (rec.clicked) return res.json({ ok: true, data: { deduped: true } }); rec.clicked = true; }
  db.adEvents.push({
    id: nextId(db.adEvents), placementId: rec.placementId, campaignId: rec.campaignId,
    event, time: new Date().toISOString(),
  });
  if (db.adEvents.length > 5000) db.adEvents = db.adEvents.slice(-5000);
  saveDb(db);
  res.json({ ok: true, data: { recorded: true } });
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

// ---- 公众号系统（公众平台）----
// 运营者创建公众号（平台审核）、发布文章（审核/定时发布/群发）、粉丝/菜单/自动回复/留言运营；
// 读者通过公开主页与文章页关注、阅读、点赞、留言。账户复用广告账户体系。
// 粉丝量/阅读量/粉丝名册等无真实流量来源的数据由模型生成（确定性种子）；
// 关注/点赞/留言/群发记录为真实记录。群发额度：订阅号每日 1 次，服务号每月 4 次。
const MP_TYPES = { subscribe: '订阅号', service: '服务号' };
const MP_CATEGORIES = ['资讯媒体', '企业商家', '教育培训', '健康医疗', '金融财经', '科技数码', '文化娱乐', '体育运动', '美食餐饮', '旅游出行', '房产家居', '汽车交通', '时尚美妆', '母婴亲子', '本地生活', '政务民生', '其他'];
db.officialAccounts = db.officialAccounts || [];
db.articles = db.articles || [];
db.articleComments = db.articleComments || [];
db.mpMaterials = db.mpMaterials || [];
db.mpBroadcasts = db.mpBroadcasts || [];
db.mpRealFollowers = db.mpRealFollowers || [];
db.mpFollowerMeta = db.mpFollowerMeta || {}; // "oaId:key" -> {tags:[], blacklisted, remark}
db.mpTags = db.mpTags || {}; // oaId -> [标签名]

function mpDaysBetween(a, b) {
  return Math.floor((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}
function mpNewFollowers(oa, ds) {
  if (!oa.approvedAt) return 0;
  const start = oa.approvedAt.slice(0, 10);
  if (ds < start) return 0;
  if (ds === start) return oa.seedFollowers || 0;
  const dow = new Date(ds + 'T00:00:00Z').getUTCDay();
  const weekend = (dow === 0 || dow === 6) ? 1.3 : 1;
  const base = (oa.seedFollowers || 0) * 0.006 + 3;
  return Math.round(base * weekend * (0.5 + seededRand('mpn' + oa.id + ds)));
}
function mpUnfollowers(oa, ds) {
  if (!oa.approvedAt) return 0;
  const start = oa.approvedAt.slice(0, 10);
  if (ds <= start) return 0;
  return Math.round(mpNewFollowers(oa, ds) * (0.08 + 0.15 * seededRand('mpu' + oa.id + ds)));
}
function mpFollowersOn(oa, ds) {
  if (!oa.approvedAt) return 0;
  const start = oa.approvedAt.slice(0, 10);
  if (ds < start) return 0;
  let total = 0;
  const days = Math.min(mpDaysBetween(start, ds), 730);
  for (let i = 0; i <= days; i++) {
    const d = addDays(start, i);
    total += mpNewFollowers(oa, d) - mpUnfollowers(oa, d);
  }
  return Math.max(0, total);
}
function mpRealFollowerCount(oaId) {
  return db.mpRealFollowers.filter((f) => f.oaId === oaId).length;
}
function mpTotalFollowers(oa) {
  return mpFollowersOn(oa, todayStr()) + mpRealFollowerCount(oa.id);
}
function mpArticleVisible(a) {
  return a.status === 'published' && a.publishedAt && new Date(a.publishedAt) <= new Date();
}
function mpArticlePotential(a, oa) {
  const openRate = oa && oa.type === 'service' ? 0.14 : 0.07;
  const pubDs = a.publishedAt ? a.publishedAt.slice(0, 10) : todayStr();
  const followers = oa ? Math.max(mpFollowersOn(oa, pubDs), 200) : 1000;
  return Math.max(12, followers * openRate * (0.55 + 0.9 * seededRand('mpa' + a.id)));
}
function mpArticleReadsOn(a, oa, ds) {
  if (a.status !== 'published' || !a.publishedAt) return 0;
  const pub = a.publishedAt.slice(0, 10);
  if (ds < pub || ds > todayStr()) return 0;
  const age = mpDaysBetween(pub, ds);
  if (age > 60) return 0;
  return Math.round(mpArticlePotential(a, oa) * 0.46 * Math.pow(0.72, age) * (0.8 + 0.4 * seededRand('mpr' + a.id + ds)));
}
function mpArticleReads(a, oa) {
  if (a.status !== 'published' || !a.publishedAt) return 0;
  let total = 0;
  const pub = a.publishedAt.slice(0, 10);
  for (let i = 0; i <= 60; i++) {
    const ds = addDays(pub, i);
    if (ds > todayStr()) break;
    total += mpArticleReadsOn(a, oa, ds);
  }
  return total;
}
function oaView(oa) {
  const acct = db.adAccounts.find((a) => a.id === oa.accountId);
  const arts = db.articles.filter((a) => a.oaId === oa.id);
  return {
    ...oa,
    typeLabel: MP_TYPES[oa.type] || oa.type,
    followers: mpTotalFollowers(oa),
    articleCount: arts.length,
    publishedCount: arts.filter((a) => mpArticleVisible(a)).length,
    verified: !!(acct && acct.cert && acct.cert.status === 'verified'),
    publicUrl: '/mp/oa/' + oa.id,
  };
}
function articleView(a) {
  const oa = db.officialAccounts.find((o) => o.id === a.oaId);
  const reads = mpArticleReads(a, oa);
  return {
    ...a,
    oaName: oa ? oa.name : '',
    reads,
    shares: Math.round(reads * (0.03 + 0.04 * seededRand('mps' + a.id))),
    favorites: Math.round(reads * (0.01 + 0.02 * seededRand('mpf' + a.id))),
    likeCount: Math.round(reads * 0.02) + (a.likes || 0),
    commentCount: db.articleComments.filter((c) => c.articleId === a.id && c.status !== 'rejected').length,
    scheduled: a.status === 'published' && a.publishedAt && new Date(a.publishedAt) > new Date(),
    publicUrl: '/mp/article/' + a.id,
  };
}
function mpOwnOa(req, res, id) {
  const oa = db.officialAccounts.find((o) => String(o.id) === String(id));
  if (!oa) { adErr(res, 404, '公众号不存在'); return null; }
  if (oa.accountId !== req.adAccount.id) { adErr(res, 403, '无权操作该公众号'); return null; }
  return oa;
}
function mpBroadcastQuota(oa) {
  const now = new Date();
  let used = 0, limit = 1, period = '今日';
  if (oa.type === 'service') {
    limit = 4; period = '本月';
    const ym = todayStr().slice(0, 7);
    used = db.mpBroadcasts.filter((b) => b.oaId === oa.id && b.sentAt.slice(0, 7) === ym).length;
  } else {
    used = db.mpBroadcasts.filter((b) => b.oaId === oa.id && b.sentAt.slice(0, 10) === todayStr()).length;
  }
  return { used, limit, remaining: Math.max(0, limit - used), period };
}

// ---- 公众号：运营者 ----
app.get('/api/mp/meta', (req, res) => {
  res.json({ ok: true, data: { types: MP_TYPES, categories: MP_CATEGORIES } });
});
app.get('/api/mp/accounts', requireAdAuth, (req, res) => {
  const list = db.officialAccounts.filter((o) => o.accountId === req.adAccount.id)
    .sort((a, b) => a.id - b.id).map(oaView);
  res.json({ ok: true, data: list });
});
app.post('/api/mp/accounts', requireAdAuth, (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const wxid = String(b.wxid || '').trim();
  const type = MP_TYPES[b.type] ? b.type : '';
  const category = String(b.category || '').trim();
  const intro = String(b.intro || '').trim().slice(0, 120);
  const avatarUrl = String(b.avatarUrl || '').trim();
  if (name.length < 2 || name.length > 30) return adErr(res, 400, '公众号名称应为 2–30 个字符');
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{5,19}$/.test(wxid)) return adErr(res, 400, '简信号应以字母开头，6–20 位字母/数字/下划线/减号');
  if (!type) return adErr(res, 400, '请选择公众号类型（订阅号/服务号）');
  if (!MP_CATEGORIES.includes(category)) return adErr(res, 400, '请选择运营类目');
  if (avatarUrl && !/^https?:\/\//i.test(avatarUrl)) return adErr(res, 400, '头像链接应以 http:// 或 https:// 开头');
  const mine = db.officialAccounts.filter((o) => o.accountId === req.adAccount.id);
  if (mine.length >= 5) return adErr(res, 400, '每个账户最多创建 5 个公众号');
  if (db.officialAccounts.some((o) => o.name === name && o.status !== 'rejected')) return adErr(res, 409, '该公众号名称已被占用');
  if (db.officialAccounts.some((o) => o.wxid.toLowerCase() === wxid.toLowerCase())) return adErr(res, 409, '该简信号已被占用');
  const now = new Date().toISOString();
  const oa = {
    id: nextId(db.officialAccounts), accountId: req.adAccount.id, name, wxid, type, category, intro, avatarUrl,
    status: 'pending', reviewNote: '', seedFollowers: 0, approvedAt: null,
    menus: [], autoReply: { subscribe: '', keywords: [], default: '' },
    settings: { commentsEnabled: true, rewardEnabled: false },
    createdAt: now, updatedAt: now,
  };
  db.officialAccounts.push(oa);
  saveDb(db);
  res.json({ ok: true, data: oaView(oa) });
});
app.put('/api/mp/accounts/:id', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const b = req.body || {};
  if (b.intro != null) oa.intro = String(b.intro).trim().slice(0, 120);
  if (b.avatarUrl != null) {
    const u = String(b.avatarUrl).trim();
    if (u && !/^https?:\/\//i.test(u)) return adErr(res, 400, '头像链接应以 http:// 或 https:// 开头');
    oa.avatarUrl = u;
  }
  if (b.category != null) {
    if (!MP_CATEGORIES.includes(b.category)) return adErr(res, 400, '请选择运营类目');
    oa.category = b.category;
  }
  oa.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: oaView(oa) });
});
app.delete('/api/mp/accounts/:id', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const artIds = db.articles.filter((a) => a.oaId === oa.id).map((a) => a.id);
  db.articles = db.articles.filter((a) => a.oaId !== oa.id);
  db.articleComments = db.articleComments.filter((c) => !artIds.includes(c.articleId));
  db.mpMaterials = db.mpMaterials.filter((m) => m.oaId !== oa.id);
  db.mpBroadcasts = db.mpBroadcasts.filter((x) => x.oaId !== oa.id);
  db.mpRealFollowers = db.mpRealFollowers.filter((f) => f.oaId !== oa.id);
  delete db.mpTags[oa.id];
  for (const k of Object.keys(db.mpFollowerMeta)) if (k.startsWith(oa.id + ':')) delete db.mpFollowerMeta[k];
  db.officialAccounts = db.officialAccounts.filter((o) => o.id !== oa.id);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});
app.get('/api/mp/accounts/:id/overview', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const days = Math.min(30, Math.max(7, Number(req.query.days) || 14));
  const arts = db.articles.filter((a) => a.oaId === oa.id);
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = addDays(todayStr(), -i);
    const nf = mpNewFollowers(oa, ds), uf = mpUnfollowers(oa, ds);
    daily.push({
      date: ds, newFollowers: nf, unfollowers: uf, net: nf - uf,
      total: mpFollowersOn(oa, ds) + mpRealFollowerCount(oa.id),
      reads: arts.reduce((s, a) => s + mpArticleReadsOn(a, oa, ds), 0),
    });
  }
  const last7 = daily.slice(-7);
  res.json({
    ok: true,
    data: {
      oa: oaView(oa), daily,
      totals: {
        followers: mpTotalFollowers(oa),
        newFollowers7d: last7.reduce((s, d) => s + d.newFollowers, 0),
        reads7d: last7.reduce((s, d) => s + d.reads, 0),
        articles: arts.length,
        published: arts.filter((a) => mpArticleVisible(a)).length,
        pendingArticles: arts.filter((a) => a.status === 'pending').length,
        pendingComments: db.articleComments.filter((c) => c.oaId === oa.id && c.status === 'pending').length,
      },
      recentArticles: arts.slice().sort((a, b) => b.id - a.id).slice(0, 5).map(articleView),
      broadcastQuota: mpBroadcastQuota(oa),
    },
  });
});

// ---- 公众号：文章 ----
function mpSanitizeArticle(b, existing) {
  const out = existing ? { ...existing } : {};
  if (b.title != null) out.title = String(b.title).trim().slice(0, 64);
  if (b.author != null) out.author = String(b.author).trim().slice(0, 16);
  if (b.coverUrl != null) out.coverUrl = String(b.coverUrl).trim();
  if (b.digest != null) out.digest = String(b.digest).trim().slice(0, 120);
  if (b.content != null) out.content = String(b.content).slice(0, 50000);
  if (b.sourceUrl != null) out.sourceUrl = String(b.sourceUrl).trim();
  if (b.commentsEnabled != null) out.commentsEnabled = !!b.commentsEnabled;
  if (b.scheduledAt !== undefined) out.scheduledAt = b.scheduledAt ? String(b.scheduledAt) : null;
  return out;
}
function mpValidateArticleForSubmit(a) {
  if (!a.title) return '请填写文章标题';
  if (!a.content || !a.content.trim()) return '请填写文章正文';
  if (a.coverUrl && !/^https?:\/\//i.test(a.coverUrl)) return '封面图链接应以 http:// 或 https:// 开头';
  if (a.sourceUrl && !/^https?:\/\//i.test(a.sourceUrl)) return '原文链接应以 http:// 或 https:// 开头';
  if (a.scheduledAt && isNaN(new Date(a.scheduledAt))) return '定时发布时间格式不正确';
  return '';
}
app.get('/api/mp/articles', requireAdAuth, (req, res) => {
  let list = db.articles.filter((a) => a.accountId === req.adAccount.id);
  if (req.query.oaId) list = list.filter((a) => String(a.oaId) === String(req.query.oaId));
  if (req.query.status) list = list.filter((a) => a.status === req.query.status);
  list = list.slice().sort((a, b) => b.id - a.id).map(articleView);
  res.json({ ok: true, data: list });
});
app.post('/api/mp/articles', requireAdAuth, (req, res) => {
  const b = req.body || {};
  const oa = mpOwnOa(req, res, b.oaId);
  if (!oa) return;
  const now = new Date().toISOString();
  const a = mpSanitizeArticle(b, {
    id: nextId(db.articles), oaId: oa.id, accountId: req.adAccount.id,
    title: '', author: '', coverUrl: '', digest: '', content: '', sourceUrl: '',
    commentsEnabled: true, scheduledAt: null, status: 'draft', reviewNote: '',
    likes: 0, broadcastAt: null, publishedAt: null, createdAt: now, updatedAt: now,
  });
  if (!a.title) return adErr(res, 400, '请填写文章标题');
  if (b.submit) {
    if (oa.status !== 'active') return adErr(res, 403, '公众号尚未通过审核，不能提交文章');
    const err = mpValidateArticleForSubmit(a);
    if (err) return adErr(res, 400, err);
    a.status = 'pending';
  }
  db.articles.push(a);
  saveDb(db);
  res.json({ ok: true, data: articleView(a) });
});
app.put('/api/mp/articles/:id', requireAdAuth, (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '文章不存在');
  if (a.accountId !== req.adAccount.id) return adErr(res, 403, '无权操作该文章');
  const b = req.body || {};
  const oa = db.officialAccounts.find((o) => o.id === a.oaId);
  const merged = mpSanitizeArticle(b, a);
  if (!merged.title) return adErr(res, 400, '请填写文章标题');
  if (b.withdraw) {
    if (a.status !== 'pending') return adErr(res, 400, '只有待审核文章可以撤回');
    merged.status = 'draft';
  } else if (b.submit) {
    if (!oa || oa.status !== 'active') return adErr(res, 403, '公众号尚未通过审核，不能提交文章');
    const err = mpValidateArticleForSubmit(merged);
    if (err) return adErr(res, 400, err);
    merged.status = 'pending';
    merged.reviewNote = '';
  } else if (a.status === 'published') {
    // 已发布文章修改后重新进入审核
    merged.status = 'pending';
    merged.reviewNote = '';
  } else if (a.status === 'rejected') {
    merged.status = 'draft';
  }
  merged.updatedAt = new Date().toISOString();
  Object.assign(a, merged);
  saveDb(db);
  res.json({ ok: true, data: articleView(a) });
});
app.delete('/api/mp/articles/:id', requireAdAuth, (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '文章不存在');
  if (a.accountId !== req.adAccount.id) return adErr(res, 403, '无权操作该文章');
  db.articles = db.articles.filter((x) => x.id !== a.id);
  db.articleComments = db.articleComments.filter((c) => c.articleId !== a.id);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});
app.post('/api/mp/articles/:id/broadcast', requireAdAuth, (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '文章不存在');
  if (a.accountId !== req.adAccount.id) return adErr(res, 403, '无权操作该文章');
  const oa = db.officialAccounts.find((o) => o.id === a.oaId);
  if (!oa || oa.status !== 'active') return adErr(res, 403, '公众号状态异常，不能群发');
  if (!mpArticleVisible(a)) return adErr(res, 400, '只有已发布的文章可以群发');
  const quota = mpBroadcastQuota(oa);
  if (quota.remaining <= 0) {
    return adErr(res, 400, oa.type === 'service'
      ? '本月群发次数已用完（服务号每月 4 次）'
      : '今日群发次数已用完（订阅号每日 1 次）');
  }
  const tag = String((req.body && req.body.tag) || '').trim();
  let recipients = mpTotalFollowers(oa);
  if (tag) {
    const tagged = Object.entries(db.mpFollowerMeta)
      .filter(([k, v]) => k.startsWith(oa.id + ':') && (v.tags || []).includes(tag) && !v.blacklisted).length;
    recipients = Math.max(tagged, Math.round(recipients * (0.05 + 0.2 * seededRand('mpbt' + oa.id + tag))));
  }
  const rec = {
    id: nextId(db.mpBroadcasts), oaId: oa.id, articleId: a.id, articleTitle: a.title,
    tag, recipients, sentAt: new Date().toISOString(),
  };
  db.mpBroadcasts.push(rec);
  a.broadcastAt = rec.sentAt;
  saveDb(db);
  res.json({ ok: true, data: { broadcast: rec, quota: mpBroadcastQuota(oa) } });
});
app.get('/api/mp/broadcasts', requireAdAuth, (req, res) => {
  let list = db.mpBroadcasts.filter((x) => {
    const oa = db.officialAccounts.find((o) => o.id === x.oaId);
    return oa && oa.accountId === req.adAccount.id;
  });
  if (req.query.oaId) list = list.filter((x) => String(x.oaId) === String(req.query.oaId));
  res.json({ ok: true, data: list.slice().sort((a, b) => b.id - a.id) });
});

// ---- 公众号：素材库 ----
app.get('/api/mp/materials', requireAdAuth, (req, res) => {
  let list = db.mpMaterials.filter((m) => m.accountId === req.adAccount.id);
  if (req.query.oaId) list = list.filter((m) => String(m.oaId) === String(req.query.oaId));
  res.json({ ok: true, data: list.slice().sort((a, b) => b.id - a.id) });
});
app.post('/api/mp/materials', requireAdAuth, (req, res) => {
  const b = req.body || {};
  const oa = mpOwnOa(req, res, b.oaId);
  if (!oa) return;
  const url = String(b.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return adErr(res, 400, '素材链接应以 http:// 或 https:// 开头');
  const m = {
    id: nextId(db.mpMaterials), oaId: oa.id, accountId: req.adAccount.id,
    name: String(b.name || '').trim().slice(0, 40) || '图片素材', url,
    createdAt: new Date().toISOString(),
  };
  db.mpMaterials.push(m);
  saveDb(db);
  res.json({ ok: true, data: m });
});
app.delete('/api/mp/materials/:id', requireAdAuth, (req, res) => {
  const m = db.mpMaterials.find((x) => String(x.id) === req.params.id);
  if (!m) return adErr(res, 404, '素材不存在');
  if (m.accountId !== req.adAccount.id) return adErr(res, 403, '无权操作该素材');
  db.mpMaterials = db.mpMaterials.filter((x) => x.id !== m.id);
  saveDb(db);
  res.json({ ok: true, data: { deleted: true } });
});

// ---- 公众号：粉丝管理 ----
// 粉丝名册由模型生成（运营数据），标签/黑名单/备注为真实运营记录；公开页关注为真实记录。
const MP_NICK_A = ['小', '阿', '大', '老', '晨', '晚', '青', '白', '南', '北', '星', '月', '云', '风', '雨', '雪', '山', '海', '林', '子'];
const MP_NICK_B = ['明', '华', '强', '伟', '芳', '娜', '敏', '静', '磊', '洋', '艳', '杰', '涛', '雪', '晨', '子涵', '一诺', '欣怡', '浩然', '雨泽', '思远', '嘉琪', '文博', '晓彤', '天宇', '若曦', '子墨', '清扬', '安然', '乐天'];
function mpFollowerRoster(oa, limit) {
  const total = mpFollowersOn(oa, todayStr());
  const n = Math.min(limit || 200, total);
  const list = [];
  for (let i = 0; i < n; i++) {
    const r1 = seededRand('mpfl' + oa.id + '-' + i + 'a');
    const r2 = seededRand('mpfl' + oa.id + '-' + i + 'b');
    const r3 = seededRand('mpfl' + oa.id + '-' + i + 'c');
    const r4 = seededRand('mpfl' + oa.id + '-' + i + 'd');
    list.push({
      key: 's' + i,
      nickname: MP_NICK_A[Math.floor(r1 * MP_NICK_A.length)] + MP_NICK_B[Math.floor(r2 * MP_NICK_B.length)],
      region: AD_REGIONS[Math.floor(r4 * (AD_REGIONS.length - 1))],
      gender: r2 > 0.5 ? '男' : '女',
      followedAt: addDays(todayStr(), -Math.floor(Math.pow(r3, 1.6) * 180)),
      simulated: true,
    });
  }
  return list;
}
function mpFollowerList(oa) {
  const real = db.mpRealFollowers.filter((f) => f.oaId === oa.id).map((f) => ({
    key: 'r' + f.id, nickname: f.nickname || '简信用户', region: '', gender: '',
    followedAt: f.followedAt.slice(0, 10), simulated: false,
  }));
  const all = real.concat(mpFollowerRoster(oa, 200));
  return all.map((f) => {
    const meta = db.mpFollowerMeta[oa.id + ':' + f.key] || {};
    return { ...f, tags: meta.tags || [], blacklisted: !!meta.blacklisted, remark: meta.remark || '' };
  }).sort((a, b) => (a.followedAt < b.followedAt ? 1 : -1));
}
app.get('/api/mp/accounts/:id/followers', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  let list = mpFollowerList(oa);
  if (req.query.tag) list = list.filter((f) => f.tags.includes(req.query.tag));
  if (req.query.blacklisted === '1') list = list.filter((f) => f.blacklisted);
  if (req.query.q) list = list.filter((f) => f.nickname.includes(req.query.q) || f.remark.includes(req.query.q));
  const page = Math.max(1, Number(req.query.page) || 1);
  const pageSize = 20;
  const tags = (db.mpTags[oa.id] || []).map((name) => ({
    name,
    count: Object.entries(db.mpFollowerMeta)
      .filter(([k, v]) => k.startsWith(oa.id + ':') && (v.tags || []).includes(name)).length,
  }));
  res.json({
    ok: true,
    data: {
      total: mpTotalFollowers(oa), rosterTotal: list.length, page, pageSize,
      list: list.slice((page - 1) * pageSize, page * pageSize), tags,
    },
  });
});
app.put('/api/mp/accounts/:id/followers/:key', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const b = req.body || {};
  const k = oa.id + ':' + req.params.key;
  const meta = db.mpFollowerMeta[k] || { tags: [], blacklisted: false, remark: '' };
  if (Array.isArray(b.tags)) meta.tags = b.tags.map((t) => String(t).slice(0, 12)).filter(Boolean).slice(0, 10);
  if (b.blacklisted != null) meta.blacklisted = !!b.blacklisted;
  if (b.remark != null) meta.remark = String(b.remark).slice(0, 40);
  db.mpFollowerMeta[k] = meta;
  saveDb(db);
  res.json({ ok: true, data: meta });
});
app.post('/api/mp/accounts/:id/tags', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const name = String((req.body && req.body.name) || '').trim().slice(0, 12);
  if (!name) return adErr(res, 400, '请填写标签名称');
  db.mpTags[oa.id] = db.mpTags[oa.id] || [];
  if (db.mpTags[oa.id].includes(name)) return adErr(res, 409, '标签已存在');
  if (db.mpTags[oa.id].length >= 20) return adErr(res, 400, '最多创建 20 个标签');
  db.mpTags[oa.id].push(name);
  saveDb(db);
  res.json({ ok: true, data: db.mpTags[oa.id] });
});
app.delete('/api/mp/accounts/:id/tags/:name', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const name = decodeURIComponent(req.params.name);
  db.mpTags[oa.id] = (db.mpTags[oa.id] || []).filter((t) => t !== name);
  for (const [k, v] of Object.entries(db.mpFollowerMeta)) {
    if (k.startsWith(oa.id + ':') && v.tags) v.tags = v.tags.filter((t) => t !== name);
  }
  saveDb(db);
  res.json({ ok: true, data: db.mpTags[oa.id] });
});

// ---- 公众号：自定义菜单 / 自动回复 / 功能设置 ----
app.put('/api/mp/accounts/:id/menus', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const menus = Array.isArray(req.body && req.body.menus) ? req.body.menus : null;
  if (!menus) return adErr(res, 400, '菜单数据格式不正确');
  if (menus.length > 3) return adErr(res, 400, '一级菜单最多 3 个');
  const cleanItem = (it) => {
    const name = String((it && it.name) || '').trim().slice(0, 16);
    const type = it && it.type === 'article' ? 'article' : 'view';
    const url = String((it && it.url) || '').trim();
    const articleId = it && it.articleId ? Number(it.articleId) : null;
    if (!name) return { error: '菜单名称不能为空' };
    if (type === 'view' && url && !/^https?:\/\//i.test(url)) return { error: '菜单链接应以 http:// 或 https:// 开头' };
    if (type === 'article') {
      const art = db.articles.find((a) => a.id === articleId && a.oaId === oa.id && mpArticleVisible(a));
      if (!art) return { error: '菜单关联的文章不存在或未发布' };
    }
    return { name, type, url, articleId };
  };
  const cleaned = [];
  for (const m of menus) {
    const subs = Array.isArray(m.sub) ? m.sub : [];
    if (subs.length > 5) return adErr(res, 400, '二级菜单最多 5 个');
    const top = cleanItem(m);
    if (top.error) return adErr(res, 400, top.error);
    top.sub = [];
    for (const s of subs) {
      const sub = cleanItem(s);
      if (sub.error) return adErr(res, 400, sub.error);
      top.sub.push(sub);
    }
    cleaned.push(top);
  }
  oa.menus = cleaned;
  oa.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: oa.menus });
});
app.put('/api/mp/accounts/:id/autoreply', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const b = req.body || {};
  const keywords = Array.isArray(b.keywords) ? b.keywords : [];
  if (keywords.length > 50) return adErr(res, 400, '关键词规则最多 50 条');
  const cleaned = [];
  for (const k of keywords) {
    const keyword = String((k && k.keyword) || '').trim().slice(0, 30);
    const reply = String((k && k.reply) || '').trim().slice(0, 600);
    if (!keyword || !reply) return adErr(res, 400, '关键词和回复内容不能为空');
    cleaned.push({ keyword, reply });
  }
  oa.autoReply = {
    subscribe: String(b.subscribe || '').trim().slice(0, 600),
    keywords: cleaned,
    default: String(b.default || '').trim().slice(0, 600),
  };
  oa.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: oa.autoReply });
});
app.post('/api/mp/accounts/:id/autoreply/test', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const msg = String((req.body && req.body.message) || '').trim();
  const ar = oa.autoReply || { keywords: [] };
  const hit = (ar.keywords || []).find((k) => msg && msg.includes(k.keyword));
  res.json({
    ok: true,
    data: hit
      ? { matched: hit.keyword, reply: hit.reply }
      : { matched: null, reply: ar.default || '（未设置默认回复）' },
  });
});
app.put('/api/mp/accounts/:id/settings', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const b = req.body || {};
  oa.settings = oa.settings || { commentsEnabled: true, rewardEnabled: false };
  if (b.commentsEnabled != null) oa.settings.commentsEnabled = !!b.commentsEnabled;
  if (b.rewardEnabled != null) oa.settings.rewardEnabled = !!b.rewardEnabled;
  oa.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: oa.settings });
});

// ---- 公众号：留言管理 ----
app.get('/api/mp/comments', requireAdAuth, (req, res) => {
  let list = db.articleComments.filter((c) => {
    const oa = db.officialAccounts.find((o) => o.id === c.oaId);
    return oa && oa.accountId === req.adAccount.id;
  });
  if (req.query.oaId) list = list.filter((c) => String(c.oaId) === String(req.query.oaId));
  if (req.query.status) list = list.filter((c) => c.status === req.query.status);
  list = list.slice().sort((a, b) => b.id - a.id).map((c) => {
    const art = db.articles.find((a) => a.id === c.articleId);
    return { ...c, articleTitle: art ? art.title : '' };
  });
  res.json({ ok: true, data: list });
});
app.post('/api/mp/comments/:id/moderate', requireAdAuth, (req, res) => {
  const c = db.articleComments.find((x) => String(x.id) === req.params.id);
  if (!c) return adErr(res, 404, '留言不存在');
  const oa = db.officialAccounts.find((o) => o.id === c.oaId);
  if (!oa || oa.accountId !== req.adAccount.id) return adErr(res, 403, '无权操作该留言');
  const b = req.body || {};
  if (b.action === 'feature') c.status = 'featured';
  else if (b.action === 'approve') c.status = 'approved';
  else if (b.action === 'reject') c.status = 'rejected';
  else if (b.action === 'delete') {
    db.articleComments = db.articleComments.filter((x) => x.id !== c.id);
    saveDb(db);
    return res.json({ ok: true, data: { deleted: true } });
  } else if (b.action === 'reply') {
    c.reply = String(b.reply || '').trim().slice(0, 300);
    if (c.status === 'pending') c.status = 'approved';
  } else return adErr(res, 400, '未知操作');
  saveDb(db);
  res.json({ ok: true, data: c });
});

// ---- 公众号：数据统计 ----
app.get('/api/mp/accounts/:id/stats', requireAdAuth, (req, res) => {
  const oa = mpOwnOa(req, res, req.params.id);
  if (!oa) return;
  const days = [7, 14, 30].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
  const arts = db.articles.filter((a) => a.oaId === oa.id);
  const daily = [];
  for (let i = days - 1; i >= 0; i--) {
    const ds = addDays(todayStr(), -i);
    const reads = arts.reduce((s, a) => s + mpArticleReadsOn(a, oa, ds), 0);
    daily.push({
      date: ds,
      newFollowers: mpNewFollowers(oa, ds),
      unfollowers: mpUnfollowers(oa, ds),
      totalFollowers: mpFollowersOn(oa, ds) + mpRealFollowerCount(oa.id),
      reads,
      shares: Math.round(reads * 0.045),
      messages: Math.round(mpFollowersOn(oa, ds) * 0.004 * (0.5 + seededRand('mpmsg' + oa.id + ds))),
    });
  }
  const topArticles = arts.filter((a) => a.status === 'published').map(articleView)
    .sort((a, b) => b.reads - a.reads).slice(0, 10);
  const menuClicks = (oa.menus || []).map((m) => {
    let clicks = 0;
    for (let i = days - 1; i >= 0; i--) {
      const ds = addDays(todayStr(), -i);
      clicks += Math.round(mpFollowersOn(oa, ds) * 0.012 * (0.4 + seededRand('mpmc' + oa.id + m.name + ds)));
    }
    return { name: m.name, clicks };
  });
  res.json({ ok: true, data: { daily, topArticles, menuClicks } });
});

// ---- 公众号：读者公开接口 ----
app.post('/api/mp/oa/:id/follow', (req, res) => {
  const oa = db.officialAccounts.find((o) => String(o.id) === req.params.id);
  if (!oa || oa.status !== 'active') return adErr(res, 404, '公众号不存在');
  const nickname = String((req.body && req.body.nickname) || '').trim().slice(0, 20);
  if (nickname && db.mpRealFollowers.some((f) => f.oaId === oa.id && f.nickname === nickname)) {
    return res.json({ ok: true, data: { followers: mpTotalFollowers(oa), already: true } });
  }
  db.mpRealFollowers.push({
    id: nextId(db.mpRealFollowers), oaId: oa.id, nickname,
    followedAt: new Date().toISOString(),
  });
  saveDb(db);
  res.json({ ok: true, data: { followers: mpTotalFollowers(oa), already: false } });
});
app.post('/api/mp/articles/:id/like', (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a || !mpArticleVisible(a)) return adErr(res, 404, '文章不存在');
  a.likes = (a.likes || 0) + 1;
  saveDb(db);
  res.json({ ok: true, data: { likeCount: articleView(a).likeCount } });
});
app.get('/api/mp/articles/:id/comments', (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a || !mpArticleVisible(a)) return adErr(res, 404, '文章不存在');
  const list = db.articleComments
    .filter((c) => c.articleId === a.id && (c.status === 'featured' || c.status === 'approved'))
    .sort((x, y) => (y.status === 'featured') - (x.status === 'featured') || y.id - x.id)
    .map((c) => ({ id: c.id, nickname: c.nickname, content: c.content, reply: c.reply || '', featured: c.status === 'featured', createdAt: c.createdAt }));
  res.json({ ok: true, data: list });
});
app.post('/api/mp/articles/:id/comments', (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a || !mpArticleVisible(a)) return adErr(res, 404, '文章不存在');
  const oa = db.officialAccounts.find((o) => o.id === a.oaId);
  if (!oa || oa.status !== 'active') return adErr(res, 404, '公众号不存在');
  if (oa.settings && oa.settings.commentsEnabled === false) return adErr(res, 403, '该公众号已关闭留言');
  if (a.commentsEnabled === false) return adErr(res, 403, '该文章已关闭留言');
  const nickname = String((req.body && req.body.nickname) || '').trim().slice(0, 20);
  const content = String((req.body && req.body.content) || '').trim().slice(0, 300);
  if (!nickname) return adErr(res, 400, '请填写昵称');
  if (!content) return adErr(res, 400, '请填写留言内容');
  const c = {
    id: nextId(db.articleComments), articleId: a.id, oaId: oa.id, nickname, content,
    status: 'pending', reply: '', createdAt: new Date().toISOString(),
  };
  db.articleComments.push(c);
  saveDb(db);
  res.json({ ok: true, data: { id: c.id, message: '留言已提交，审核通过后展示' } });
});

// ---- 公众号：公开页面（主页 / 文章页）----
function mpEsc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function mpRenderContent(content) {
  // Markdown-lite：## 标题 / **加粗** / ![图](url) / [链接](url) / > 引用 / - 列表 / --- 分割线
  const lines = String(content || '').split(/\r?\n/);
  let html = '', inList = false;
  const inline = (s) => mpEsc(s)
    .replace(/!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, '<img src="$2" alt="$1" style="max-width:100%;border-radius:6px;display:block;margin:12px auto">')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener" style="color:#576b95;text-decoration:none">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { if (inList) { html += '</ul>'; inList = false; } continue; }
    if (line.startsWith('- ')) {
      if (!inList) { html += '<ul style="padding-left:22px;margin:10px 0">'; inList = true; }
      html += '<li style="margin:6px 0;line-height:1.75">' + inline(line.slice(2)) + '</li>';
      continue;
    }
    if (inList) { html += '</ul>'; inList = false; }
    if (line === '---') html += '<hr style="border:0;border-top:1px solid #e5e5e5;margin:22px 0">';
    else if (line.startsWith('### ')) html += '<h3 style="font-size:17px;margin:22px 0 10px;color:#222">' + inline(line.slice(4)) + '</h3>';
    else if (line.startsWith('## ')) html += '<h2 style="font-size:19px;margin:26px 0 12px;color:#222">' + inline(line.slice(3)) + '</h2>';
    else if (line.startsWith('> ')) html += '<blockquote style="margin:14px 0;padding:10px 16px;background:#f7f7f7;border-left:3px solid #07c160;color:#555;line-height:1.75">' + inline(line.slice(2)) + '</blockquote>';
    else if (/^!\[[^\]]*\]\(https?:\/\/[^)\s]+\)$/.test(line)) html += '<p style="margin:12px 0">' + inline(line) + '</p>';
    else html += '<p style="margin:12px 0;line-height:1.85;font-size:16px;color:#333">' + inline(line) + '</p>';
  }
  if (inList) html += '</ul>';
  return html;
}
function mpAvatarHTML(oa, size) {
  if (oa.avatarUrl) return `<img src="${mpEsc(oa.avatarUrl)}" alt="" style="width:${size}px;height:${size}px;border-radius:50%;object-fit:cover">`;
  return `<span style="display:inline-flex;width:${size}px;height:${size}px;border-radius:50%;background:#07c160;color:#fff;align-items:center;justify-content:center;font-size:${Math.round(size * 0.42)}px;font-weight:600">${mpEsc((oa.name || '简').charAt(0))}</span>`;
}
function mpPageShell(title, body) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${mpEsc(title)}</title><style>body{margin:0;font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;background:#f5f5f5;color:#222}a{color:#576b95;text-decoration:none}button{font-family:inherit;cursor:pointer}</style></head><body>${body}</body></html>`;
}
app.get('/mp/oa/:id', (req, res) => {
  const oa = db.officialAccounts.find((o) => String(o.id) === req.params.id);
  if (!oa || oa.status === 'pending' || oa.status === 'rejected') {
    return res.status(404).send(mpPageShell('公众号不存在', '<div style="max-width:640px;margin:80px auto;text-align:center;color:#888">公众号不存在或尚未通过审核</div>'));
  }
  if (oa.status === 'disabled') {
    return res.send(mpPageShell(oa.name, '<div style="max-width:640px;margin:80px auto;text-align:center;color:#888">该公众号已被平台停用</div>'));
  }
  const view = oaView(oa);
  const arts = db.articles.filter((a) => a.oaId === oa.id && mpArticleVisible(a))
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt)).map(articleView);
  const artList = arts.length ? arts.map((a) => `
    <a href="/mp/article/${a.id}" style="display:flex;gap:14px;background:#fff;padding:16px;border-radius:10px;margin:12px 0;color:#222">
      <span style="flex:1;min-width:0">
        <span style="display:block;font-size:16px;font-weight:600;line-height:1.45">${mpEsc(a.title)}</span>
        <span style="display:block;font-size:13px;color:#888;margin-top:6px;line-height:1.5">${mpEsc(a.digest || '')}</span>
        <span style="display:block;font-size:12px;color:#aaa;margin-top:8px">${a.publishedAt.slice(0, 10)} · 阅读 ${a.reads}</span>
      </span>
      ${a.coverUrl ? `<img src="${mpEsc(a.coverUrl)}" alt="" style="width:96px;height:72px;object-fit:cover;border-radius:6px;flex:none">` : ''}
    </a>`).join('')
    : '<div style="background:#fff;border-radius:10px;padding:36px;text-align:center;color:#999;margin:12px 0">暂无已发布文章</div>';
  const menus = (oa.menus || []).map((m, i) => {
    const href = m.type === 'article' && m.articleId ? '/mp/article/' + m.articleId : (m.url || '#');
    const subs = (m.sub || []).map((s) => {
      const sh = s.type === 'article' && s.articleId ? '/mp/article/' + s.articleId : (s.url || '#');
      return `<a href="${mpEsc(sh)}" style="display:block;padding:11px 8px;color:#333;font-size:14px;border-bottom:1px solid #f0f0f0">${mpEsc(s.name)}</a>`;
    }).join('');
    return `<span style="flex:1;position:relative;text-align:center">
      ${subs ? `<span id="submenu-${i}" style="display:none;position:absolute;bottom:52px;left:50%;transform:translateX(-50%);background:#fff;border:1px solid #e5e5e5;border-radius:8px;min-width:130px;box-shadow:0 4px 16px rgba(0,0,0,.1);z-index:5">${subs}</span>
      <button onclick="toggleSub(${i})" style="width:100%;height:50px;border:0;background:none;font-size:15px;color:#333">${mpEsc(m.name)}</button>`
      : `<a href="${mpEsc(href)}" style="display:flex;height:50px;align-items:center;justify-content:center;font-size:15px;color:#333">${mpEsc(m.name)}</a>`}
    </span>`;
  }).join('');
  res.send(mpPageShell(oa.name + ' - 简信公众号', `
  <div style="max-width:680px;margin:0 auto;padding:0 16px ${menus ? '76px' : '40px'}">
    <div style="background:#fff;border-radius:0 0 14px 14px;padding:28px 22px 22px;text-align:center;margin:0 -16px">
      ${mpAvatarHTML(oa, 72)}
      <div style="font-size:20px;font-weight:700;margin-top:12px">${mpEsc(oa.name)}${view.verified ? ' <span style="font-size:12px;color:#07c160;border:1px solid #07c160;border-radius:3px;padding:1px 5px;vertical-align:2px">企业认证</span>' : ''}</div>
      <div style="font-size:13px;color:#999;margin-top:6px">简信号：${mpEsc(oa.wxid)} · ${mpEsc(view.typeLabel)} · ${mpEsc(oa.category)}</div>
      <div style="font-size:14px;color:#666;margin-top:10px;line-height:1.6">${mpEsc(oa.intro || '')}</div>
      <div style="margin-top:16px">
        <button id="followBtn" onclick="follow()" style="background:#07c160;color:#fff;border:0;border-radius:6px;padding:9px 34px;font-size:15px">关注</button>
        <span style="font-size:13px;color:#999;margin-left:12px"><span id="followerCount">${view.followers}</span> 人关注</span>
      </div>
    </div>
    <div style="font-size:15px;font-weight:600;margin:20px 2px 4px">历史文章</div>
    ${artList}
    <div style="text-align:center;font-size:12px;color:#bbb;margin-top:26px">简信公众平台 · jianim.com</div>
  </div>
  ${menus ? `<div style="position:fixed;left:0;right:0;bottom:0;background:#f7f7f7;border-top:1px solid #e0e0e0;display:flex;max-width:680px;margin:0 auto">${menus}</div>` : ''}
  <script>
    function toggleSub(i){var el=document.getElementById('submenu-'+i);var open=el.style.display==='block';document.querySelectorAll('[id^="submenu-"]').forEach(function(x){x.style.display='none'});el.style.display=open?'none':'block';}
    var followed=localStorage.getItem('jx_follow_${oa.id}');
    if(followed){var b=document.getElementById('followBtn');b.textContent='已关注';b.style.background='#e8e8e8';b.style.color='#888';}
    function follow(){
      if(localStorage.getItem('jx_follow_${oa.id}'))return;
      fetch('/api/mp/oa/${oa.id}/follow',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
        .then(function(r){return r.json()}).then(function(j){
          if(j.ok){localStorage.setItem('jx_follow_${oa.id}','1');document.getElementById('followerCount').textContent=j.data.followers;
            var b=document.getElementById('followBtn');b.textContent='已关注';b.style.background='#e8e8e8';b.style.color='#888';}
        });
    }
  </script>`));
});
app.get('/mp/article/:id', (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a || !mpArticleVisible(a)) {
    return res.status(404).send(mpPageShell('文章不存在', '<div style="max-width:640px;margin:80px auto;text-align:center;color:#888">文章不存在或尚未发布</div>'));
  }
  const oa = db.officialAccounts.find((o) => o.id === a.oaId);
  if (!oa || oa.status !== 'active') {
    return res.status(404).send(mpPageShell('文章不存在', '<div style="max-width:640px;margin:80px auto;text-align:center;color:#888">文章不存在</div>'));
  }
  const view = articleView(a);
  const commentsOn = !(oa.settings && oa.settings.commentsEnabled === false) && a.commentsEnabled !== false;
  res.send(mpPageShell(a.title + ' - ' + oa.name, `
  <div style="max-width:677px;margin:0 auto;background:#fff;min-height:100vh;padding:28px 22px 60px;box-sizing:border-box">
    <h1 style="font-size:24px;line-height:1.4;margin:0 0 14px;color:#222">${mpEsc(a.title)}</h1>
    <div style="display:flex;align-items:center;gap:10px;font-size:14px;color:#999;margin-bottom:8px">
      <a href="/mp/oa/${oa.id}" style="display:flex;align-items:center;gap:8px;color:#576b95;font-weight:600">${mpAvatarHTML(oa, 30)}${mpEsc(oa.name)}</a>
      ${a.author ? `<span>${mpEsc(a.author)}</span>` : ''}
      <span>${a.publishedAt.slice(0, 10)}</span>
      <button id="followBtn" onclick="follow()" style="margin-left:auto;background:#07c160;color:#fff;border:0;border-radius:5px;padding:6px 18px;font-size:14px">关注</button>
    </div>
    ${a.coverUrl ? `<img src="${mpEsc(a.coverUrl)}" alt="" style="width:100%;border-radius:8px;margin:14px 0 4px">` : ''}
    <div style="margin-top:10px">${mpRenderContent(a.content)}</div>
    ${a.sourceUrl ? `<div style="margin-top:22px"><a href="${mpEsc(a.sourceUrl)}" target="_blank" rel="noopener">阅读原文</a></div>` : ''}
    <div style="display:flex;align-items:center;gap:18px;margin-top:30px;padding-top:18px;border-top:1px solid #f0f0f0;font-size:14px;color:#999">
      <span>阅读 ${view.reads}</span>
      <button id="likeBtn" onclick="like()" style="border:1px solid #e0e0e0;background:#fff;border-radius:16px;padding:5px 16px;font-size:14px;color:#666">👍 <span id="likeCount">${view.likeCount}</span></button>
      <span>分享 ${view.shares}</span>
    </div>
    ${commentsOn ? `
    <div style="margin-top:34px">
      <div style="font-size:16px;font-weight:600;margin-bottom:14px">留言</div>
      <div id="commentList" style="font-size:14px;color:#999">加载中…</div>
      <div style="margin-top:20px;background:#f7f7f7;border-radius:10px;padding:16px">
        <input id="cNick" placeholder="你的昵称" maxlength="20" style="width:100%;box-sizing:border-box;border:1px solid #e0e0e0;border-radius:6px;padding:9px 12px;font-size:14px;margin-bottom:10px">
        <textarea id="cContent" placeholder="写留言…" maxlength="300" rows="3" style="width:100%;box-sizing:border-box;border:1px solid #e0e0e0;border-radius:6px;padding:9px 12px;font-size:14px;resize:vertical"></textarea>
        <div style="text-align:right;margin-top:10px"><button onclick="postComment()" style="background:#07c160;color:#fff;border:0;border-radius:6px;padding:8px 26px;font-size:14px">发表留言</button></div>
        <div id="cMsg" style="font-size:13px;color:#07c160;margin-top:8px"></div>
      </div>
    </div>` : ''}
    <div style="text-align:center;font-size:12px;color:#bbb;margin-top:40px">简信公众平台 · jianim.com</div>
  </div>
  <script>
    function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
    var followed=localStorage.getItem('jx_follow_${oa.id}');
    if(followed){var b=document.getElementById('followBtn');b.textContent='已关注';b.style.background='#e8e8e8';b.style.color='#888';}
    function follow(){
      if(localStorage.getItem('jx_follow_${oa.id}'))return;
      fetch('/api/mp/oa/${oa.id}/follow',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
        .then(function(r){return r.json()}).then(function(j){
          if(j.ok){localStorage.setItem('jx_follow_${oa.id}','1');var b=document.getElementById('followBtn');b.textContent='已关注';b.style.background='#e8e8e8';b.style.color='#888';}
        });
    }
    function like(){
      if(localStorage.getItem('jx_like_${a.id}'))return;
      fetch('/api/mp/articles/${a.id}/like',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})
        .then(function(r){return r.json()}).then(function(j){
          if(j.ok){localStorage.setItem('jx_like_${a.id}','1');document.getElementById('likeCount').textContent=j.data.likeCount;
            document.getElementById('likeBtn').style.color='#07c160';document.getElementById('likeBtn').style.borderColor='#07c160';}
        });
    }
    ${commentsOn ? `
    function loadComments(){
      fetch('/api/mp/articles/${a.id}/comments').then(function(r){return r.json()}).then(function(j){
        var el=document.getElementById('commentList');
        if(!j.ok||!j.data.length){el.innerHTML='暂无精选留言，来写第一条吧';return;}
        el.innerHTML=j.data.map(function(c){
          return '<div style="padding:12px 0;border-bottom:1px solid #f5f5f5;color:#333">'
            +'<div style="font-size:13px;color:#576b95;font-weight:600">'+esc(c.nickname)+(c.featured?' <span style="color:#fa9d3b;font-weight:400">精选</span>':'')+'<span style="color:#bbb;font-weight:400;margin-left:8px">'+esc((c.createdAt||'').slice(0,10))+'</span></div>'
            +'<div style="margin-top:5px;line-height:1.65">'+esc(c.content)+'</div>'
            +(c.reply?'<div style="margin-top:8px;background:#f7f7f7;border-radius:6px;padding:9px 12px;font-size:13px;color:#666">作者回复：'+esc(c.reply)+'</div>':'')
            +'</div>';
        }).join('');
      });
    }
    loadComments();
    function postComment(){
      var nick=document.getElementById('cNick').value.trim();
      var content=document.getElementById('cContent').value.trim();
      var msg=document.getElementById('cMsg');
      if(!nick){msg.style.color='#e64340';msg.textContent='请填写昵称';return;}
      if(!content){msg.style.color='#e64340';msg.textContent='请填写留言内容';return;}
      fetch('/api/mp/articles/${a.id}/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({nickname:nick,content:content})})
        .then(function(r){return r.json()}).then(function(j){
          if(j.ok){msg.style.color='#07c160';msg.textContent=j.data.message;document.getElementById('cContent').value='';}
          else{msg.style.color='#e64340';msg.textContent=j.error||'发表失败';}
        });
    }` : ''}
  </script>`));
});

// ---- 公众号：平台管理 ----
app.get('/api/admin/mp/overview', requireAuth, (req, res) => {
  res.json({
    ok: true,
    data: {
      accounts: db.officialAccounts.length,
      pendingAccounts: db.officialAccounts.filter((o) => o.status === 'pending').length,
      activeAccounts: db.officialAccounts.filter((o) => o.status === 'active').length,
      articles: db.articles.length,
      pendingArticles: db.articles.filter((a) => a.status === 'pending').length,
      publishedArticles: db.articles.filter((a) => mpArticleVisible(a)).length,
      totalFollowers: db.officialAccounts.reduce((s, o) => s + mpTotalFollowers(o), 0),
      totalReads: db.articles.reduce((s, a) => s + mpArticleReads(a, db.officialAccounts.find((o) => o.id === a.oaId)), 0),
      comments: db.articleComments.length,
      broadcasts: db.mpBroadcasts.length,
    },
  });
});
app.get('/api/admin/mp/accounts', requireAuth, (req, res) => {
  const order = { pending: 0, active: 1, rejected: 2, disabled: 3 };
  const list = db.officialAccounts.slice()
    .sort((a, b) => (order[a.status] - order[b.status]) || b.id - a.id)
    .map((oa) => {
      const acct = db.adAccounts.find((a) => a.id === oa.accountId);
      return { ...oaView(oa), accountEmail: acct ? acct.email : '', accountCompany: acct ? acct.company : '' };
    });
  res.json({ ok: true, data: list });
});
app.post('/api/admin/mp/accounts/:id/review', requireAuth, (req, res) => {
  const oa = db.officialAccounts.find((o) => String(o.id) === req.params.id);
  if (!oa) return adErr(res, 404, '公众号不存在');
  const b = req.body || {};
  if (b.action === 'disable') { oa.status = 'disabled'; oa.reviewNote = String(b.note || '已被平台停用').slice(0, 200); }
  else if (b.action === 'enable') { oa.status = 'active'; oa.reviewNote = ''; }
  else if (b.approve) {
    oa.status = 'active';
    oa.reviewNote = '';
    if (!oa.approvedAt) {
      oa.approvedAt = new Date().toISOString();
      oa.seedFollowers = 800 + Math.floor(seededRand('mpseed' + oa.id) * 4200);
    }
  } else {
    oa.status = 'rejected';
    oa.reviewNote = String(b.note || '资料不符合开通规范').slice(0, 200);
  }
  oa.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: oaView(oa) });
});
app.get('/api/admin/mp/articles', requireAuth, (req, res) => {
  const order = { pending: 0, published: 1, draft: 2, rejected: 3, offline: 4 };
  const list = db.articles.slice()
    .sort((a, b) => (order[a.status] - order[b.status]) || b.id - a.id)
    .map((a) => {
      const acct = db.adAccounts.find((x) => x.id === a.accountId);
      return { ...articleView(a), accountEmail: acct ? acct.email : '' };
    });
  res.json({ ok: true, data: list });
});
app.post('/api/admin/mp/articles/:id/review', requireAuth, (req, res) => {
  const a = db.articles.find((x) => String(x.id) === req.params.id);
  if (!a) return adErr(res, 404, '文章不存在');
  const b = req.body || {};
  if (b.action === 'offline') {
    a.status = 'offline';
    a.reviewNote = String(b.note || '已被平台下线').slice(0, 200);
  } else if (b.approve) {
    a.status = 'published';
    a.reviewNote = '';
    const sched = a.scheduledAt ? new Date(a.scheduledAt) : null;
    a.publishedAt = (sched && sched > new Date()) ? sched.toISOString() : new Date().toISOString();
  } else {
    a.status = 'rejected';
    a.reviewNote = String(b.note || '内容不符合发布规范').slice(0, 200);
  }
  a.updatedAt = new Date().toISOString();
  saveDb(db);
  res.json({ ok: true, data: articleView(a) });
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
  res.send(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>简信 JianXin API</title><style>body{font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;max-width:720px;margin:60px auto;padding:0 20px;color:#222}h1{color:#07c160}a{color:#07c160}code{background:#f2f2f2;padding:2px 6px;border-radius:4px}</style></head><body><h1>简信 JianXin API</h1><p>简信（jianim.com）公开 API 与管理后台服务。官网：<a href="https://jianxin.onrender.com/">jianxin.onrender.com</a></p><ul><li><a href="/api/docs">接口文档 /api/docs</a></li><li><a href="/api/health">健康检查 /api/health</a></li><li><a href="/api/home">首页数据 /api/home</a></li><li><a href="/admin">管理后台 /admin</a></li><li><a href="/ads/advertiser">广告主后台 /ads/advertiser</a></li><li><a href="/ads/publisher">流量主后台 /ads/publisher</a></li><li><a href="/mp/console">公众平台后台 /mp/console</a></li></ul><p>管理后台：<a href="/admin">/admin</a>（密码在 Render 环境变量 ADMIN_PASSWORD 中设置）。</p></body></html>`);
});
app.get(['/admin', '/admin/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get(['/ads/advertiser', '/ads/advertiser/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'advertiser.html')));
app.get(['/ads/publisher', '/ads/publisher/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'publisher.html')));
app.get(['/mp/console', '/mp/console/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'mp.html')));
app.get('/sdk/jianxin-ads.js', (req, res) => {
  res.set('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(__dirname, 'public', 'sdk', 'jianxin-ads.js'));
});
app.get(['/sdk/demo', '/sdk/demo/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'sdk', 'demo.html')));
app.get(['/sdk/docs', '/sdk/docs/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'sdk', 'docs.html')));
app.get(['/sdk/moments', '/sdk/moments/'], (req, res) => res.sendFile(path.join(__dirname, 'public', 'sdk', 'moments.html')));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`jianxin-admin listening on ${PORT}`));
