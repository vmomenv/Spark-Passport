# Spark Pass Bridge（Flarum 1.x）

Flarum 1.x 扩展，为 Spark Pass 提供：

- 用户名/邮箱 + 密码认证（调用 Flarum 原生 `checkPassword`）
- 用户资料查询
- 用户状态查询（含封禁状态）
- 签名 Webhook：创建、更新、封禁、解封、删除
- HMAC 请求鉴权、时间戳校验、防重放

不读取或复制 Flarum 密码哈希，不创建模拟登录 Token。

## 兼容性

- Flarum `^1.8.0`（基于 v1.8.22 源码验证）
- PHP `^8.0`
- 建议启用 `flarum/suspend` 以接收封禁/解封事件
- Webhook 接收端：Spark Pass API

源码依据见 [`docs/flarum-bridge-research.md`](../../docs/flarum-bridge-research.md)。

## 安装

将本目录放到 Flarum 根目录的 `extensions/spark-pass-bridge`，然后：

```bash
cd /path/to/flarum
php flarum extension:enable spark-pass/flarum-bridge
php flarum cache:clear
```

或使用 Composer path repository：

```json
{
  "repositories": [
    {
      "type": "path",
      "url": "../Spark-Passport/flarum-extension/spark-pass-bridge",
      "options": { "symlink": true }
    }
  ]
}
```

```bash
composer require spark-pass/flarum-bridge:@dev
php flarum extension:enable spark-pass/flarum-bridge
```

## 配置

编辑 Flarum 根目录 `config.php`，加入三个键（不要提交真实密钥）：

```php
'spark-pass' => [
    'bridge_secret' => '至少 32 字符的随机密钥',
    'webhook_secret' => '另一个独立密钥，至少 32 字符',
    'webhook_url' => 'https://passport.spark-app.store/internal/webhooks/flarum',
],
```

生成密钥：

```bash
openssl rand -hex 32
```

`bridge_secret` 用于 Spark Pass → Flarum 请求签名；`webhook_secret` 用于
Flarum → Spark Pass Webhook 签名，两者必须不同。

## API

所有请求必须携带 HMAC 头：

```text
X-Spark-Pass-Timestamp: 1700000000
X-Spark-Pass-Request-Id: <8-128 位随机 ID>
X-Spark-Pass-Signature: <hex HMAC-SHA256>
```

签名原文：

```text
timestamp + "\n" + requestId + "\n" + METHOD + "\n" + path + "\n" + sha256(rawBody)
```

时间戳允许 ±300 秒，请求 ID 在 10 分钟内不可重复。

### POST /api/spark-pass/authenticate

```json
{
  "identification": "alice",
  "password": "user-password"
}
```

成功：

```json
{
  "success": true,
  "user": {
    "id": "1024",
    "username": "alice",
    "email": "alice@example.com",
    "email_verified": true,
    "avatar": "https://bbs.spark-app.store/assets/avatars/...",
    "status": "active"
  }
}
```

失败统一返回 `401 invalid_credentials`，不区分账户不存在与密码错误。
密码正确但账户被封禁时返回 `403 account_suspended`。

### GET /api/spark-pass/users/{id}

返回完整用户资料；不存在返回 `404 user_not_found`。

### GET /api/spark-pass/users/{id}/status

```json
{
  "success": true,
  "user": { "id": "1024", "status": "active" }
}
```

## Webhook

每个事件发送：

```json
{
  "event": "user.updated",
  "event_id": "<32 位 hex>",
  "occurred_at": "2026-12-03T12:00:00+00:00",
  "data": {
    "user": {
      "id": "1024",
      "username": "alice",
      "email": "alice@example.com",
      "email_verified": true,
      "avatar": null,
      "status": "active"
    }
  }
}
```

请求头包含 `X-Spark-Pass-Event`、`X-Spark-Pass-Timestamp`、
`X-Spark-Pass-Request-Id`、`X-Spark-Pass-Signature`。

签名原文：

```text
timestamp + "." + rawBody
```

发送端最多尝试 3 次（200ms、400ms 退避）。Spark Pass 使用
`webhook_events.external_event_id` 唯一约束做幂等，重复事件返回成功但不重复处理。

支持事件：

| 事件               | Flarum 事件                                                |
| ------------------ | ---------------------------------------------------------- |
| `user.created`     | `Flarum\User\Event\Registered`                             |
| `user.updated`     | `Renamed` / `EmailChanged` / `AvatarChanged` / `Activated` |
| `user.suspended`   | `Flarum\Suspend\Event\Suspended`                           |
| `user.unsuspended` | `Flarum\Suspend\Event\Unsuspended`                         |
| `user.deleted`     | `Flarum\User\Event\Deleted`                                |

## 测试

纯逻辑测试无需安装 Flarum：

```bash
php flarum-extension/spark-pass-bridge/tests/run.php
# 或
pnpm test:bridge
```

覆盖：签名向量、大小写、篡改检测、封禁时间判断、Webhook 信封编码。

完整集成测试需要在 Flarum 1.8 实例中启用扩展，并使用真实账户验证：

1. 正确密码登录返回用户资料。
2. 错误密码与不存在账户返回相同 401。
3. 未签名/过期/重放请求被拒绝。
4. 修改资料、封禁、解封、删除后 Spark Pass 收到 Webhook。
5. 同一 `event_id` 重复投递不产生重复记录。

## 安全说明

- 密码不写日志、不进入 Webhook。
- 认证失败统一错误，避免账户枚举。
- 请求签名使用 `hash_equals` 常量时间比较。
- Webhook 重试日志只记录事件 ID、用户 ID 与 HTTP 状态。
- `bridge_secret` 或 `webhook_secret` 少于 32 字符时拒绝工作。
