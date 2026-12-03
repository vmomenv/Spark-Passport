# Spark Pass — AGENTS.md

## 1. 项目介绍

项目名称：Spark Pass（星火通行证）

项目定位：星火社区生态统一身份认证中心（Identity Provider）。

正式域名：
https://passport.spark-app.store

现有身份数据源：
https://bbs.spark-app.store

论坛版本：
Flarum 1.x

项目目标：

建立独立的统一身份认证中心，让星火生态下的所有项目可以通过标准 OAuth 2.0 / OpenID Connect 登录。

用户使用现有 Flarum 账户登录 Spark Pass。
其他项目通过 Spark Pass 完成认证，不直接接触 Flarum 密码及内部认证逻辑。

核心原则：

1. Flarum 是现有用户身份的权威来源。
2. Spark Pass 是独立的身份认证中心。
3. Spark Pass 使用自己的 UUID 作为用户唯一标识。
4. Flarum User ID 仅作为外部身份映射。
5. 不在 Spark Pass 数据库保存 Flarum 明文密码或密码哈希。
6. 不允许接入项目直接调用 Flarum 登录接口。
7. 所有第三方项目通过标准 OIDC 接入。
8. 不要自行实现 OAuth/OIDC 协议的密码学和 Token 核心逻辑。
9. 所有安全敏感功能必须有测试。
10. 不允许使用 Mock 实现冒充真实功能。

## 2. 技术选型

后端：
- Node.js
- TypeScript
- Express
- oidc-provider
- Zod
- Prisma

前端：
- React
- TypeScript
- Vite
- Tailwind CSS
- shadcn/ui
- React Router
- TanStack Query

数据库：
- PostgreSQL

缓存：
- Redis

部署：
- Docker
- Docker Compose
- Nginx

测试：
- Vitest
- Supertest
- Playwright

代码规范：
- ESLint
- Prettier
- TypeScript strict mode

文档：
- OpenAPI 3.1
- Markdown

所有依赖必须选择兼容的稳定版本。
开发前检查 oidc-provider、Prisma、Express 的实际版本及 API。
不得使用不存在的配置项或未经验证的示例代码。
锁定依赖版本并提交 lockfile。

## 3. 系统架构

采用 Monorepo。

建议结构：

spark-pass/
├── apps/
│   ├── api/
│   └── web/
├── packages/
│   ├── database/
│   ├── shared/
│   └── oidc-adapter/
├── flarum-extension/
│   └── spark-pass-bridge/
├── deploy/
│   ├── nginx/
│   ├── docker/
│   └── backup/
├── docs/
├── tests/
├── docker-compose.yml
├── pnpm-workspace.yaml
├── AGENTS.md
├── README.md
└── .env.example

后端按模块划分：

- auth
- oidc
- users
- identities
- sessions
- clients
- consent
- flarum
- webhooks
- admin
- audit
- security

遵循模块化架构，避免所有业务写在一个文件中。

OIDC Provider 必须独立于普通业务 API 路由进行配置，但共享用户、会话及数据库服务。

## 4. Flarum 1.x 身份认证

开发 Flarum 扩展：

spark-pass-bridge

扩展职责：

1. 验证现有 Flarum 用户账号密码。
2. 查询指定 Flarum User ID。
3. 获取用户名、邮箱、头像。
4. 获取邮箱验证状态。
5. 检查用户封禁状态。
6. 监听用户资料变更。
7. 监听用户封禁和解封事件。
8. 向 Spark Pass 发送签名 Webhook。

禁止：

- 复制 Flarum 密码哈希。
- 保存用户明文密码。
- 通过普通用户 API Key 模拟任意用户。
- 向前端暴露 Bridge 密钥。
- 在日志中记录密码和 Token。

认证接口：

POST /api/spark-pass/authenticate

请求：

{
  "identification": "username_or_email",
  "password": "password"
}

返回：

{
  "success": true,
  "user": {
    "id": "1024",
    "username": "example",
    "email": "user@example.com",
    "email_verified": true,
    "avatar": null,
    "status": "active"
  }
}

失败时使用统一错误格式，不泄露账户是否存在。

其他内部接口：

GET /api/spark-pass/users/:id

GET /api/spark-pass/users/:id/status

Webhook：

POST /internal/webhooks/flarum

支持事件：

- user.created
- user.updated
- user.suspended
- user.unsuspended
- user.deleted

Webhook 必须具备：

- HMAC-SHA256 签名
- 时间戳校验
- 请求 ID
- 防重放
- 幂等处理
- 重试机制

如果无法确定 Flarum 1.x 某个事件或认证方法的具体实现，先检查安装版本对应的源码和扩展 API，不允许猜测。

## 5. 用户身份模型

users 表：

- id UUID PRIMARY KEY
- username
- display_name
- email
- email_verified
- avatar_url
- status
- created_at
- updated_at

external_identities 表：

- id UUID PRIMARY KEY
- user_id UUID
- provider
- external_id
- external_username
- synced_at

唯一约束：

UNIQUE(provider, external_id)

