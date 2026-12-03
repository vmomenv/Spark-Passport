# Spark Pass 架构说明

## 1. 目标与边界

Spark Pass 是星火生态的独立身份认证中心。Flarum 是用户身份的权威来源，但
第三方应用只能通过 Spark Pass 的 OIDC 接口获取身份，不能直接调用 Flarum 登录
接口。

核心边界：

- Flarum：验证账户密码、提供用户资料与封禁状态、推送变更 Webhook。
- Spark Pass：维护本地用户 UUID、外部身份映射、SSO 会话、OAuth Client、
  授权记录、审计日志与 OIDC Token。
- 接入应用：只依赖 OIDC Discovery、Authorization Code Flow、UserInfo 与
  JWKS，不接触 Flarum 凭据。

## 2. 运行时拓扑

```text
Browser
  │  HTTPS
  ▼
Nginx (TLS, 路由)
  ├── /                 → web (静态前端)
  ├── /api/*            → api (业务 API)
  └── OIDC endpoints    → api (oidc-provider)
                              │
                              ├── PostgreSQL (Prisma)
                              └── Redis (限流、短期状态)
```

Docker Compose 中 PostgreSQL 与 Redis 仅加入内部网络，不暴露宿主机端口。

## 3. Monorepo 划分

| 路径                | 职责                                         |
| ------------------- | -------------------------------------------- |
| `apps/api`          | Express 应用、业务模块、OIDC Provider 挂载点 |
| `apps/web`          | React 前端、登录/授权/个人中心/管理后台      |
| `packages/database` | Prisma Schema、迁移、数据库客户端            |
| `packages/shared`   | Scope、Token 生命周期、共享类型              |
| `deploy/nginx`      | 反向代理与 SPA 回退配置                      |
| `tests/e2e`         | Playwright 端到端测试                        |

后端业务模块将按 `auth`、`oidc`、`users`、`identities`、`sessions`、`clients`、
`consent`、`flarum`、`webhooks`、`admin`、`audit`、`security` 拆分。阶段一只创建
应用外壳，业务模块随对应阶段落地。

## 4. 身份模型

`users` 使用 Spark Pass 自己的 UUID 作为 `sub`。`external_identities` 通过
`UNIQUE(provider, external_id)` 将 Flarum User ID 映射到本地用户。首次登录流程：

1. 调用 Flarum Bridge 验证账户。
2. 按 `(flarum, external_id)` 查找映射。
3. 不存在时在事务中创建用户与映射，并依赖唯一约束处理并发冲突。
4. 建立服务端 Session。

Flarum ID 永远不作为 OIDC `sub` 返回。

## 5. OIDC 设计

- 使用 `oidc-provider@9.16.0`，不自行实现 JWT 签名、PKCE 或 Token 校验。
- 仅启用 Authorization Code Flow + PKCE S256。
- Access Token 15 分钟，Authorization Code 60 秒，Refresh Token 30 天。
- Refresh Token 轮换并检测重用。
- 签名算法优先 RS256，密钥存入 `signing_keys`，通过 JWKS 暴露公钥。
- Provider 数据通过 PostgreSQL Adapter 持久化，禁止只放进程内存。

### Adapter 存储模型

`oidc_payloads` 是通用载荷表：

- `id`：`model:id` 形式的主键。
- `model`：`AuthorizationCode`、`AccessToken`、`RefreshToken`、`Session` 等。
- `payload`：oidc-provider 生成的 JSON 载荷。
- `grant_id` / `uid` / `user_code`：按 Grant、用户、设备码检索。
- `expires_at` / `consumed_at`：过期与单次消费语义。

Adapter 已按 oidc-provider 9.16.0 的 `Adapter` 接口实现：
`upsert`、`find`、`findByUid`、`findByUserCode`、`consume`、`destroy`、
`revokeByGrantId`。过期记录在读取时清理，`consume` 使用 PostgreSQL 原子更新，
重复消费会抛错，Grant 撤销删除其全部成员。

## 6. 登录与会话实现

- `POST /api/auth/login`：双提交 CSRF → Flarum Bridge 密码验证 → 用户映射 →
  创建服务端 Session。失败统一返回 `invalid_credentials`。
- `GET /api/auth/csrf`：为登录页面签发短期双提交 CSRF Cookie。
- Session Token 为 32 字节随机值，数据库仅保存 SHA-256 哈希；CSRF Token 同样只保存哈希。
- Cookie：`HttpOnly`、`Secure`（生产）、`SameSite=Lax`、`Path=/`。
- 闲置有效期 7 天，绝对有效期 30 天；每次请求按需滑动续期。
- 登录限流：Redis 固定窗口，IP 默认 20 次 / 15 分钟，账户默认 10 次 / 15 分钟。
- 审计：登录成功、失败、封禁拦截、退出、单设备撤销、全部撤销。
- 用户被封禁或删除时，Webhook 处理器撤销其所有 Session；Session 校验也会拒绝非
  active 用户，形成双重保护。
