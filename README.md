# Spark Pass · 星火通行证

Spark Pass 是星火社区生态的统一身份认证中心（Identity Provider）。用户使用现有
Flarum 账户登录，其他项目通过标准 OAuth 2.0 / OpenID Connect 接入，不直接接触
Flarum 密码或内部认证逻辑。

> 当前已实现 Flarum 账户登录、服务端 Session、设备管理、退出登录，以及标准
> OpenID Connect Provider（Authorization Code + PKCE）。OAuth Client 管理后台与
> 完整授权页面仍在后续阶段。

## 技术栈

| 层            | 技术                    | 版本                          |
| ------------- | ----------------------- | ----------------------------- |
| 运行时        | Node.js                 | 22.18.0（要求 `>=22.12 <25`） |
| 包管理        | pnpm Workspaces         | 10.14.0                       |
| 后端          | Express                 | 5.3.0                         |
| OIDC          | oidc-provider（ESM）    | 9.16.0                        |
| 校验          | Zod                     | 4.6.7                         |
| ORM           | Prisma / @prisma/client | 6.19.3                        |
| 数据库        | PostgreSQL              | 17（Docker 镜像）             |
| 缓存          | Redis                   | 7（Docker 镜像）              |
| 前端          | React / React DOM       | 19.3.1                        |
| 构建          | Vite                    | 8.4.1                         |
| 样式          | Tailwind CSS            | 4.3.5                         |
| 路由          | React Router DOM        | 7.18.7                        |
| 数据请求      | TanStack Query          | 5.108.4                       |
| 单元/集成测试 | Vitest                  | 5.1.2                         |
| E2E           | Playwright              | 1.65.2                        |
| 语言          | TypeScript              | 5.9.3                         |

### 版本选择说明

- `oidc-provider@9.16.0` 是 ESM-only 包，因此后端使用 ESM + NodeNext 模块解析。
- `prisma@latest` 当前指向 8.x 预发布版本，生产项目固定使用稳定版 `6.19.3`。
- `typescript@latest` 已到 7.x，但 `typescript-eslint@8.74.0` 要求 `<6.1.0`，
  因此固定 TypeScript 5.9.3。
- `react-router@8` 要求 Node `>=22.22.0`，当前运行时为 22.18.0，因此使用
  兼容的 `react-router-dom@7.18.7`。
- 依赖版本全部精确锁定，`pnpm-lock.yaml` 必须提交。

## 目录结构

```text
Spark-Passport/
├── apps/
│   ├── api/                 # Express API，OIDC Provider 将在阶段五接入
│   └── web/                 # React + Vite 前端
├── packages/
│   ├── database/            # Prisma Schema、Migration、数据库客户端
│   └── shared/              # 跨端共享常量与类型
├── deploy/
│   └── nginx/               # 反向代理与 SPA 配置
├── docs/                    # 架构与开发路线
├── tests/e2e/               # Playwright 测试
├── docker-compose.yml
├── playwright.config.ts
├── pnpm-workspace.yaml
└── AGENTS.md
```

## 本地开发

### 前置条件

- Node.js 22.18.0（`nvm use` 会读取 `.nvmrc`）
- pnpm 10.x（`corepack enable` 后可自动使用 `packageManager` 指定的版本）
- Docker 与 Docker Compose（用于 PostgreSQL / Redis）

### 启动步骤

```bash
# 1. 安装依赖
pnpm install

# 2. 准备环境变量（不要提交 .env）
cp .env.example .env
# 修改 DATABASE_URL、SESSION_SECRET 等值

# 3. 启动 PostgreSQL 与 Redis（开发环境暴露本机端口）
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis

# 4. 生成 Prisma Client 并执行迁移
pnpm db:generate
pnpm db:migrate

# 5. 同时启动 API（3000）与 Web（5173）
pnpm dev
```

健康检查：`curl http://localhost:3000/api/health`

### 常用命令

| 命令                                    | 说明                             |
| --------------------------------------- | -------------------------------- |
| `pnpm dev`                              | 并行启动 API 与前端开发服务器    |
| `pnpm build`                            | 按依赖顺序构建所有 workspace     |
| `pnpm typecheck`                        | 严格类型检查                     |
| `pnpm lint`                             | ESLint                           |
| `pnpm format:check`                     | Prettier 检查                    |
| `pnpm test`                             | Vitest 单元/集成测试             |
| `pnpm test:e2e`                         | Playwright E2E（需要先构建 Web） |
| `pnpm db:generate`                      | 生成 Prisma Client               |
| `pnpm db:migrate`                       | 开发环境创建并应用迁移           |
| `pnpm db:deploy`                        | 生产环境应用迁移                 |
| `pnpm exec playwright install chromium` | 下载 Playwright 管理的 Chromium  |

