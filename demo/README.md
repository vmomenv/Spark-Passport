# Spark Pass OIDC Demo 客户端

两个完全独立的客户端，只通过 Spark Pass 的 OIDC 接口登录，不调用 Flarum 登录接口。

| 应用           | 类型         | 地址                  | 技术                         |
| -------------- | ------------ | --------------------- | ---------------------------- |
| Web 服务端应用 | confidential | http://localhost:4101 | Express + openid-client      |
| SPA 公共客户端 | public       | http://localhost:4102 | Vite + oidc-client-ts + PKCE |

## 注册客户端

```bash
DEMO_WEB_CLIENT_SECRET='<至少 32 字符随机值>' pnpm demo:seed
```

脚本会创建/更新 `demo-web` 与 `demo-spa`，输出 Web 客户端 Secret。Client 在 API
启动时加载，创建后需重启 API。

## 启动

```bash
# 终端 1：API（需 PostgreSQL/Redis/Flarum Bridge 已就绪）
pnpm --filter @spark-pass/api dev

# 终端 2
SPARK_PASS_ISSUER=http://localhost:3000 \
DEMO_WEB_CLIENT_SECRET='<上一步输出>' \
DEMO_WEB_PUBLIC_URL=http://localhost:4101 \
pnpm demo:web

# 终端 3
pnpm demo:spa

# Linux 原生应用（系统浏览器 + PKCE）
pnpm demo:linux
```

Linux 应用的说明见 [`linux-app/README.md`](linux-app/README.md)。

## 跨项目 SSO 测试

```bash
DEMO_TEST_USERNAME='<真实论坛测试账户>' \
DEMO_TEST_PASSWORD='<测试账户密码>' \
PLAYWRIGHT_EXECUTABLE_PATH=/usr/bin/google-chrome pnpm test:sso
```

不要将真实密码写入脚本或提交到仓库。

测试内容：

1. 访问 Web Demo，跳转 Spark Pass 登录。
2. 使用真实 Flarum 账户登录。
3. 完成 Web Demo 的 PKCE 授权并读取 UserInfo。
4. 打开 SPA Demo，点击登录。
5. 断言不出现登录表单，直接复用 Spark Pass Session。
6. SPA 完成 PKCE 授权并读取 UserInfo。

## 安全说明

- Web Demo 使用服务端 Session，Client Secret 只在服务端。
- SPA 是公共客户端，不包含 Client Secret，强制 PKCE。
- 两个应用使用不同的 redirect URI 和独立的本地会话。
- Flarum 登录只由 Spark Pass Bridge 在服务端调用。