provider 第一版固定为 flarum。

sub 使用 Spark Pass UUID，不使用 Flarum ID。

用户首次登录：

1. Bridge 验证 Flarum 账户。
2. 查询 external_identities。
3. 已存在则关联现有 Spark Pass 用户。
4. 不存在则创建 Spark Pass 用户。
5. 创建外部身份映射。
6. 建立登录会话。

所有身份映射操作必须支持并发安全，防止同一用户同时登录时创建重复账户。

## 6. 数据库设计

使用 PostgreSQL + Prisma。

业务表：

1. users
2. external_identities
3. oauth_clients
4. oauth_client_redirect_uris
5. oauth_consents
6. login_sessions
7. audit_logs
8. webhook_events
9. signing_keys

另外为 oidc-provider 实现完整的 PostgreSQL Adapter。

Adapter 必须支持所使用版本要求的所有模型及方法，包括：

- find
- upsert
- consume
- destroy
- revokeByGrantId

具体接口以实际安装的 oidc-provider 版本文档和源码为准。

OIDC 数据模型至少涵盖：

- AuthorizationCode
- AccessToken
- RefreshToken
- ClientCredentials
- Grant
- Session
- Interaction
- DeviceCode（仅在启用 Device Flow 时）

不要遗漏 Token 的过期、消费和撤销语义。

禁止将 oidc-provider 的临时数据只存储在进程内存中。

## 7. OAuth Client 管理

每个接入项目都有独立 Client。

Client 字段：

- id
- client_id
- client_secret_hash
- name
- description
- client_type
- redirect_uris
- allowed_scopes
- is_active
- created_at
- updated_at

Secret 仅在创建或轮换时展示一次。

数据库不保存明文 Client Secret。

支持：

- 创建 Client
- 查看 Client
- 修改 Client
- 禁用 Client
- 删除或归档 Client
- Secret 轮换
- 配置多个回调地址
- 配置允许的 Scope

公共客户端不得依赖 Client Secret 进行身份认证。

## 8. OIDC 标准能力

Issuer：

https://passport.spark-app.store

必须实现：

GET /.well-known/openid-configuration

GET /jwks

GET /auth

POST /token

GET /userinfo

POST /revoke

POST /introspect

GET/POST /session/end

实现标准 Authorization Code Flow。

安全要求：

- PKCE S256
- state
- nonce
- 精确 Redirect URI 校验
- Authorization Code 单次消费
- ID Token 签名验证
- Access Token 验证
- Refresh Token Rotation
- Refresh Token Reuse Detection
- Token Revocation
- OIDC Discovery
- JWKS

禁止：

- OAuth Password Grant
- Implicit Flow
- 任意 redirect_uri
- 将 Client Secret 放入前端
- 自己编写 JWT 签名和验证算法

优先使用 RS256。

Access Token 默认有效期 15 分钟。

Authorization Code 默认有效期 60 秒。

Refresh Token 默认有效期 30 天，并支持轮换和撤销。

## 9. Scope 设计

第一期：

openid
profile
email

可扩展：

groups
offline_access

openid：
返回 sub。

profile：
返回用户名、昵称、头像。

email：
返回邮箱和邮箱验证状态。

email 必须遵循用户授权及 Flarum 验证状态。

groups：
后续接入 Flarum 用户组。

不要将论坛管理员权限自动映射为其他项目的管理员权限。

## 10. 登录与授权页面

页面：

/login
/authorize
/consent
/logout
/account
/account/profile
/account/applications
/account/sessions

登录页：

- Spark Pass 品牌
- 用户名或邮箱
- 密码
- 登录按钮
- 账户帮助入口
- 登录错误提示

使用 Flarum 账户登录。

第一期不实现独立密码注册、密码修改和密码找回。

授权页：

显示：

- 请求应用名称
- 应用图标
- 请求的 Scope
- 用户身份信息范围
- 拒绝授权
- 同意授权

只允许经过管理员登记的应用发起授权。

## 11. SSO Session

使用服务端 Session。

Cookie：

- HttpOnly
- Secure
- SameSite=Lax
- 合理的过期时间
- 不在 URL 中传递 Session ID

建议：

闲置有效期：7 天。

绝对有效期：30 天。

支持：

- 登录
- 退出
- 查看设备
- 撤销单个会话
- 撤销所有会话

用户封禁时，撤销该用户所有相关会话和 Refresh Token。

用户密码修改后，按安全策略使原会话失效。

退出 Spark Pass 不应误删用户在 Flarum 的其他登录会话。

## 12. 个人中心

实现：

GET /api/me

PATCH /api/me/profile

GET /api/me/applications

DELETE /api/me/applications/:id

GET /api/me/sessions

DELETE /api/me/sessions/:id

POST /api/me/sessions/revoke-all

第一期用户名、邮箱、头像以 Flarum 为权威数据源。

不能直接修改本地缓存冒充修改成功。

## 13. 管理后台

管理员功能：