如果尚未下载 Playwright 浏览器，可临时使用系统 Chrome：
`PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm test:e2e`。

### 集成测试（真实 PostgreSQL）

用户与外部身份映射的集成测试需要真实 PostgreSQL，未设置 `TEST_DATABASE_URL` 时自动跳过：

```bash
docker compose -f docker-compose.test.yml up -d
export TEST_DATABASE_URL='postgresql://spark_pass:spark_pass_test@localhost:55432/spark_pass_test?schema=public'
DATABASE_URL="$TEST_DATABASE_URL" pnpm --filter @spark-pass/database exec prisma migrate deploy
TEST_DATABASE_URL="$TEST_DATABASE_URL" pnpm test
```

测试会清空测试库中的 `users` 及其级联数据，**不要指向开发或生产数据库**。
覆盖场景：首次登录创建、重复登录幂等、8 路并发首次登录、资料同步、已验证邮箱关联、
未验证邮箱拒绝关联、重复邮箱冲突。

### 环境变量

见 `.env.example`。关键项：

- `DATABASE_URL`：PostgreSQL 连接串。
- `REDIS_URL`：Redis 连接串。
- `SESSION_SECRET`：至少 32 字符，用 `openssl rand -hex 32` 生成。
- `OIDC_ISSUER`：OIDC Issuer，生产环境为 `https://passport.spark-app.store`。
- `APP_URL`：前端地址；OIDC 交互会跳转到 `${APP_URL}/authorize`。
- `FLARUM_WEBHOOK_SECRET`：接收 Flarum Webhook 的 HMAC 密钥，至少 32 字符。
- `FLARUM_BRIDGE_URL`：Flarum 站点地址，例如 `https://bbs.spark-app.store`。
- `FLARUM_BRIDGE_SECRET`：调用 Flarum Bridge 的 HMAC 密钥，至少 32 字符。
- `CLIENT_SECRET_ENCRYPTION_KEY`：64 位十六进制（32 字节）AES-256-GCM 密钥，用于加密
  数据库中的 OAuth Client Secret。
- `POSTGRES_PASSWORD`：Docker Compose 必填，生产环境禁止使用示例值。

## Docker Compose

`docker-compose.yml` 定义 `db`、`redis`、`api`、`web`、`nginx` 五个服务。
PostgreSQL 与 Redis 只在内部网络可见，不映射公网端口。Nginx 默认监听宿主机
`8080` 端口（`HTTP_PORT` 可覆盖），生产环境应由外层 TLS 终止后转发。

```bash
cp .env.example .env
# 设置强密码与 SESSION_SECRET
docker compose config        # 校验配置
docker compose up -d --build
curl http://localhost:8080/api/health
```

当前 Nginx 未配置 TLS 证书，HTTPS 在阶段十完成。

## 数据库结构（阶段一）

业务表：

- `users`：Spark Pass 本地用户，UUID 主键。
- `external_identities`：外部身份映射，唯一约束 `(provider, external_id)`。
- `oauth_clients` / `oauth_client_redirect_uris`：OAuth Client 与回调地址。
- `oauth_consents`：用户授权记录。
- `login_sessions`：服务端 SSO 会话，保存 Session Token 哈希。
- `audit_logs`：管理操作与安全审计。
- `webhook_events`：Flarum Webhook 幂等记录。
- `signing_keys`：JWT 签名密钥。
- `oidc_payloads`：oidc-provider PostgreSQL Adapter 的通用载荷存储。

完整定义见 `packages/database/prisma/schema.prisma`，迁移文件见
`packages/database/prisma/migrations/`。

## Flarum Bridge

`flarum-extension/spark-pass-bridge` 是 Flarum 1.x 扩展，已基于 Flarum
**v1.8.22** 源码实现：

- `POST /api/spark-pass/authenticate`：调用 `UserRepository::findByIdentification`
  与 `User::checkPassword`，不读取密码哈希。
- `GET /api/spark-pass/users/:id`：返回用户资料。
- `GET /api/spark-pass/users/:id/status`：返回 `active` / `suspended`。
- HMAC-SHA256 请求签名、±300 秒时间戳窗口、请求 ID 防重放。
- `user.created` / `updated` / `suspended` / `unsuspended` / `deleted` 签名 Webhook，
  最多重试 3 次。
- 接收端 `POST /internal/webhooks/flarum` 校验签名并按事件 ID 幂等入库。

安装包生成：

```bash
./scripts/package-bridge.sh
# 输出：artifacts/spark-pass-bridge.tar.gz 与 .sha256
```

安装与配置见
[`flarum-extension/spark-pass-bridge/README.md`](flarum-extension/spark-pass-bridge/README.md)，
源码依据见 [`docs/flarum-bridge-research.md`](docs/flarum-bridge-research.md)。

