# Spark Pass API 参考

基础地址：

```text
生产：https://passport.spark-app.store
本地：http://localhost:3000
```

机器可读定义：[`openapi.yaml`](openapi.yaml)

## 通用约定

### 认证

- 浏览器 Session Cookie：`spark_pass_session`
- Cookie 属性：`HttpOnly`、`SameSite=Lax`、生产环境 `Secure`
- 所有 `/api/me/*` 与 `/api/auth/logout` 需要有效 Session
- `/api/admin/*` 还需要 `users.is_admin = true`

### CSRF

登录：

1. `GET /api/auth/csrf` 获取 `csrfToken` 并写入 `spark_pass_csrf` Cookie。
2. `POST /api/auth/login` 同时携带 Cookie 和 `X-CSRF-Token`。

登录后的写操作：

- 从 `spark_pass_csrf` Cookie 读取 Token。
- 请求头携带 `X-CSRF-Token`。
- 删除、修改、退出、撤销授权都需要 CSRF。

### 错误格式

```json
{ "error": "invalid_credentials" }
```

需要说明时：

```json
{
  "error": "invalid_request",
  "message": "At least one redirect URI is required."
}
```

### 分页

管理接口支持：

```text
?page=1&pageSize=20
```

响应：

```json
{ "total": 42, "page": 1, "pageSize": 20 }
```

### 审计

所有管理员请求写入 `admin.api_access`。
管理员领域操作额外写入具体 action，例如：

- `client.created`
- `client.updated`
- `client.secret_rotated`
- `admin.user_updated`
- `admin.consent_revoked`
- `signing_key.rotated`

## 健康检查

### GET /api/health

存活检查。

```json
{ "status": "ok", "service": "spark-pass-api", "timestamp": "..." }
```

### GET /api/health/ready

就绪检查，验证 PostgreSQL 与 Redis。

- `200`：`{ "status": "ready", "database": true, "redis": true }`
- `503`：`{ "status": "not_ready" }`

## 认证

### GET /api/auth/csrf

签发登录用双提交 CSRF Token。

响应：

```json
{ "csrfToken": "..." }
```

### POST /api/auth/login

请求：

```json
{
  "identification": "username_or_email",
  "password": "password"
}
```

要求：

- `spark_pass_csrf` Cookie
- `X-CSRF-Token`

成功：

```json
{
  "user": {
    "id": "uuid",
    "username": "example",
    "displayName": "example",
    "email": "user@example.com",
    "emailVerified": true,
    "avatarUrl": "https://bbs.spark-app.store/assets/avatars/...png",
    "isAdmin": false,
    "status": "active",
    "createdAt": "..."
  },
  "csrfToken": "..."
}
```

失败：

| 状态 | error                 | 说明                 |
| ---- | --------------------- | -------------------- |
| 400  | `invalid_request`     | 参数缺失             |
| 401  | `invalid_credentials` | 用户不存在或密码错误 |
| 403  | `account_suspended`   | 账户被封禁           |
| 403  | `invalid_csrf`        | CSRF 失败            |
| 409  | `identity_conflict`   | 身份映射冲突         |
| 429  | `rate_limited`        | 触发 IP/账户限流     |
| 502  | `flarum_unavailable`  | Flarum Bridge 不可用 |

### POST /api/auth/logout

要求 Session + CSRF。

响应：

```json
{ "status": "logged_out" }
```

同时清除 Spark Pass Session 与 OIDC SSO Cookie。

### GET /api/auth/session

要求 Session。

```json
{ "user": { "...": "..." } }
```

## 个人中心

### GET /api/me

同 `/api/auth/session`。

### GET /api/me/sessions

```json
{
  "sessions": [
    {
      "id": "uuid",
      "userAgent": "Mozilla/5.0 ...",
      "current": true,
      "createdAt": "...",
      "lastSeenAt": "...",
      "idleExpiresAt": "..."
    }
  ]
}
```

### DELETE /api/me/sessions/:id

要求 CSRF。

```json
{ "status": "revoked" }
```

### POST /api/me/sessions/revoke-all

要求 CSRF。

```json
{ "status": "revoked", "count": 3 }
```

### GET /api/me/applications

```json
{
  "applications": [
    {
      "id": "consent-uuid",
      "clientId": "sp-...",
      "name": "Spark Store",
      "description": "...",
      "scopes": ["openid", "profile", "email"],
      "grantedAt": "...",
      "clientActive": true
    }
  ]
}
```

