# 开发路线

按 `AGENTS.md` 第 18 章分阶段推进。每个阶段完成标准：

1. 检查当前代码与依赖版本。
2. 制定任务清单。
3. 编写可运行代码。
4. 类型检查、测试、构建。
5. 修复问题并更新文档。

## 阶段一：工程初始化（已完成）

- [x] 检查工作区与 Node/pnpm/Docker 环境。
- [x] 核对 oidc-provider、Prisma、Express、Vite、TypeScript 版本与兼容性。
- [x] 创建 pnpm Monorepo。
- [x] 创建 Express API 工程（健康检查、安全头、错误处理）。
- [x] 创建 React + Vite + Tailwind 4 前端工程。
- [x] 初始化 Prisma 与 PostgreSQL Schema。
- [x] 创建初始 Migration。
- [x] 配置 Redis 客户端与 Compose 服务。
- [x] 创建 Docker Compose、Dockerfile、Nginx 配置。
- [x] 创建 `.env.example`。
- [x] 创建 README、架构文档、路线文档。
- [x] 配置 ESLint、Prettier、TypeScript strict。
- [x] 配置 Vitest 与 Playwright。
- [x] 运行安装、类型检查、构建、单元测试、E2E 冒烟测试。

## 阶段二：数据库与身份映射（已完成）

- [x] 设计并发安全的用户 upsert 服务。
- [x] 实现 `external_identities` 映射仓储与冲突重试。
- [x] 增加 Prisma 集成测试（真实 PostgreSQL，不使用 Mock 认证）。
- [x] 实现 Flarum 资料规范化与校验。
- [x] 编写身份同步服务与测试。
- [ ] 增加数据库健康检查与迁移验证脚本（留待阶段四统一实现）。

## 阶段三：Flarum Bridge（基础完成）

- [x] 检查 Flarum 1.x 安装版本与扩展 API 源码（v1.8.22）。
- [x] 创建 `spark-pass-bridge` 扩展骨架。
- [x] 实现账户认证、用户查询、状态查询接口。
- [x] 实现 HMAC 请求签名、时间戳校验与防重放。
- [x] 实现签名 Webhook 与 3 次重试。
- [x] 实现 Spark Pass Webhook 接收端、签名校验、数据库幂等与事件应用。
- [x] 编写 PHP 纯逻辑测试与 Node 真实 PostgreSQL 集成测试。
- [ ] 在真实 Flarum 1.8 实例中执行扩展集成测试（当前环境无 Composer/Flarum 运行时）。

## 阶段四：用户登录与 Session（已完成）

- [x] 登录接口与统一失败响应。
- [x] 服务端 Session、Cookie 策略、会话撤销。
- [x] 登录限流（IP / 账户）与审计。
- [x] 登录页与错误提示。
- [x] 登录设备列表、单会话撤销、全部撤销。
- [x] 退出登录与 CSRF 防护。
- [x] 封禁/删除 Webhook 自动撤销全部 Session。

## 阶段五：OIDC Provider（基础完成）

- [x] 配置 oidc-provider 9.16.0 与 PostgreSQL Adapter。
- [x] Authorization Code + PKCE S256、Refresh Token 轮换与重用检测。
- [x] JWKS、Discovery、UserInfo、Revoke、Introspect、Session End。
- [x] 签名密钥生成、持久化与 JWKS 发布会话。
- [x] 协议级集成测试（PKCE 错误、未登记回调、禁用 Client、Refresh 重用等）。
- [x] Client Secret AES-256-GCM 加密存储。
- [x] 本地 Flarum 1.8 测试环境（宿主机 PHP + MariaDB，已验证 Bridge 与全链路）。
- [ ] 授权同意页面与 OIDC 交互页面 UI（阶段七）。
- [ ] 签名密钥主动轮换与多进程滚动更新（阶段十）。

## 阶段六：OAuth Client 管理（已完成）

- [x] Client CRUD、归档与启用/禁用。
- [x] Secret 一次性展示、SHA-256 哈希 + AES-256-GCM 加密存储。
- [x] Secret 轮换、多回调地址、Scope 白名单校验。
- [x] 公共/机密客户端差异与测试。
- [x] 独立管理员权限与 `admin:grant` 命令。
- [x] 管理操作审计日志与拒绝访问审计。
- [x] Client 变更后 oidc-provider 热重载。
- [ ] 管理后台前端页面（阶段九）。

## 阶段七：前端页面（基础完成）

- [x] 登录、OIDC 授权、拒绝授权、退出页面。
- [x] 个人中心、授权应用列表、登录设备页面。
- [x] 统一 Design System（Card/Button/Badge/Alert）与中文优先文案。
- [x] 响应式布局。
- [x] 所有正式功能连接真实 API，并完成授权/撤销/退出集成测试。
- [ ] 中英文切换与完整可访问性审计（后续增强）。

## 阶段八：个人中心

- [ ] `/api/me`、资料展示、应用授权、登录设备。
- [ ] 撤销单个/全部会话。
- [ ] Flarum 作为资料权威源的同步策略。

## 阶段九：管理后台（已完成）

- [x] 用户、Client、授权、审计、Webhook、签名密钥管理。
- [x] 独立于 Flarum 用户组的管理员权限。
- [x] 所有管理员 API 严格鉴权并写入审计日志。
- [x] 系统状态、登录日志、Webhook 日志页面。
- [x] 签名密钥轮换/退役与 JWKS 热更新。
- [x] 浏览器实测桌面端与移动端。

## 阶段十：Docker 部署与生产测试（部署基础完成）

- [x] 生产 Nginx + HTTPS 配置、HSTS 与安全头。
- [x] 登录/OIDC 端点限流。
- [x] 数据库备份/恢复脚本。
- [x] 生产配置预检与健康/就绪检查。
- [x] 密钥管理说明与签名密钥轮换。
- [x] 两个独立 Demo（Web 服务端 + SPA 公共客户端）。
- [x] 真实 Flarum 登录 + 跨项目 SSO E2E。
- [ ] 在真实生产域名完成 TLS 证书与恢复演练（需要服务器执行）。
