# Spark Pass 上线检查清单

## 域名与 TLS

- [ ] `passport.spark-app.store` DNS 已生效
- [ ] 证书覆盖域名且未过期
- [ ] HTTP 自动跳转 HTTPS
- [ ] HSTS、X-Frame-Options、nosniff、Referrer-Policy 生效
- [ ] TLS 仅允许 1.2/1.3

## 配置与密钥

- [ ] `NODE_ENV=production`
- [ ] `APP_URL`、`OIDC_ISSUER` 均为 HTTPS
- [ ] 所有 Secret 随机且 ≥ 32 字符
- [ ] `CLIENT_SECRET_ENCRYPTION_KEY` 已离线备份
- [ ] `.env` 权限 600，不在 git 中
- [ ] Flarum Bridge 与 Webhook Secret 与论坛一致

## 数据库与缓存

- [ ] PostgreSQL 不暴露公网
- [ ] Redis 不暴露公网
- [ ] 迁移已执行，`prisma migrate status` 正常
- [ ] 备份成功并验证 SHA-256
- [ ] 至少完成一次恢复演练
- [ ] 磁盘空间与保留策略正常

## 健康检查

- [ ] `/api/health` 返回 200
- [ ] `/api/health/ready` 返回 200
- [ ] Discovery 返回正确 Issuer 与端点
- [ ] JWKS 可访问且算法为 RS256

## 认证与 OIDC

- [ ] Flarum Bridge 真实账户登录成功
- [ ] 错误密码统一 401
- [ ] 封禁用户无法登录
- [ ] Authorization Code + PKCE S256 成功
- [ ] ID Token 可通过 JWKS 验签
- [ ] UserInfo 返回正确 sub/profile/email
- [ ] Refresh Token 轮换
- [ ] Refresh Token 重用会撤销授权链
- [ ] Revocation 与 Introspection 正常
- [ ] 登出清除 Spark Pass 与 OIDC Session
- [ ] 跨项目 SSO 不需要重复输入密码

## 管理员与审计

- [ ] 至少一个管理员通过 `admin:grant` 授予
- [ ] 非管理员访问 `/api/admin/*` 返回 403
- [ ] 管理员操作写入审计日志
- [ ] Webhook 失败日志可见
- [ ] 签名密钥可轮换，旧 Token 在退役前仍可验证

## 应用接入

- [ ] 每个应用独立 Client
- [ ] 回调地址精确匹配且无通配符
- [ ] Scope 最小化
- [ ] Client Secret 只在创建/轮换时展示
- [ ] 公共客户端使用 PKCE 且无 Secret
- [ ] 两个 Demo 应用完成真实 SSO

## 安全

- [ ] 登录限流生效（IP + 账户）
- [ ] Nginx 限流生效
- [ ] CSRF 校验生效
- [ ] Cookie 为 HttpOnly/Secure/SameSite=Lax
- [ ] 日志不含密码、Token、Cookie、完整 IP
- [ ] 依赖审计无已知高危（`pnpm audit`）
- [ ] 备份与证书目录未被提交

## 监控与应急

- [ ] 健康检查接入监控
- [ ] 备份定时任务已配置
- [ ] 证书自动续期已配置
- [ ] 回滚流程已演练
- [ ] 数据库恢复流程已演练
- [ ] 管理员账号与密钥保管人明确

## 验收

- [ ] 现有 Flarum 用户可通过 Spark Pass 登录至少两个独立应用
- [ ] 第二个应用无需重新输入密码
- [ ] 全量单元/集成/E2E/安全测试通过
- [ ] 部署文档、API 文档、开发文档齐全