### DELETE /api/me/applications/:id

要求 CSRF。

```json
{ "status": "revoked" }
```

## 管理后台

管理接口统一要求：

- 管理员 Session
- 写操作需要 CSRF
- 每次请求写入 `admin.api_access`

### Clients

| 方法   | 路径                            | 说明                          |
| ------ | ------------------------------- | ----------------------------- |
| GET    | `/api/admin/clients`            | 列表，`?includeArchived=true` |
| GET    | `/api/admin/clients/:id`        | 详情                          |
| POST   | `/api/admin/clients`            | 创建                          |
| PATCH  | `/api/admin/clients/:id`        | 修改                          |
| POST   | `/api/admin/clients/:id/secret` | 轮换 Secret                   |
| DELETE | `/api/admin/clients/:id`        | 归档                          |

创建请求：

```json
{
  "name": "Spark Store",
  "description": "Spark 商店",
  "clientType": "confidential",
  "allowedScopes": ["openid", "profile", "email", "offline_access"],
  "redirectUris": ["https://store.example.com/callback"]
}
```

创建/轮换响应中的 `client_secret` 只出现一次。

回调地址限制：

- 绝对 HTTPS
- 仅 localhost 允许 HTTP
- 禁止通配符、片段、URL 凭据

### Users

| 方法  | 路径                                   | 说明                    |
| ----- | -------------------------------------- | ----------------------- |
| GET   | `/api/admin/users`                     | `?query=&status=&page=` |
| GET   | `/api/admin/users/:id`                 | 详情、身份、会话、授权  |
| PATCH | `/api/admin/users/:id`                 | `{ "isAdmin": true }`   |
| POST  | `/api/admin/users/:id/revoke-sessions` | 撤销会话与 OIDC Token   |

管理员不能取消自己的管理员权限。

### Consents

| 方法   | 路径                      | 说明                                 |
| ------ | ------------------------- | ------------------------------------ |
| GET    | `/api/admin/consents`     | `?userId=&clientId=&includeRevoked=` |
| DELETE | `/api/admin/consents/:id` | 撤销授权并删除对应 OIDC 产物         |

### 日志

| 方法 | 路径                    | 说明                              |
| ---- | ----------------------- | --------------------------------- |
| GET  | `/api/admin/audit-logs` | `?action=&actorUserId=&from=&to=` |
| GET  | `/api/admin/login-logs` | 仅 `auth.login*`                  |

### Webhook

| 方法 | 路径                            | 说明                  |
| ---- | ------------------------------- | --------------------- |
| GET  | `/api/admin/webhook-events`     | `?status=&eventType=` |
| GET  | `/api/admin/webhook-events/:id` | 含 payload            |

### 签名密钥

| 方法 | 路径                                 | 说明              |
| ---- | ------------------------------------ | ----------------- |
| GET  | `/api/admin/signing-keys`            | 列表（不含私钥）  |
| POST | `/api/admin/signing-keys/rotate`     | 生成新 RS256 密钥 |
| POST | `/api/admin/signing-keys/:id/retire` | 退役旧密钥        |

### 系统状态

`GET /api/admin/system/status`

```json
{
  "status": "ok",
  "database": true,
  "redis": true,
  "issuer": "https://passport.spark-app.store",
  "version": "0.1.0",
  "node": "v22.18.0",
  "uptimeSeconds": 120,
  "counts": {
    "users": 10,
    "activeSessions": 4,
    "clients": 2,
    "activeConsents": 3,
    "failedWebhooks": 0,
    "activeSigningKeys": 1
  },
  "lastWebhook": null
}
```

## Flarum Webhook 接收

`POST /internal/webhooks/flarum`

请求头：

```text
X-Spark-Pass-Event
X-Spark-Pass-Timestamp
X-Spark-Pass-Request-Id
X-Spark-Pass-Signature
```

签名：

```text
HMAC-SHA256(secret, timestamp + "." + rawBody)
```

事件：

- `user.created`
- `user.updated`
- `user.suspended`
- `user.unsuspended`
- `user.deleted`

响应：

- `202`：处理成功
- `200`：重复事件（幂等）
- `400`：payload 非法
- `401`：签名/时间戳错误

## OIDC 端点

标准 OIDC 端点见：

- [OIDC 接入指南](oidc-integration.md)
- Discovery：`/.well-known/openid-configuration`
- JWKS：`/jwks`
