# Spark Pass OIDC 接入指南

本文档面向需要接入 Spark Pass 的应用开发者，也面向读取文档后自动实现接入程序的 AI Agent。

## 1. Spark Pass 是什么

Spark Pass 是星火社区的统一身份认证中心，也就是 **OpenID Connect Provider（OIDC IdP）**。

现有 Flarum 论坛是用户身份的权威来源，但第三方应用不直接接触 Flarum：

```text
用户浏览器
   │
   ├── 第一次登录 ──→ Spark Pass ──HMAC──→ Flarum Bridge ──→ Flarum 密码校验
   │                     │
   │                     └── 创建 Spark Pass Session / OIDC 授权
   │
   └── 第二次访问其他应用 ──→ Spark Pass 复用 Session，不再要求密码
```

因此：

- **是 SSO 登录**：多个应用共享同一个 Spark Pass 浏览器 Session。
- 它也是标准 OIDC：每个应用仍然独立获取自己的 Authorization Code、Access Token、ID Token 和 Refresh Token。
- 应用之间不共享 Token，只共享“用户已经在 Spark Pass 登录”这一状态。
- Flarum 密码只在 Spark Pass 登录时由 Flarum Bridge 校验，第三方应用永远不接触密码。

## 2. 适用应用类型

| 应用类型                                  | Client 类型  | 认证方式                     | Token 存放                  |
| ----------------------------------------- | ------------ | ---------------------------- | --------------------------- |
| Web 服务端应用（Node/PHP/Java/Python/Go） | confidential | `client_secret_basic` + PKCE | 服务端 Session/数据库       |
| SPA                                       | public       | `none` + PKCE                | 浏览器内存或 sessionStorage |
| 移动 App                                  | public       | `none` + PKCE                | 系统安全存储                |
| 后端服务                                  | confidential | `client_secret_basic`        | 服务端                      |

**禁止**：

- 在 SPA、移动端或前端代码中放 Client Secret。
- 让接入应用直接调用 Flarum 登录接口。
- 自己实现 JWT 签名验证、PKCE 或 OAuth 协议密码学逻辑。
- 接受任意 `redirect_uri`。

## 3. 发现文档

生产环境：

```text
Issuer: https://passport.spark-app.store
Discovery: https://passport.spark-app.store/.well-known/openid-configuration
JWKS: https://passport.spark-app.store/jwks
```

本地开发：

```text
Issuer: http://localhost:3000
Discovery: http://localhost:3000/.well-known/openid-configuration
```

端点：

| 端点                | 路径                |
| ------------------- | ------------------- |
| Authorization       | `/auth`             |
| Token               | `/token`            |
| UserInfo            | `/userinfo`         |
| JWKS                | `/jwks`             |
| Revocation          | `/revoke`           |
| Introspection       | `/introspect`       |
| RP-Initiated Logout | `/session/end`      |
| 交互页              | `/interaction/:uid` |

客户端必须从 Discovery 读取端点，不要在代码中硬编码所有 URL。

## 4. 注册 OAuth Client

管理员在：

```text
https://passport.spark-app.store/admin/apps
```

创建应用，配置：

- 名称/描述
- `confidential` 或 `public`
- 允许的 Scope
- 精确回调地址
- 多个回调地址（逐行）

回调地址规则：

- 必须是绝对 URL。
- 生产必须 HTTPS。
- 仅允许 `localhost` / `127.0.0.1` 使用 HTTP。
- 禁止通配符、URL 片段、用户名密码。
- 必须与请求中的 `redirect_uri` 完全一致。

创建或轮换 Secret 时只显示一次，请立即保存；数据库不保存明文。

Scope：

| Scope            | 含义               |
| ---------------- | ------------------ |
| `openid`         | 必须，返回 `sub`   |
| `profile`        | 用户名、昵称、头像 |
| `email`          | 邮箱、邮箱验证状态 |
| `offline_access` | 允许 Refresh Token |

如需 Refresh Token，授权请求必须同时：

```text
scope=openid profile email offline_access
prompt=consent
```

## 5. Web 服务端接入流程

推荐使用成熟 OIDC 库：

- Node.js：`openid-client`
- Python：`authlib`
- Java：Spring Security OAuth2 / Nimbus
- Go：`golang.org/x/oauth2` + `coreos/go-oidc`
- PHP：`web-token/jwt-framework` 或经过验证的 OIDC 客户端库

### 5.1 发起授权

生成：

- `state`：随机，存 Session
- `nonce`：随机，存 Session
- `code_verifier`：随机，存 Session
- `code_challenge = BASE64URL(SHA256(code_verifier))`