- 登录成功会撤销登录前的旧 Session，防止 Session Fixation。

## 7. Session 与安全

- Session 使用服务端存储，Cookie 设置 `HttpOnly`、`Secure`、`SameSite=Lax`。
- 闲置 7 天、绝对 30 天过期；Session ID 不进入 URL。
- 用户封禁时撤销全部 Session、Refresh Token 与授权。
- 登录失败统一错误，不泄露账户是否存在。
- 登录、IP、账户三个维度限流；密码与 Token 不写日志。
- 管理操作全部写入 `audit_logs`。

## 8. Flarum Bridge

`flarum-extension/spark-pass-bridge` 是 Flarum 1.x 扩展，提供：

- `POST /api/spark-pass/authenticate`
- `GET /api/spark-pass/users/:id`
- `GET /api/spark-pass/users/:id/status`
- Webhook：`user.created`、`user.updated`、`user.suspended`、
  `user.unsuspended`、`user.deleted`。

Webhook 使用 HMAC-SHA256、时间戳、请求 ID 与幂等表 `webhook_events`。
具体 Flarum 事件与认证 API 在阶段三依据安装版本源码确认，不猜测。

## 9. 当前阶段实现状态

已实现：

- pnpm Monorepo、严格 TypeScript、ESLint、Prettier。
- Express 应用外壳与 `/api/health`，Helmet 安全头，统一 404/500。
- Prisma Schema、初始迁移、PostgreSQL 与 Redis Compose 配置。
- React 落地页、Tailwind 4、shadcn 配置与基础 Button。
- Vitest 测试、Playwright 冒烟测试、Docker/Nginx 基础配置。
- 用户服务：创建、按 ID/邮箱查询、唯一冲突映射为领域错误。
- 外部身份服务：Flarum 资料规范化、事务内创建用户与映射、唯一约束竞争后的重读、
  已验证邮箱关联、未验证邮箱拒绝接管、每次登录同步权威资料。
- Flarum Bridge 扩展（`flarum-extension/spark-pass-bridge`）：基于 Flarum 1.8.22
  源码实现密码认证、资料/状态查询、HMAC 请求签名与签名 Webhook。
- Webhook 接收端：`POST /internal/webhooks/flarum`，校验 HMAC、时间戳、事件头，
  通过 `UNIQUE(provider, external_event_id)` 幂等入库，并应用用户资料/封禁/删除事件。
- OIDC Provider：Authorization Code + PKCE S256、Discovery、JWKS、ID Token、
  UserInfo、Refresh Token Rotation/Reuse Detection、Revocation、Introspection、
  RP-Initiated Logout 与 Provider Session。
- PostgreSQL Adapter、RS256 签名密钥持久化、AES-256-GCM 加密 Client Secret。
- 本地 Flarum 1.8 测试环境（`deploy/local-flarum`，宿主机 PHP + MariaDB）。
- OAuth Client 管理 API：管理员权限、CRUD、归档、Scope/回调白名单、Secret 轮换、
  审计日志，并在变更后重建 oidc-provider。
- 前端页面：登录、OIDC 授权/拒绝、退出、个人中心、授权应用与登录设备；
  授权交互直连 `/interaction` API，应用列表直连 `/api/me/applications`。
- 管理后台：用户、应用、用户授权、登录/审计日志、Webhook、签名密钥、系统状态；
  `/api/admin/*` 统一管理员守卫，并为每次访问写入 `admin.api_access` 审计。
- 两个独立 Demo：Express 机密客户端与 Vite SPA 公共客户端，均只通过 Spark Pass
  OIDC 登录；E2E 已验证真实 Flarum 登录与跨项目 SSO。
- 生产部署：HTTPS Nginx、限流、健康/就绪检查、备份恢复脚本与预检脚本。

未实现：

- OAuth Client 管理后台、授权同意页面 UI、个人中心、管理后台、TLS 与备份。

## 10. 关键决策

1. **ESM 后端**：oidc-provider 9 仅提供 ESM，后端统一 `"type": "module"`。
2. **Prisma 6 稳定版**：避免使用最新标签下的 8.x 预发布版本。
3. **TypeScript 5.9**：与 typescript-eslint 的 peer 范围保持一致。
4. **通用 OIDC 载荷表**：减少为每个模型建表的耦合，便于跟随 oidc-provider
   版本演进；索引覆盖过期、Grant、用户与设备码查询。
5. **不提前实现业务**：阶段一只提供能通过类型检查、构建与测试的基础设施。
