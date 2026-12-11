# Spark Pass Linux Demo

Linux 原生 OIDC 示范，遵循 RFC 8252 推荐模式：

- 公共客户端（public），**没有 Client Secret**
- 使用系统默认浏览器（`xdg-open`），不使用嵌入式 WebView
- 回环地址回调：`http://127.0.0.1:53682/callback`
- Authorization Code + PKCE S256
- 校验 `state`、`nonce`、ID Token 签名
- 登录后调用 UserInfo 显示用户资料
- Token 只保存在进程内存，不写磁盘

## 注册 Client

首次使用需要注册公共客户端 `demo-linux`：

```bash
cd /path/to/Spark-Passport
DEMO_WEB_CLIENT_SECRET='<32+ 字符>' pnpm demo:seed
```

脚本会创建：

```text
client_id:    demo-linux
client_type:  public
redirect_uri: http://127.0.0.1:53682/callback
```

也可以由管理员在 `/admin/apps` 手动创建，类型选 `public`。

Client 在 Spark Pass API 启动时加载，创建后需重启 API。

## 运行

```bash
cd /path/to/Spark-Passport

SPARK_PASS_ISSUER=http://localhost:3000 \
pnpm demo:linux
```

生产环境：

```bash
SPARK_PASS_ISSUER=https://passport.spark-app.store pnpm demo:linux
```

程序会：

1. 读取 Discovery 文档。
2. 启动本地 `127.0.0.1:53682` 回调服务器。
3. 打开系统浏览器到 Spark Pass。
4. 等待回调，换取 Token。
5. 校验 ID Token。
6. 调用 UserInfo 并打印：

```text
登录成功
  sub:        ...
  用户名:     example
  邮箱:       ...
  邮箱验证:   是
  头像:       https://bbs.spark-app.store/assets/avatars/...
```

## 无浏览器调试

只打印授权 URL，不打开浏览器：

```bash
DEMO_LINUX_OPEN_BROWSER=0 pnpm demo:linux
```

## 配置

| 变量                      | 默认值                  |
| ------------------------- | ----------------------- |
| `SPARK_PASS_ISSUER`       | `http://localhost:3000` |
| `DEMO_LINUX_CLIENT_ID`    | `demo-linux`            |
| `DEMO_LINUX_PORT`         | `53682`                 |
| `DEMO_LINUX_OPEN_BROWSER` | `1`                     |
| `DEMO_LINUX_TIMEOUT_MS`   | `180000`                |

如果修改端口，需要同步更新注册的 redirect URI。

## 安全说明

- 不要改成嵌入式 WebView 登录。
- 不要把 Token 写入配置文件、日志或磁盘。
- 不要添加 Client Secret；这是公共客户端。
- 固定回环端口是为了满足 Spark Pass 的精确 redirect URI 校验。
