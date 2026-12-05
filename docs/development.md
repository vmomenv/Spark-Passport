# Spark Pass 开发文档

## 1. 环境要求

- Node.js 22.18+（`.nvmrc`）
- pnpm 10+
- Docker / Docker Compose
- PostgreSQL 17、Redis 7（Compose 提供）
- Flarum 1.8 + `spark-pass-bridge`（真实登录时）
- PHP 8.0+（仅 Bridge 扩展）

```bash
nvm use
corepack enable
pnpm install
```

## 2. 目录结构

```text
apps/
  api/          Express + oidc-provider
  web/          React + Vite + Tailwind
packages/
  database/     Prisma Schema、迁移、Client
  shared/       Scope、TTL 等共享常量
demo/
  web-app/      confidential OIDC Demo
  spa/          public OIDC Demo + PKCE
flarum-extension/
  spark-pass-bridge/
deploy/
  nginx/        HTTP / HTTPS 配置
  backup/       备份恢复脚本
  certs/        TLS 证书（git 忽略）
docs/
skills/
tests/e2e/
```

后端模块：

```text
auth        登录、Session、限流、CSRF、审计
oidc        Provider、Adapter、交互页、密钥
users       用户服务
identities  外部身份映射
webhooks    Flarum Webhook
clients/admin  管理 API
```

## 3. 本地启动

```bash
cp .env.example .env
# 修改数据库、Redis、Flarum Bridge 密钥等

docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis
pnpm db:generate
pnpm db:migrate
pnpm dev
```

本地地址：

- Web：http://localhost:5173
- API：http://localhost:3000
- PostgreSQL：localhost:5432
- Redis：localhost:6379

`docker-compose.dev.yml` 只用于开发，暴露 DB/Redis 端口；生产不要使用。

## 4. 环境变量

核心变量：

| 变量                           | 说明                             |
| ------------------------------ | -------------------------------- |
| `APP_URL`                      | 前端地址，OIDC 交互跳转使用      |
| `OIDC_ISSUER`                  | OIDC Issuer                      |
| `DATABASE_URL`                 | PostgreSQL                       |
| `REDIS_URL`                    | Redis                            |
| `SESSION_SECRET`               | Cookie 签名                      |
| `FLARUM_BRIDGE_URL`            | Flarum 地址                      |
| `FLARUM_BRIDGE_SECRET`         | Spark Pass → Flarum HMAC         |
| `FLARUM_WEBHOOK_SECRET`        | Flarum → Spark Pass HMAC         |
| `CLIENT_SECRET_ENCRYPTION_KEY` | 64 hex，加密 OAuth Client Secret |

生产预检：

```bash
set -a; . ./.env; set +a
pnpm prod:check
```

## 5. 数据库

Prisma Schema：

```text
packages/database/prisma/schema.prisma
```

迁移：

```bash
pnpm db:migrate          # 开发
pnpm db:deploy           # 生产
pnpm --filter @spark-pass/database exec prisma migrate status
```

重置本地数据库（会清空数据）：

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml down -v
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis
pnpm db:deploy
```

然后重新创建演示 Client：

```bash
DEMO_WEB_CLIENT_SECRET='<32+字符>' pnpm demo:seed
```

## 6. 管理员

用户必须先通过 Spark Pass 登录一次，数据库中存在记录后：

```bash
ADMIN_IDENTIFICATION=username_or_email pnpm admin:grant
```

脚本会读取项目根 `.env`。

新数据库默认没有管理员，`/admin` 会返回 403。

## 7. Flarum Bridge

扩展源码：

```text
flarum-extension/spark-pass-bridge
```

打包：

```bash
./scripts/package-bridge.sh
# artifacts/spark-pass-bridge.tar.gz
```

本地 Flarum 安装：

- 安装、启用 `spark-pass-bridge`
- 在 Flarum 根 `config.php` 设置 `spark-pass` 密钥
- 详情见 `deploy/local-flarum/README.md`

验证：

```bash
pnpm bridge:probe
```

- `200/404`：签名通过
- `401/503`：密钥缺失或不匹配

## 8. OIDC Client

通过 `/admin/apps` 创建，或脚本：

```bash
DEMO_WEB_CLIENT_SECRET='<32+字符>' pnpm demo:seed
```

Client 在 API 启动时加载；创建/轮换后需重启 API。

## 9. 测试

### 单元/集成

```bash
pnpm test
```

需要真实 PostgreSQL + Redis 的集成测试：

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d db redis
export TEST_DATABASE_URL='postgresql://spark_pass:<密码>@localhost:5432/spark_pass_test?schema=public'
export TEST_REDIS_URL='redis://localhost:6379'

# 建议使用独立测试库
createdb ...
DATABASE_URL="$TEST_DATABASE_URL" pnpm --filter @spark-pass/database exec prisma migrate deploy
TEST_DATABASE_URL="$TEST_DATABASE_URL" TEST_REDIS_URL="$TEST_REDIS_URL" pnpm test
```

Bridge 纯逻辑：

```bash
pnpm test:bridge
pnpm lint:php
```

### E2E

```bash
pnpm build
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm test:e2e
```

真实跨项目 SSO：

```bash
DEMO_TEST_USERNAME='<真实测试账户>' \
DEMO_TEST_PASSWORD='<密码>' \
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome \
pnpm test:sso
```

不要提交真实密码。

### 生产预检

```bash
pnpm prod:check
```

## 10. Demo 客户端

```bash
pnpm demo:web   # http://localhost:4101
pnpm demo:spa   # http://localhost:4102
```

Web Demo 使用 `openid-client`，SPA 使用 `oidc-client-ts` + PKCE。
详见 `demo/README.md`。

## 11. 调试

- API：`/api/health`、`/api/health/ready`
- Discovery：`/.well-known/openid-configuration`
- JWKS：`/jwks`
- 管理后台：`/admin`
- 审计：`/admin/audit-logs`
- Webhook：`/admin/webhooks`
- 签名密钥：`/admin/keys`

常见问题：

| 问题             | 排查                                            |
| ---------------- | ----------------------------------------------- |
| 登录 502         | Bridge 不可达、密钥错误、Flarum 超时            |
| Bridge 503       | `bridge_secret` 未配置                          |
| 授权 400         | Client 禁用、回调地址不匹配                     |
| 无 Refresh Token | 未请求 `offline_access` 或未带 `prompt=consent` |
| 登录后回登录页   | Session Cookie / 前端交互缓存                   |
| 管理 API 403     | 用户不是管理员                                  |

## 12. 代码规范

- TypeScript strict
- ESM + NodeNext
- 模块化，不把业务塞进单个文件
- 密码、Token、Cookie 不写日志
- 安全逻辑必须有测试
- 不 Mock 真实认证
- 新增 API 同步更新 `docs/api.md` 与 `docs/openapi.yaml`
- 新增环境变量更新 `.env.example` 与部署文档