请求：

```text
GET /auth
  ?client_id=YOUR_CLIENT_ID
  &redirect_uri=https%3A%2F%2Fapp.example.com%2Fcallback
  &response_type=code
  &scope=openid%20profile%20email%20offline_access
  &state=RANDOM_STATE
  &nonce=RANDOM_NONCE
  &code_challenge=CHALLENGE
  &code_challenge_method=S256
  &prompt=consent
```

`prompt=consent` 在需要 `offline_access` 时必须携带。

### 5.2 处理回调

校验：

- `state` 与会话中保存的一致
- 回调地址与注册值一致
- 错误参数（如 `error=access_denied`）正确处理

然后换取 Token：

```text
POST /token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=authorization_code
&code=CODE
&redirect_uri=https://app.example.com/callback
&code_verifier=VERIFIER
```

成功响应：

```json
{
  "access_token": "...",
  "token_type": "Bearer",
  "expires_in": 900,
  "id_token": "...",
  "refresh_token": "..."
}
```

### 5.3 校验 ID Token

必须：

- 从 JWKS 获取公钥并验证 RS256 签名
- 校验 `iss` 等于 Issuer
- 校验 `aud` 包含自己的 `client_id`
- 校验 `nonce` 与本次请求一致
- 校验 `exp` / `iat`
- 不信任未验证的 Token

### 5.4 获取用户资料

```text
GET /userinfo
Authorization: Bearer ACCESS_TOKEN
```

返回示例：

```json
{
  "sub": "Spark Pass UUID",
  "name": "example",
  "preferred_username": "example",
  "picture": "https://bbs.spark-app.store/assets/avatars/....png",
  "email": "user@example.com",
  "email_verified": true
}
```

`sub` 是 Spark Pass 的稳定用户 UUID。**不要使用 Flarum User ID 作为应用内唯一用户标识。**

### 5.5 Refresh Token

```text
POST /token
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

grant_type=refresh_token
&refresh_token=REFRESH_TOKEN
```

Refresh Token：

- 有效期 30 天
- 每次使用会轮换
- 旧 Token 再次使用会触发重用检测，整条授权链被撤销
- 必须保存新返回的 `refresh_token`

### 5.6 撤销与登出

撤销 Token：

```text
POST /revoke
Authorization: Basic base64(client_id:client_secret)
Content-Type: application/x-www-form-urlencoded

token=TOKEN
```

应用本地登出：

- 清除应用自己的 Session/Token。
- 这不会自动结束 Spark Pass 的 SSO 会话。

全局 SSO 登出：

- 引导用户访问 Spark Pass 的 `/logout`。
- 或使用 OIDC RP-Initiated Logout `/session/end`。
- 需要结束其他应用的 SSO 状态时，应使用 Spark Pass 全局登出，而不是只清本应用 Cookie。

## 6. SPA / 移动端接入

SPA 是 public client：

- 无 Client Secret
- 必须使用 PKCE S256
- Token 不要写入 URL
- 优先保存在内存或 `sessionStorage`
- 不要使用长期持久化 Refresh Token 的公共 SPA，除非有 BFF 或安全存储方案

使用 `oidc-client-ts` 的最小配置：

```ts
import { UserManager, WebStorageStateStore } from "oidc-client-ts";

export const userManager = new UserManager({
  authority: "https://passport.spark-app.store",
  client_id: "YOUR_SPA_CLIENT_ID",
  redirect_uri: `${window.location.origin}/callback`,
  post_logout_redirect_uri: window.location.origin,
  response_type: "code",
  scope: "openid profile email",
  userStore: new WebStorageStateStore({ store: window.sessionStorage }),
});
```

处理回调：

```ts
await userManager.signinRedirectCallback();
const user = await userManager.getUser();
const response = await fetch("https://passport.spark-app.store/userinfo", {
  headers: { Authorization: `Bearer ${user.access_token}` },
});
const profile = await response.json();
```

## 6.1 Linux / 原生应用

原生应用推荐 RFC 8252 模式：

- public client，无 Client Secret
- 系统浏览器登录，不用嵌入式 WebView
- `http://127.0.0.1:<port>/callback` 回环回调
- PKCE S256 + state + nonce
- Token 存内存或系统密钥环

仓库示例：`demo/linux-app`。

```bash
pnpm demo:linux
```

固定回环端口 `53682` 必须在 Spark Pass 中注册为精确 redirect URI。
若修改端口，需要同步更新 Client 配置。

