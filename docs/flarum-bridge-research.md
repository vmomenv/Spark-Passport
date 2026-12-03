# Flarum 1.x Bridge 调研记录

调研对象：`flarum/framework` 标签 **v1.8.22**（Flarum 1.x 最新补丁版本），
以及同仓库 `extensions/suspend`。

以下结论均来自实际源码，不依赖未经验证的文档或记忆。

## 1. 身份认证

| 能力                  | 实际 API                                                            | 来源                                                          |
| --------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------- |
| 按用户名/邮箱查找用户 | `Flarum\User\UserRepository::findByIdentification($identification)` | `framework/core/src/User/UserRepository.php:66`               |
| 校验密码              | `Flarum\User\User::checkPassword(string $password)`                 | `framework/core/src/User/User.php:344`                        |
| 官方登录实现          | `Flarum\Api\Controller\CreateTokenController`                       | `framework/core/src/Api/Controller/CreateTokenController.php` |

官方登录逻辑确认：

```php
$user = $this->users->findByIdentification($identification);

if (! $user || ! $user->checkPassword($password)) {
    throw new NotAuthenticatedException;
}
```

`checkPassword` 会遍历 Flarum 注册的 password checker，因此兼容 Flarum 的密码
哈希与第三方认证扩展。Bridge 不读取、不复制密码哈希。

查询使用 `filter_var($identification, FILTER_VALIDATE_EMAIL)` 判断邮箱，否则按
用户名查询。

## 2. 用户资料字段

| 字段         | 实际来源                                                  |
| ------------ | --------------------------------------------------------- |
| 用户名       | `$user->username`                                         |
| 邮箱         | `$user->email`                                            |
| 邮箱验证状态 | `$user->is_email_confirmed`                               |
| 显示名       | `$user->display_name`（由 DisplayNameDriver 生成）        |
| 头像         | `$user->avatar_url`（accessor 会转换为完整 URL）          |
| 封禁状态     | `$user->suspended_until`（由 suspend 扩展提供，可空日期） |

头像 accessor 位于 `User.php:319`：相对路径会通过 `flarum-avatars` 磁盘转换为
URL；空值返回 `null`。

封禁字段由 `extensions/suspend/migrations/2015_05_11_000000_add_suspended_until_to_users_table.php`
创建，后续迁移改名为 `suspended_until`。`suspended_until` 为未来时间表示封禁中。

## 3. 事件机制

Flarum 1.x 通过 `Flarum\Extend\Event` 注册监听器，事件在模型保存后由
`DispatchEventsTrait` 统一派发。

| Webhook 事件       | Flarum 事件类                      | 触发时机                         |
| ------------------ | ---------------------------------- | -------------------------------- |
| `user.created`     | `Flarum\User\Event\Registered`     | 用户注册，保存后派发             |
| `user.updated`     | `Flarum\User\Event\Renamed`        | 用户名变更                       |
| `user.updated`     | `Flarum\User\Event\EmailChanged`   | 邮箱变更                         |
| `user.updated`     | `Flarum\User\Event\AvatarChanged`  | 头像变更                         |
| `user.updated`     | `Flarum\User\Event\Activated`      | 邮箱验证完成                     |
| `user.suspended`   | `Flarum\Suspend\Event\Suspended`   | `suspended_until` 被设为未来时间 |
| `user.unsuspended` | `Flarum\Suspend\Event\Unsuspended` | `suspended_until` 被清空         |
| `user.deleted`     | `Flarum\User\Event\Deleted`        | 用户删除后派发                   |

`Suspended` / `Unsuspended` 事件定义在 `extensions/suspend/src/Event/`，由
`SaveSuspensionToDatabase` 监听 `Saving` 后派发。因此 suspend 扩展必须启用，
Spark Pass 才能收到封禁事件；状态查询接口不依赖事件。

## 4. 路由、CSRF 与中间件

- 注册 API 路由：`new Flarum\Extend\Routes('api')`，支持 `get/post`。
- 控制器需实现 `Psr\Http\Server\RequestHandlerInterface`。
- API 中间件栈包含 `CheckCsrfToken`，非 GET 请求默认要求 CSRF Token。
- 通过 `new Flarum\Extend\Csrf()->exemptRoute('route.name')` 豁免指定路由。
- 通过 `new Flarum\Extend\Middleware('api')->insertBefore(CheckCsrfToken::class, ...)` 插入自定义鉴权中间件。

Bridge 路由在 CSRF 豁免之外，仍要求 HMAC 请求签名，防止任意来源调用密码认证接口。

## 5. 配置与缓存

- `Flarum\Foundation\Config` 已注册到容器，支持点号读取：
  `$config['spark-pass.bridge_secret']`。
- `Illuminate\Contracts\Cache\Repository` 已注册，支持原子 `add()`，用于防重放。
- 日志使用 `Psr\Log\LoggerInterface`。

配置写入 Flarum 根目录 `config.php`（不要提交到公开仓库）：

```php
'spark-pass' => [
    'bridge_secret' => '至少 32 字符的随机密钥',
    'webhook_secret' => '另一个独立的随机密钥',
    'webhook_url' => 'https://passport.spark-app.store/internal/webhooks/flarum',
],
```

## 6. 签名协议

### Spark Pass → Flarum（Bridge API）

请求头：

- `X-Spark-Pass-Timestamp`：Unix 秒
- `X-Spark-Pass-Request-Id`：8–128 位安全随机 ID
- `X-Spark-Pass-Signature`：hex HMAC-SHA256

签名原文：

```text
timestamp + "\n" + requestId + "\n" + METHOD + "\n" + path + "\n" + sha256(rawBody)
```

### Flarum → Spark Pass（Webhook）

请求头：

- `X-Spark-Pass-Event`
- `X-Spark-Pass-Timestamp`
- `X-Spark-Pass-Request-Id`
- `X-Spark-Pass-Signature`

签名原文：

```text
timestamp + "." + rawBody
```

时间戳允许 ±300 秒；Webhook 请求 ID 作为 `webhook_events.external_event_id`
实现数据库级幂等。

## 7. 实施结论

1. 不复制 Flarum 密码哈希，只调用 `checkPassword`。
2. 不使用普通用户 API Key 或模拟登录；Bridge 只返回用户资料。
3. Bridge 路由豁免 CSRF，但强制 HMAC 签名、时间戳与请求 ID 防重放。
4. 封禁状态读取 `suspended_until`，封禁事件依赖 `flarum/suspend`。
5. 所有事件名与字段均以 v1.8.22 源码为准。
