# Spark Pass 生产部署

目标域名：`https://passport.spark-app.store`

## 1. 前置条件

- Linux 主机、Docker 24+、Docker Compose v2
- 域名 A/AAAA 记录指向服务器
- 可用 TLS 证书（Let's Encrypt）
- 至少 2 GB 内存、10 GB 可用磁盘
- 已部署可访问的 Flarum 1.8，并安装 `spark-pass-bridge`

## 2. 生产环境变量

复制 `.env.example` 为 `.env`，至少修改：

```dotenv
NODE_ENV=production
APP_URL=https://passport.spark-app.store
OIDC_ISSUER=https://passport.spark-app.store
POSTGRES_DB=spark_pass
POSTGRES_USER=spark_pass
POSTGRES_PASSWORD=<强随机密码>
DATABASE_URL=postgresql://spark_pass:<密码>@db:5432/spark_pass?schema=public
REDIS_URL=redis://redis:6379
SESSION_SECRET=<openssl rand -hex 32>
FLARUM_WEBHOOK_SECRET=<openssl rand -hex 32>
FLARUM_BRIDGE_URL=https://bbs.spark-app.store
FLARUM_BRIDGE_SECRET=<openssl rand -hex 32>
CLIENT_SECRET_ENCRYPTION_KEY=<openssl rand -hex 32>
```

要求：

- 所有 Secret ≥ 32 字符，互不相同。
- `CLIENT_SECRET_ENCRYPTION_KEY` 为 64 位小写十六进制。
- 生产环境禁止 `change-me`、local 测试密码或默认密码。
- `.env` 权限 `chmod 600`，不得提交。

## 3. TLS

把证书放到：

```
deploy/certs/live/passport.spark-app.store/fullchain.pem
deploy/certs/live/passport.spark-app.store/privkey.pem
```

`deploy/nginx/spark-pass-https.conf` 已配置：

- HTTP → HTTPS 301
- TLS 1.2/1.3
- HSTS、`X-Content-Type-Options`、`X-Frame-Options: DENY`、Referrer-Policy
- 登录接口限流 `10r/m`，OIDC 端点 `120r/m`
- 静态前端与 API/OIDC 分流

证书续期后重载 Nginx：

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec nginx nginx -s reload
```

## 4. 预检

```bash
set -a; . ./.env; set +a
pnpm prod:check
```

检查内容：生产模式、HTTPS URL、Secret 长度与占位符、加密密钥格式、数据库与 Redis 连通性。

## 5. 构建与启动

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml config
docker compose -f docker-compose.yml -f docker-compose.prod.yml build
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

API 容器启动时自动执行 `prisma migrate deploy`。

健康检查：

```bash
curl -fsS https://passport.spark-app.store/api/health
curl -fsS https://passport.spark-app.store/api/health/ready
curl -fsS https://passport.spark-app.store/.well-known/openid-configuration
```

## 6. 初始管理员与 Client

管理员必须已经在 Spark Pass 登录过一次：

```bash
pnpm admin:grant <用户名或邮箱>
```

创建接入应用使用管理后台 `/admin/apps`，或使用种子脚本。

## 7. 备份与恢复

备份（PostgreSQL 自定义格式 + SHA-256）：

```bash
./deploy/backup/backup.sh
# 默认写入 backups/，保留 30 天
```

恢复：

```bash
./deploy/backup/restore.sh backups/spark-pass-<timestamp>.dump
```

恢复会停止 API、覆盖数据库并重新启动 API。恢复后执行：

```bash
curl -fsS https://passport.spark-app.store/api/health/ready
```

`signing_keys` 与加密后的 Client Secret 都在数据库中，因此数据库备份同时覆盖 OIDC
签名密钥与客户端凭据。但 `CLIENT_SECRET_ENCRYPTION_KEY` 不在数据库，必须单独安全备份，
否则恢复后无法解密 Client Secret。

## 8. 密钥管理

- `SESSION_SECRET`：Session Cookie / OIDC Cookie 签名密钥。
- `CLIENT_SECRET_ENCRYPTION_KEY`：AES-256-GCM 加密 Client Secret，丢失不可恢复。
- `FLARUM_BRIDGE_SECRET`：Spark Pass → Flarum 请求签名。
- `FLARUM_WEBHOOK_SECRET`：Flarum → Spark Pass Webhook 签名。
- RS256 签名密钥：数据库 `signing_keys`，在 `/admin/keys` 轮换。

轮换 OIDC 签名密钥：先生成新密钥，旧密钥继续发布；等待旧 Token 过期后再退役。
不要把私钥写入日志、工单或聊天工具。

## 9. 日志与监控

- API：JSON 行日志，包含 method/path/status/duration，不记录密码、Token、Cookie。
- Nginx：`nginx-logs` volume 保存 access/error 日志。
- 审计：`/admin/audit-logs`、`/admin/login-logs`。
- 健康：`/api/health`（存活）、`/api/health/ready`（数据库 + Redis）。
- 建议监控：健康检查、5xx 比例、登录失败率、Webhook failed 数量、磁盘与备份成功。

## 10. 限流

- Spark Pass 登录：Redis 账户/IP 双重限制。
- Nginx：登录接口与 OIDC 端点独立 `limit_req`。
- 如前置 CDN/WAF，配置 `real_ip` 后再依赖 IP 限流。

## 11. 安全测试

```bash
pnpm audit --prod
pnpm test
pnpm test:e2e
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm test:sso
```

## 12. 升级与回滚

```bash
git pull
pnpm install --frozen-lockfile
pnpm test
pnpm build
docker compose ... build
docker compose ... up -d
```

回滚应用镜像前先确认数据库迁移是否向后兼容；必要时用备份恢复数据库。
