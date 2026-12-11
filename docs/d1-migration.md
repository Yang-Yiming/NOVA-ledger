# Cloudflare Pages Functions + D1 迁移与部署指南

本项目已通过 `LedgerStore` 接口新增 **Cloudflare Pages Functions + D1** 后端适配器，并与现有 Supabase 后端并存（可通过 `?backend=d1` / `?backend=supabase` 随时灰度对照，无破坏性变更）。

## 1. 创建 D1 数据库并建表

推荐使用 `apac` 区域提示以贴近深圳 / 香港写入，并在 Cloudflare Dashboard 中开启 **Read Replication（auto）** 让加州等海外地区自动就近读副本（服务端已通过 D1 Sessions API + `X-D1-Bookmark` 保证读写因果一致）：

```bash
npx wrangler d1 create nova-ledger --location apac
npx wrangler d1 execute nova-ledger --remote --file=migrations/0001_init.sql
```

在 Cloudflare Pages 项目 **Settings → Bindings** 中添加 D1 绑定：
- Variable name: `DB`
- D1 database: `nova-ledger`

（也可复制 `wrangler.toml.example` 为 `wrangler.toml` 并填入 `database_id` 用于本地 `wrangler pages dev` 联调。）

## 2. 配置鉴权 Secret（隐藏数据库凭据）

生成加盐 PBKDF2 密码哈希与 Token 签名密钥：

```bash
bun scripts/d1-hash-password.ts "<一个足够长的共享密码>"
```

将输出的两个变量填入 Cloudflare Pages **Settings → Environment variables（勾选 Encrypt / Secret）**：
- `LEDGER_PASSWORD_HASH`
- `LEDGER_TOKEN_SECRET`

前端不再包含任何数据库凭据，用户输入密码后请求同源 `POST /api/auth` 换取 HMAC-SHA256 签名 Bearer Token。

## 3. 绑定自定义域名

为避免 `pages.dev` 在国内网络出现阻断或高延迟，请务必在 Cloudflare Pages **Custom domains** 绑定一个自定义子域名（如 `ledger.example.com`），前端与 `/api/*` 自动同源，无额外 CORS 预检。

## 4. 一次性数据迁移与核对

从 Supabase 导出全量记录并生成幂等 SQL：

```bash
SUPABASE_URL=https://xxx.supabase.co SUPABASE_ANON_KEY=xxx \
  bun scripts/migrate-supabase-to-d1.ts --out migrations/seed-from-supabase.sql

npx wrangler d1 execute nova-ledger --remote --file=migrations/seed-from-supabase.sql
```

脚本会打印总条数与 `summarize(txs)` 的收入/支出/结余基准，请打开 `https://<自定义域名>/?backend=d1` 核对总条数与总结余完全一致。

## 5. 灰度观察与切换默认后端

- 灰度期：默认仍走 Supabase，可通过 `?backend=d1` 实测深圳 / 香港 / 加州三地延迟与读写一致性。
- 正式切换：在 Cloudflare Pages 环境变量中设置 `VITE_BACKEND=d1` 并重新部署（切换后仍可随时通过 `?backend=supabase` 临时对照旧库）。
