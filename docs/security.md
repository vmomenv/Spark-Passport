# Spark Pass 安全说明

## 1. 信任边界

```text
浏览器
  │ HTTPS
  ▼
Spark Pass（OIDC Provider + 业务 API）
  │ HMAC-signed server-to-server
  ▼
Flarum Bridge（Flarum 扩展）
  │
  ▼
Flarum 用户表 / 密码哈希
```

- Flarum 是身份权威源。
- Spark Pass 是认证中心，使用本地 UUID 作为 `sub`。
- 接入应用只通过 OIDC 接口，不接触 Flarum。
- Bridge 密钥只存在于 Spark Pass 与 Flarum 服务端。

## 2. 密码与凭据

- Spark Pass 不保存 Flarum 明文密码或密码哈希。
- Bridge 调用 Flarum `User::checkPassword()`，只返回布尔结果。
- 密码只通过 HTTPS + HMAC 请求发送一次。
- 密码不写日志、不进入 Token、不进入 Webhook。
- Client Secret 只保存 SHA-256 哈希 + AES-256-GCM 密文。
- `CLIENT_SECRET_ENCRYPTION_KEY` 必须独立备份；丢失后已存 Client Secret 不可恢复。

## 3. Session

- 服务端 Session Token 32 字节随机值。
- 数据库只保存 SHA-256 哈希。
- Cookie：`HttpOnly`、`SameSite=Lax`、生产 `Secure`、`Path=/`。
- 闲置 7 天、绝对 30 天。
- 登录成功创建新 Session，并撤销旧 Session，防止 Session Fixation。
- 用户封禁/删除时撤销全部 Session 与 OIDC 产物。
- 退出登录清除 Spark Pass 与 OIDC SSO Cookie。

## 4. CSRF

- 登录使用双提交 Cookie：`spark_pass_csrf` + `X-CSRF-Token`。
- 登录后的写操作校验 Header Token 与数据库中的 Session CSRF 哈希。
- 只读 GET 不要求 CSRF。
- OIDC `/token`、`/revoke`、`/introspect` 不使用 Cookie 认证，按 OAuth Client 认证。

## 5. 限流

- 登录：Redis 账户维度 + IP 维度。
- 默认账户 10 次 / 15 分钟，IP 20 次 / 15 分钟。
- 被限流时不会调用 Flarum。
- 生产 Nginx 额外限制：
  - 登录 `10r/m`
  - OIDC 端点 `120r/m`
- 如前置 CDN/WAF，必须正确配置真实 IP，否则 IP 限流失效。

## 6. OIDC

- 强制 Authorization Code + PKCE S256。
- 禁止 Implicit、Password Grant。
- Authorization Code 60 秒、单次消费。
- Access Token 15 分钟。
- Refresh Token 30 天、轮换、重用检测。
- ID Token RS256，私钥存 `signing_keys`，公钥通过 JWKS 发布。
- Redirect URI 精确匹配，禁止通配符。
- Client Secret 只用于服务端认证，公共客户端使用 `none` + PKCE。
- 用户封禁时删除 Grant/Token/Session。

## 7. Flarum Bridge

- 所有请求 HMAC-SHA256 签名。
- 签名覆盖时间戳、请求 ID、方法、路径、请求体哈希。
- 时间戳 ±300 秒。
- 请求 ID 防重放。
- 密钥至少 32 字符。
- 未签名请求返回 401，不会到达密码校验。
- Bridge 不返回 Flarum Access Token。
- Bridge 不复制密码哈希。

## 8. Webhook

- HMAC-SHA256 签名，覆盖 `timestamp + "." + rawBody`。
- 时间戳 ±300 秒。
- `UNIQUE(provider, external_event_id)` 幂等。
- 失败事件保留 `failed` 状态。
- 用户封禁/删除会撤销 Session、Grant、Access/Refresh Token。
- Webhook 接收器不信任 payload 中的任意字段，先验签再解析。

## 9. 管理后台

- 管理员权限独立于 Flarum 用户组（`users.is_admin`）。
- 所有 `/api/admin/*` 经过 Session + 管理员检查。
- 写操作需要 CSRF。
- 每次访问写入 `admin.api_access`。
- 领域操作写入具体审计日志。
- 禁止管理员取消自己的管理员权限。
- 管理后台不返回 Secret 哈希或密文。

## 10. 日志

不记录：

- 密码
- 完整 Access/Refresh Token
- Session Cookie
- Client Secret
- 完整 Webhook 签名密钥

日志包含：

- method / path / status / duration
- 审计动作、操作者、目标对象
- Webhook 事件 ID、状态、尝试次数

## 11. HTTP 安全头

应用侧 Helmet 提供：

- CSP
- HSTS
- X-Content-Type-Options
- X-Frame-Options
- Referrer-Policy
- Cross-Origin-* 策略

生产 Nginx 额外设置 HSTS、Frame、nosniff、Permissions-Policy。

## 12. 部署安全

- PostgreSQL / Redis 不暴露公网。
- 生产禁止默认密码和示例密钥。
- 启动前执行 `pnpm prod:check`。
- TLS 1.2/1.3。
- 证书与私钥目录不提交 git。
- 数据库备份包含 `signing_keys` 和加密后的 Client Secret。
- 加密密钥必须单独安全备份。

## 13. 依赖安全

```bash
pnpm audit --prod
```

当前通过 `pnpm.overrides` 修复 Prisma 传递依赖的 ReDoS / deepmerge 漏洞。
升级依赖后必须重新运行审计与全部测试。

## 14. 应急响应

怀疑密钥泄漏时：

1. 轮换 `FLARUM_BRIDGE_SECRET` 与 `FLARUM_WEBHOOK_SECRET`。
2. 同步更新 Flarum `config.php` 并重启。
3. 轮换 `SESSION_SECRET`，使所有 Session 失效。
4. 在 `/admin/keys` 轮换签名密钥，退役旧密钥。
5. 撤销可疑 OAuth Client Secret。
6. 检查 `/admin/login-logs`、`/admin/audit-logs`、`/admin/webhooks`。
7. 必要时重置管理员密码/撤销管理员权限。
8. 从备份恢复并保留证据。

## 15. 已知限制

- RP-Initiated Logout 的 `post_logout_redirect_uri` 尚未在管理 API 单独暴露。
- 生产 Webhook 需要 Spark Pass 有公网 HTTPS 地址。
- 公共 SPA 的 Refresh Token 持久化需要 BFF 或安全存储方案。
- 管理审计日志目前不会自动归档，长期运行需配置清理策略。