```bash
pnpm test:bridge   # PHP 纯逻辑测试，无需 Flarum
pnpm lint:php      # PHP 语法检查
```

当前环境未安装 Composer/Flarum，因此尚未在真实 Flarum 实例中执行扩展集成测试；
扩展 README 提供了完整联调清单。

## 登录与会话

已实现：

- `GET /api/auth/csrf`：登录页双提交 CSRF。
- `POST /api/auth/login`：通过 Flarum Bridge 验证密码，创建服务端 Session。
- `POST /api/auth/logout`：撤销当前 Session 并清除 Cookie。
- `GET /api/auth/session`、`GET /api/me`：当前用户资料。
- `GET /api/me/sessions`：登录设备列表。
- `DELETE /api/me/sessions/:id`：撤销单个设备。
- `POST /api/me/sessions/revoke-all`：撤销全部会话。

安全策略：

- Session Token 只以 SHA-256 哈希存入数据库；Cookie 为 `HttpOnly`、`SameSite=Lax`，
  生产环境启用 `Secure`。
- 闲置 7 天、绝对 30 天过期，支持滑动续期。
- 登录失败统一响应，不泄露账户是否存在。
- Redis 限流：IP 20 次 / 15 分钟，账户 10 次 / 15 分钟。
- 登录、失败、封禁、退出、设备撤销均写入 `audit_logs`。
- 用户封禁/删除时撤销全部 Session，Session 校验也会拒绝非 active 用户。

前端页面：`/login` 与 `/account`（账户资料与登录设备管理）。

## OpenID Connect Provider

Issuer：`OIDC_ISSUER`，生产环境为 `https://passport.spark-app.store`。

已实现端点：

- `GET /.well-known/openid-configuration`
- `GET /jwks`
- `GET /auth`（Authorization Code Flow）
- `POST /token`
- `GET /userinfo`
- `POST /revoke`
- `POST /introspect`
- `GET|POST /session/end`
- `GET /interaction/:uid`、`POST /interaction/:uid/complete`（登录/授权交互）

协议能力：

- PKCE S256 强制启用，Authorization Code 60 秒、单次消费。
- Access Token 15 分钟，Refresh Token 30 天并强制轮换，重用会撤销整条授权链。
- RS256 ID Token，JWKS 公钥发布，签名密钥持久化到 `signing_keys`。
- `openid` / `profile` / `email` / `offline_access` Scope。
- 完整 PostgreSQL Adapter（`oidc_payloads`）：`upsert`、`find`、`findByUid`、
  `findByUserCode`、`consume`、`destroy`、`revokeByGrantId`，包含过期、单次消费与
  Grant 撤销语义。
- Client Secret 使用 AES-256-GCM 加密存储，数据库不保存明文。

初始化一个本地 OIDC Client：

```bash
pnpm oidc:seed-client
```

该命令只显示一次 Client Secret，数据库中保存的是加密值与哈希。

### 本地 Flarum 联调

本地已实测 Flarum 1.8.19 + PHP 8.4 + MariaDB。安装步骤、Bridge 冒烟测试与
完整 OIDC 链路脚本见
[`deploy/local-flarum/README.md`](deploy/local-flarum/README.md)。

```bash
pnpm test:flarum       # 真实 Flarum Bridge 认证测试
pnpm test:fullstack    # 真实登录 + OIDC 全链路（需 DEMO_CLIENT_SECRET）
```

## 前端页面

所有正式功能页面均连接真实 API，不使用静态假数据：

| 路由                    | 功能                                        |
| ----------------------- | ------------------------------------------- |
| `/login`                | Flarum 账户登录，支持安全的 `returnTo` 回跳 |
| `/authorize?uid=...`    | OIDC 授权页：应用信息、Scope、同意/拒绝     |
| `/authorize/denied`     | 拒绝授权结果页，自动返回应用                |
| `/logout`               | 退出确认与结果页，同时清除 OIDC SSO Cookie  |
| `/account`              | 个人中心总览                                |
| `/account/applications` | 已授权应用列表与撤销                        |
| `/account/sessions`     | 登录设备管理与撤销                          |

页面使用 React、Tailwind CSS、shadcn/ui 风格组件，中文优先并适配移动端。

## 管理后台

访问 `/admin`，需要 Spark Pass 管理员权限（`pnpm admin:grant`）。所有 `/api/admin/*`
请求都会经过 Session、管理员权限与 CSRF 检查，并写入 `admin.api_access` 审计。

页面：

- `/admin`：运行概览与关键计数
- `/admin/users`、`/admin/users/:id`：用户搜索、详情、管理员授予、撤销会话
- `/admin/apps`：OAuth Client 创建、启停、Secret 轮换、归档
- `/admin/consents`：用户授权查看与撤销
- `/admin/login-logs`、`/admin/audit-logs`：登录与安全审计日志
- `/admin/webhooks`：Flarum Webhook 接收/失败日志
- `/admin/keys`：RS256 签名密钥轮换与退役
- `/admin/status`：数据库、Redis、Issuer、计数与最近 Webhook

