# 简信 JianXin API + Admin 管理平台

独立的 Node.js 应用（Express + JSON 文件存储），可部署到 Render 免费 Web Service。
数据与原来 Muse 里的「简信管理平台」一致：7 个平台、5 条更新日志、20 个生态产品、
3 个特色版本、6 个内容页面、4 条常见问题，全部来自 `data/seed.json`（从管理平台原样导出）。

## 目录

```
jianxin-admin/
  package.json        仅依赖 express
  server.js           API + 管理后台 + 静态页面
  render.yaml         Render Web Service 配置（name: jianxin-admin，免费计划）
  public/admin.html   管理后台单页应用（中文）
  data/seed.json      初始种子数据（真实内容）
  data/db.json        运行期数据（首次启动由 seed.json 生成，之后所有修改都写在这里）
```

## 部署到 Render（免费 Web Service）

1. 在 GitHub 新建公开仓库 **jianxin-admin**（账号 qq627758895），把本目录全部文件推到 `main` 分支。
2. 打开 Render Dashboard → New → **Web Service** → 连接 `qq627758895/jianxin-admin` 仓库。
3. Render 会自动读取 `render.yaml`：Name `jianxin-admin`，Runtime Node，Build `npm install`，Start `node server.js`，Plan **Free**。
4. 环境变量（render.yaml 已预填，可在 Render Dashboard → Environment 里改）：
   - `ADMIN_PASSWORD`：管理后台密码，在 Render Dashboard → Environment 里设置，不要写进仓库。
   - `PORT`：Render 自动注入，不用手动填。
   - `NODE_ENV=production`
5. 部署成功后地址为 `https://jianxin-admin.onrender.com`：
   - 首页 `/`：服务说明页
   - 接口文档 `/api/docs`
   - 管理后台 `/admin`

注意：Render 免费 Web Service 的文件系统在**重启后保留、重新部署后会重置**。
后台改过的内容存在 `data/db.json` 里，服务重启不会丢；但每次从 GitHub 重新部署，
`db.json` 会被 `seed.json` 重新初始化（改动丢失）。如需长期保留，请在 Render 里给该
服务挂一块 Persistent Disk，并把环境变量 `DATA_DIR` 指向磁盘挂载路径（例如
`/var/data`，同时把 `data/seed.json` 也复制过去，或在磁盘上保留一份 seed）。

## 管理后台（/admin）

- 登录：管理密码（Render 环境变量 ADMIN_PASSWORD 中设置），登录后 token 有效 12 小时。
- 8 个栏目：总览、平台版本、更新日志、生态产品、特色版本、内容页面、常见问题、站点设置，
  另有 API 密钥、调用日志、接口文档。
- 列表支持新增、编辑、排序（↑↓）、发布 / 下线、删除（删除前会确认）。
- 编辑表单：版本号、名称、标题等是普通输入框；功能列表等复杂字段用 JSON 文本框，
  更新内容用“每行一条”的文本框，内容页面正文直接填 HTML。
- 总览有 14 天 API 调用趋势、热门接口和最近调用。

## 公开 API（全部 JSON，CORS 已开启）

| 接口 | 说明 |
|---|---|
| `GET /api/health` | 健康检查 |
| `GET /api/site` | 站点信息 |
| `GET /api/home` | 首页全量数据（site + platforms + headlines + extras + products） |
| `GET /api/platforms` | 已发布平台列表 |
| `GET /api/platforms/:key` | 单个平台详情（android / ios / harmony / windows / macos / linux / web） |
| `GET /api/releases` | 已发布更新日志 |
| `GET /api/products` | 已发布生态产品 |
| `GET /api/extras` | 已发布特色版本（watch / car / keyboard） |
| `GET /api/pages/:key` | 单个内容页面（about / security / terms / rules / support / privacy） |
| `GET /api/faqs` | 已发布常见问题 |
| `GET /api/docs` | 接口文档（JSON） |

可选鉴权：请求头 `X-API-Key: jx_live_...`。不传也可以读；传了无效密钥返回 401。
密钥在管理后台「API 密钥」里创建，完整密钥只显示一次，服务器只存前缀和哈希。
每次公开接口调用都会记日志（时间 / 接口 / 状态，保留最近 200 条），可在后台「调用日志」查看。

管理接口（需登录）：`POST /api/admin/login`、`GET /api/admin/dashboard`、
`GET/POST/PUT/DELETE /api/admin/{platforms|releases|products|extras|pages|faqs}`、
`POST /api/admin/:collection/:id/move`、`GET/PUT /api/admin/settings`、
`GET/POST/DELETE /api/admin/api-keys`、`GET /api/admin/logs`、`POST /api/admin/logs/clear`。
除登录外均需 `Authorization: Bearer <token>`。

## 官网接线（下一步）

官网 https://jianxin.onrender.com/ 目前调的是 Muse 管理平台的内部接口，
上线后会显示「API 暂不可达，当前显示内置数据」。要让官网读这套新 API，
需把官网首页的 API 地址改成新服务，例如：

- 首页数据：`https://jianxin-admin.onrender.com/api/home`
- 平台详情：`https://jianxin-admin.onrender.com/api/platforms/windows`
- 更新日志：`https://jianxin-admin.onrender.com/api/releases`
- 常见问题：`https://jianxin-admin.onrender.com/api/faqs`
- 内容页面：`https://jianxin-admin.onrender.com/api/pages/about`

改完后在管理后台改版本号并发布，刷新官网即可看到更新。注意 Render 免费版
首次访问会有约 30–60 秒冷启动，官网的同步逻辑需保留“超时回退内置数据”。

## 本地运行

```bash
npm install
ADMIN_PASSWORD=你的管理密码 PORT=3000 node server.js
# 打开 http://localhost:3000/admin
```