- 管理用户
- 查看用户状态
- 管理 OAuth Client
- 配置 Redirect URI
- 配置 Scope
- 轮换 Client Secret
- 查看授权记录
- 撤销应用授权
- 查看登录日志
- 查看安全审计日志
- 查看 Webhook 处理情况
- 管理签名密钥

管理员权限必须独立于 Flarum 用户组。

第一期仅允许受控管理员创建应用。

管理操作必须写入审计日志。

## 14. UI 设计

产品名称：

Spark Pass
星火通行证

设计方向：

- 简洁
- 现代
- 可信赖
- 开源社区风格
- 桌面端与移动端响应式
- 不要做成传统企业后台模板
- 不使用过多渐变和装饰
- 登录页突出品牌和认证入口
- 管理后台保持清晰的信息层级

所有页面使用统一 Design System。

使用 shadcn/ui。

支持中文和英文国际化，第一期默认中文。

页面包括：

- 登录
- OAuth 授权
- 个人中心
- 应用授权列表
- 登录设备
- 管理后台
- 应用详情
- 用户详情
- 审计日志

## 15. 安全要求

必须实现：

- HTTPS
- CSRF 防护
- XSS 防护
- SQL Injection 防护
- 登录限流
- IP 限流
- 账户维度限流
- 密码不落日志
- Token 不落日志
- HMAC Webhook
- 防重放
- Session 固定攻击防护
- 严格 CORS
- 精确回调地址校验
- JWT Key Rotation
- Refresh Token Reuse Detection
- 管理员操作审计

不要将用户 IP、密码、Session Cookie、完整 Token 写入普通日志。

登录失败响应不能泄露账户是否存在。

## 16. Docker 部署

服务：

- spark-pass-web
- spark-pass-api
- spark-pass-db
- spark-pass-redis
- spark-pass-nginx

域名：

passport.spark-app.store

要求：

- PostgreSQL 不暴露公网
- Redis 不暴露公网
- API 通过 Nginx 访问
- 自动健康检查
- 自动重启
- 数据持久化
- 数据库备份
- 密钥独立存储
- 生产环境禁止使用默认密码
- 生产环境启动前执行配置检查

提供：

docker-compose.yml
.env.example
Dockerfile
Nginx 配置
数据库迁移脚本
备份脚本
恢复脚本
部署文档

## 17. 测试要求

单元测试：

- Flarum 用户认证
- 用户映射
- Session
- Scope
- Client 管理
- Token 处理
- Webhook 签名
- Webhook 幂等

集成测试：

- Flarum Bridge
- OIDC Authorization Code
- PKCE
- UserInfo
- Refresh Token Rotation
- Token Revocation
- 用户封禁
- 用户授权撤销

E2E：

1. 访问星火商店 Demo。
2. 点击星火通行证登录。
3. 跳转 Spark Pass。
4. 使用 Flarum 账户登录。
5. 授权星火商店。
6. 返回 Demo 项目。
7. 验证用户身份。
8. 访问第二个 Demo 项目。
9. 验证不需要重新输入密码。

必须测试：

- 错误密码
- 错误 state
- 错误 nonce
- 错误 PKCE
- 未登记回调地址
- 过期授权码
- 重复使用授权码
- 已撤销 Token
- 已封禁用户
- 已禁用 Client

不得将测试通过建立在 Mock 认证的基础上。

## 18. 开发工作方式

必须按照阶段开发。

阶段一：工程初始化。
阶段二：数据库与身份映射。
阶段三：Flarum Bridge。
阶段四：用户登录与 Session。
阶段五：OIDC Provider。
阶段六：OAuth Client 管理。
阶段七：前端页面。
阶段八：个人中心。
阶段九：管理后台。
阶段十：Docker 部署与生产测试。

每个阶段必须：

1. 先检查当前代码。
2. 制定本阶段任务清单。
3. 实际编写代码。
4. 执行类型检查。
5. 执行测试。
6. 修复发现的问题。
7. 更新文档。
8. 更新任务状态。

不能只输出代码示例而不创建实际文件。

不能只创建空文件、TODO 或假接口冒充完成。

遇到不确定的 API，必须查阅官方文档或安装包源码。

不能编造 Flarum 事件名称、OIDC 配置或数据库字段。

遇到阻塞问题时，说明具体问题和已尝试的方法，不要静默跳过。

禁止一次性生成所有文件后不做验证。

## 19. 最终交付

项目必须交付：

1. 可运行的前端。
2. 可运行的后端。
3. 完整数据库 Schema。
4. Prisma Migration。
5. Flarum Bridge 扩展。
6. OIDC Provider。
7. 用户账户中心。
8. OAuth Client 管理。
9. 管理后台。
10. Docker Compose。
11. Nginx 配置。
12. .env.example。
13. 自动化测试。
14. API 文档。
15. 部署文档。
16. 开发文档。
17. 接入 Demo 项目。

最终验收：

一个现有 Flarum 用户，可以通过 Spark Pass 登录至少两个独立的应用，并实现真正的 SSO。

项目必须真实可运行，不能以页面演示代替认证能力。