管理 API：

- `GET /api/admin/users`、`GET/PATCH /api/admin/users/:id`
- `POST /api/admin/users/:id/revoke-sessions`
- `GET /api/admin/consents`、`DELETE /api/admin/consents/:id`
- `GET /api/admin/audit-logs`、`GET /api/admin/login-logs`
- `GET /api/admin/webhook-events`、`GET /api/admin/webhook-events/:id`
- `GET /api/admin/signing-keys`、`POST /api/admin/signing-keys/rotate`、
  `POST /api/admin/signing-keys/:id/retire`
- `GET /api/admin/system/status`

## OAuth Client 管理 API

管理员权限独立于 Flarum 用户组。首次授权管理员：

```bash
pnpm admin:grant <用户名或邮箱>
```

> 用户必须先登录过一次 Spark Pass，本地才会存在对应记录。

管理接口（全部需要管理员 Session + CSRF）：

| 方法   | 路径                            | 说明                                  |
| ------ | ------------------------------- | ------------------------------------- |
| GET    | `/api/admin/clients`            | 列表，`?includeArchived=true` 含归档  |
| GET    | `/api/admin/clients/:id`        | 详情                                  |
| POST   | `/api/admin/clients`            | 创建，Secret 仅本次返回               |
| PATCH  | `/api/admin/clients/:id`        | 名称、描述、Scope、回调地址、启用状态 |
| POST   | `/api/admin/clients/:id/secret` | 轮换 Secret，仅本次返回               |
| DELETE | `/api/admin/clients/:id`        | 归档并停用                            |

安全约束：

- 不返回 Secret 哈希或密文；Secret 只在创建/轮换响应中出现一次。
- 数据库保存 SHA-256 哈希 + AES-256-GCM 密文，不保存明文。
- 回调地址必须为绝对 HTTPS；仅 localhost/127.0.0.1 允许 HTTP；拒绝通配符。
- Scope 只能是 `openid`、`profile`、`email`、`offline_access`，且必须包含 `openid`。
- 公共客户端不签发 Secret，轮换返回 `400 public_client_no_secret`。
- 所有变更写入 `audit_logs`：创建、更新、轮换、归档、拒绝访问。
- 变更后自动重建 oidc-provider，Client 无需重启 API 即可生效。

## 接入 Demo

仓库提供两个独立 OIDC 客户端：

- `demo/web-app`：Express + `openid-client`，机密客户端，服务端 Session。
- `demo/spa`：Vite + `oidc-client-ts`，公共客户端，强制 PKCE。
- `demo/linux-app`：Linux 原生公共客户端，系统浏览器 + 回环回调 + PKCE。

```bash
DEMO_WEB_CLIENT_SECRET='<32+ 字符随机值>' pnpm demo:seed
pnpm demo:web
pnpm demo:spa
pnpm demo:linux
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm test:sso
```

E2E 覆盖：真实 Flarum 登录 → Web Demo PKCE/UserInfo → SPA 免密 SSO → SPA
PKCE/UserInfo。详见 [`demo/README.md`](demo/README.md)。

## 生产部署

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

包含 HTTPS Nginx、限流、健康检查、PostgreSQL/Redis 内网隔离、备份恢复脚本与生产预检。

- [部署文档](docs/deployment.md)
- [上线检查清单](docs/go-live-checklist.md)

```bash
pnpm prod:check                  # 生产环境预检
./deploy/backup/backup.sh        # 数据库备份
./deploy/backup/restore.sh FILE  # 数据库恢复
```

## 安全约定

- 不保存 Flarum 明文密码或密码哈希。
- 不在代码、文档或日志中写入真实密钥、Token、Session Cookie。
- 环境变量通过 `.env` 注入，`.env` 已被 `.gitignore` 忽略。
- 生产环境启动时必须显式提供 `POSTGRES_PASSWORD` 与 `SESSION_SECRET`。
- 登录、Session 与 OIDC Provider 均已实现，敏感值不写入普通日志。

## 文档

- [文档索引](docs/README.md)
- [OIDC 接入指南](docs/oidc-integration.md)
- [接入 Skill（给 AI Agent）](skills/spark-pass-oidc-integration/SKILL.md)
- [部署文档](docs/deployment.md)
- [上线检查清单](docs/go-live-checklist.md)
- [API 参考](docs/api.md)
- [OpenAPI 3.1](docs/openapi.yaml)
- [开发文档](docs/development.md)
- [安全说明](docs/security.md)
- [架构说明](docs/architecture.md)
- [开发路线](docs/development-roadmap.md)
- [项目规范](AGENTS.md)