## 7. SSO 行为说明

| 场景                    | 行为                                                                |
| ----------------------- | ------------------------------------------------------------------- |
| 用户第一次登录应用 A    | 跳转 Spark Pass 登录，输入 Flarum 账户                              |
| 用户随后登录应用 B      | Spark Pass 已有 Session，不再要求密码；新应用首次授权仍需同意 Scope |
| 应用 A 登出本地 Session | 应用 B 和 Spark Pass SSO 仍然有效                                   |
| Spark Pass 全局登出     | 清除 Spark Pass SSO，后续应用需要重新登录                           |
| 用户被封禁              | Webhook 同步后撤销 Session、Grant、Access/Refresh Token             |
| Refresh 重用            | 整条授权链撤销，用户需要重新授权                                    |

因此它是真正的跨项目 SSO，但不是“所有应用共享同一个 Access Token”。

## 8. 安全要求

接入应用必须：

- 使用 HTTPS。
- 校验 `state` 和 `nonce`。
- 强制 PKCE S256。
- 精确匹配回调地址。
- 在服务端校验 ID Token 签名、Issuer、Audience、有效期。
- Client Secret 只存在服务端。
- 不记录密码、完整 Token、Refresh Token、Session Cookie。
- 不信任前端传入的用户 ID/邮箱。
- Token 撤销/Refresh 重用错误必须有处理逻辑。

禁止：

- 密码模式（Resource Owner Password Grant）。
- Implicit Flow。
- 在 URL 中传递 Access Token。
- 将 Client Secret 写入前端包。
- 自己实现 JWT 签名验证。

## 9. 常见错误

| 现象               | 原因                                              |
| ------------------ | ------------------------------------------------- |
| `invalid_client`   | Client Secret 错误，或公共客户端发送了 Secret     |
| `invalid_grant`    | Code 过期/重复使用、PKCE 错误、Refresh 重用       |
| `invalid_scope`    | Client 未允许该 Scope                             |
| 授权请求 400       | `redirect_uri` 未注册或客户端被禁用               |
| 登录后反复回登录页 | 浏览器未保存 Session Cookie，或前端交互缓存未刷新 |
| UserInfo 401       | Access Token 过期/撤销，或 Scope 不含 `openid`    |
| 没有 Refresh Token | 未请求 `offline_access` 或未带 `prompt=consent`   |

## 10. AI Agent 实现检查清单

AI 读取本文档后，应按以下顺序实现：

1. 读取 Discovery，确认端点与 Issuer。
2. 确认应用类型：confidential 还是 public。
3. 由管理员在 Spark Pass 注册 Client，获取 Client ID/Secret 和回调地址。
4. 使用官方/成熟 OIDC 库，不手写密码学。
5. 实现授权跳转、state/nonce/PKCE。
6. 实现 Token 交换、ID Token 校验、UserInfo。
7. 实现 Refresh Rotation 与错误处理。
8. 实现本地 Session 与登出；明确全局 SSO 登出方式。
9. 编写测试：错误 state、错误 nonce、错误 PKCE、未登记回调、禁用 Client、过期 Code、Refresh 重用、已撤销 Token。
10. 用真实账户完成一次跨应用 SSO 验证。

最小验收：

- [ ] 应用能跳转 Spark Pass 登录。
- [ ] 回调能换取 Token。
- [ ] ID Token 验签通过。
- [ ] UserInfo 返回正确 `sub`。
- [ ] 第二个应用无需重新输入密码。
- [ ] 登出/撤销行为符合预期。

## 11. 已实现 Demo 参考

仓库内有两个真实示例：

```text
demo/web-app    Express + openid-client，confidential
demo/spa        Vite + oidc-client-ts，public + PKCE
```

运行：

```bash
DEMO_WEB_CLIENT_SECRET='<secret>' pnpm demo:seed
pnpm demo:web
pnpm demo:spa
```

SSO E2E：

```bash
DEMO_TEST_USERNAME='<真实测试账户>' \
DEMO_TEST_PASSWORD='<密码>' \
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome \
pnpm test:sso
```

## 12. 当前限制

- OIDC Session 使用 Spark Pass 域 Cookie；跨域应用需要走标准授权跳转。
- 正式 Webhook 需要 Spark Pass 有公网 HTTPS 地址。
- RP-Initiated Logout 的 `post_logout_redirect_uri` 当前未在管理 API 中单独配置，建议使用 Spark Pass `/logout` 完成全局退出。
- 生产环境的 TLS、备份、限流等见 `docs/deployment.md`。
