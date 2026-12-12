# Spark Pass Deepin Sync 客户端与 Go 守护进程实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 GXDE 上实现真实的 Spark Pass 登录与同步守护进程，接管控制中心 Cloud Sync，通过已完成的同步服务端同步全部 10 个设置模块（含个人 Wi‑Fi 密码）。

**Architecture:** Qt5 登录客户端保留窗口外壳，移除 Deepin ID 网页登录与第三方 OAuth 代理；新增 Go 1.27 会话级守护进程。守护进程同时占用 `com.deepin.sync.Daemon` 与 `com.deepin.deepinid`，在 `/com/deepin/sync/Daemon` 与 `/com/deepin/deepinid` 导出控制中心需要的接口；同步数据统一通过各 DDE 守护进程已有的 `com.deepin.sync.Config.Get/Set` 读写，服务端负责认证、加密存储、revision 冲突与审计。

**Tech Stack:** Go 1.27、`github.com/godbus/dbus/v5`、`github.com/coreos/go-oidc/v3`、`golang.org/x/oauth2`、`github.com/zalando/go-keyring`、Qt5/Dtk 客户端、真实 GXDE 控制中心、真实 Spark Pass 与同步服务端、PostgreSQL/Redis。

**Spec:** `docs/superpowers/specs/2026-12-12-deepin-sync-design.md`（尤其 5.1–5.4、12.1–12.10）

## Global Constraints

- 不自行实现 OAuth/OIDC 签名与 Token 密码学；ID Token 验证使用 `go-oidc` + 真实 JWKS。
- 所有同步 API 同时携带 Spark Pass Access Token 与 Device Token。
- 数据只在服务端加密存储；客户端不得把 Wi‑Fi 密码写入日志、异常、审计或 D-Bus debug。
- 控制中心 Cloud Sync 的文件门控路径必须是 `/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon`。
- 守护进程必须同时拥有 bus name `com.deepin.sync.Daemon` 和 `com.deepin.deepinid`。
- `UserInfo` 至少包含 `Username`、数字 `UserID`、`Region=CN`、`Avatar`、`Email`、`Sub`。
- `State` 是 D-Bus 结构 `(is)`；`100` 同步中，`200` 成功，`>=1000` 失败。
- `LastSyncTime` 是 `uint64` 秒。
- 每个小目标完成后立即在对应仓库提交本地 commit。
- 测试不得以 Mock 认证冒充真实认证；集成测试使用真实 PostgreSQL、Redis、Spark Pass、同步服务端和会话总线。
- 不把 `.env`、Token、Device Token、Recovery Code、Wi‑Fi 密码提交进 git。

## Review Focus

- 真实控制中心进程能否看到 Cloud Sync、登录、切换模块并显示状态。
- 第二个设备登录后能否自动恢复 Wi‑Fi 密码，且密码不出现在任何日志。
- 服务端校验真实 DDE 载荷时不误拒绝个人 Wi‑Fi，也不接受企业/VPN/代理凭据。
- Access Token 过期、Refresh Token 轮换、用户封禁后的行为。
- 同步冲突、DDE `Set` 失败、NetworkManager/polkit 拒绝时的错误状态与不回滚破坏。

---

### Task 1: 服务端接受真实 DDE 载荷并过滤 Wi‑Fi

**Files:**
- Modify: `spark-pass-deepin-sync-server/src/sync/modules.ts`
- Create: `spark-pass-deepin-sync-server/src/sync/modules.test.ts`
- Modify: `spark-pass-deepin-sync-server/tests/sync.integration.test.ts`

**Interfaces:**
- Consumes: `SYNC_MODULES`, `validateModuleData(module: SyncModule, data: unknown): unknown`。
- Produces: 同一签名；接受带 `version` 的 JSON 对象；`network` 校验 Base64
  `.nmconnection`。

- [ ] **Step 1: 写失败测试**

`src/sync/modules.test.ts`：

```ts
import { describe, expect, it } from "vitest";
import { validateModuleData } from "./modules.js";

const appearance = {
  version: "1.0", font_size: 9, gtk: "deepin-dark", icon: "deepin",
  cursor: "deepin", font_standard: "Noto Sans CJK TC", font_monospace: "Noto Mono",
};

const wifi = (keyMgmt: string, type = "wifi") => ({
  version: "1.0",
  connections: [{
    type, filename: "Home.nmconnection",
    contents: Buffer.from(
      `[connection]\nid=Home\ntype=${type}\n\n[wifi]\nssid=Home\n\n[wifi-security]\nkey-mgmt=${keyMgmt}\npsk=secret123\n`,
    ).toString("base64"),
  }],
});

describe("validateModuleData", () => {
  it("accepts a real DDE appearance payload", () => {
    expect(validateModuleData("appearance", appearance)).toEqual(appearance);
  });
  it("accepts personal WPA-PSK Wi-Fi", () => {
    expect(validateModuleData("network", wifi("wpa-psk"))).toBeTruthy();
  });
  it("accepts open Wi-Fi", () => {
    expect(validateModuleData("network", wifi("none"))).toBeTruthy();
  });
  it("rejects enterprise Wi-Fi", () => {
    expect(() => validateModuleData("network", wifi("wpa-eap"))).toThrow();
  });
  it("rejects a VPN connection", () => {
    expect(() => validateModuleData("network", wifi("wpa-psk", "vpn"))).toThrow();
  });
});
```

- [ ] **Step 2: 运行并确认失败**

Run: `pnpm vitest run src/sync/modules.test.ts`
Expected: FAIL，appearance 或 network 被拒绝。

- [ ] **Step 3: 实现校验**

- 所有模块必须是 JSON 对象；`version` 为 1–16 字符字符串；序列化 ≤ 256 KiB。
- `network.connections` 最多 100 项；每项 `type === "wifi"`、`filename` 以
  `.nmconnection` 结尾、`contents` 可 Base64 解码。
- 解析 `contents`：只允许 `[wifi-security] key-mgmt` 为 `none`、`wpa-psk`、`sae`
  或缺失；出现 `wpa-eap`、`[vpn]`、`[pppoe]`、`proxy-password` 时拒绝。
- 其他模块只做对象与大小校验。

- [ ] **Step 4: 运行单元测试**

Run: `pnpm vitest run src/sync/modules.test.ts`
Expected: PASS。

- [ ] **Step 5: 更新集成测试**

把 network 写入改为真实 DDE 结构（Base64 `.nmconnection`），断言密文不含
`secret123` 与 SSID；增加企业 Wi‑Fi 返回 400。

- [ ] **Step 6: 运行全部服务端测试**

Run: `pnpm typecheck && pnpm test && pnpm build`
Expected: 全部通过。

- [ ] **Step 7: 提交**

```bash
git -C <workspace>/spark-pass-deepin-sync-server add src/sync/modules.ts src/sync/modules.test.ts tests/sync.integration.test.ts
git -C <workspace>/spark-pass-deepin-sync-server commit -m "feat: accept real DDE sync payloads and filter network secrets"
```

---

### Task 2: 在 Spark Pass 注册本地回环回调与同步客户端

**Files:**
- Create: `Spark-Passport/apps/api/scripts/seed-sync-clients.ts`
- Modify: `Spark-Passport/apps/api/package.json`

**Interfaces:**
- Produces: `deepin-sync` 公共客户端允许
  `http://127.0.0.1:53683/callback`；`deepin-sync-server` introspection 客户端。

- [ ] **Step 1: 检查现有注册方式**

Run: `grep -rn "deepin-sync" <workspace>/Spark-Passport/apps <workspace>/Spark-Passport/scripts`
Expected: 找到上一阶段写入的记录或临时脚本。

- [ ] **Step 2: 写可重复执行的 seed 脚本**

脚本读取 `DATABASE_URL`、`CLIENT_SECRET_ENCRYPTION_KEY`、
`SYNC_INTROSPECTION_SECRET`，幂等 upsert：

- `deepin-sync`：public，redirect `http://127.0.0.1:53683/callback`，scopes
  `openid profile email`。
- `deepin-sync-server`：confidential，secret 来自环境变量。

- [ ] **Step 3: 执行并验证**

Run:

```bash
curl -s http://localhost:3000/.well-known/openid-configuration | jq '.issuer,.token_endpoint,.jwks_uri'
```

Expected: 返回开发或生产 issuer 与端点。

- [ ] **Step 4: 提交**

```bash
git -C <workspace>/Spark-Passport add apps/api/scripts/seed-sync-clients.ts apps/api/package.json
git -C <workspace>/Spark-Passport commit -m "chore: seed deepin sync oidc clients"
```

---

### Task 3: Go 守护进程骨架、配置与凭证存储

**Files:**
- Create: `spark-pass-deepin-client/daemon/go.mod`
- Create: `spark-pass-deepin-client/daemon/cmd/spark-pass-deepin-sync-daemon/main.go`
- Create: `spark-pass-deepin-client/daemon/internal/config/config.go`
- Create: `spark-pass-deepin-client/daemon/internal/credentials/store.go`
- Create: `spark-pass-deepin-client/daemon/internal/logging/logging.go`
- Test: `spark-pass-deepin-client/daemon/internal/config/config_test.go`
- Test: `spark-pass-deepin-client/daemon/internal/credentials/store_test.go`

**Interfaces:**
- Produces:
  - `config.Config{Issuer, ClientID, ServerURL, RedirectURI, StateDir, KeyringService string}`
  - `config.LoadEnv() (Config, error)`
  - `credentials.Store` interface `Get(key string) (string, error)`,
    `Set(key, value string) error`, `Delete(key string) error`；
    `credentials.New(service, fallbackPath string) Store`
  - `logging.Setup(level string) *slog.Logger`（JSON、无参数值）

- [ ] **Step 1: 初始化模块**

Run:

```bash
cd <workspace>/spark-pass-deepin-client/daemon
go mod init spark-pass-deepin-sync-daemon
go get github.com/godbus/dbus/v5@latest
go get github.com/zalando/go-keyring@latest
```

Expected: `go.mod` 生成，依赖下载成功。

- [ ] **Step 2: 写失败测试**

`config_test.go`：环境变量
`SPARK_PASS_SYNC_ISSUER`、`SPARK_PASS_SYNC_CLIENT_ID`、`SPARK_PASS_SYNC_SERVER`、
`SPARK_PASS_SYNC_REDIRECT_URI`、`SPARK_PASS_SYNC_STATE_DIR`；缺省为
`https://passport.spark-app.store`、`deepin-sync`、`https://sync.spark-app.store`、
`http://127.0.0.1:53683/callback`、`$XDG_STATE_HOME/spark-pass-sync`
（无 `XDG_STATE_HOME` 时 `~/.local/state/spark-pass-sync`）。issuer 必须 HTTPS
（`localhost`/`127.0.0.1` 开发环境除外）。

`store_test.go`：用临时目录创建 `credentials.New("test", path)`，在 Secret
Service 不可用时回退文件；`Set/Get/Delete` 往返成功，文件权限 `0600`。

- [ ] **Step 3: 运行并确认失败**

Run: `cd daemon && go test ./internal/config ./internal/credentials`
Expected: FAIL。

- [ ] **Step 4: 实现**

- `config` 用 `os.LookupEnv`，校验 URL 与端口，`os.MkdirAll(StateDir, 0o700)`。
- `credentials` 优先 `go-keyring`；失败时写 JSON 文件（临时文件 + `rename`，
  `os.Chmod(0o600)`）。日志只记录“使用回退存储”，不记录值。
- `logging` 使用 `log/slog` JSON handler 到 stderr。

- [ ] **Step 5: 运行测试**

Run: `cd daemon && go test ./internal/config ./internal/credentials`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): add Go module, config and credential store"
```

---

### Task 4: D-Bus 服务与双 bus name

**Files:**
- Create: `spark-pass-deepin-client/daemon/internal/dbus/service.go`
- Create: `spark-pass-deepin-client/daemon/internal/dbus/properties.go`
- Create: `spark-pass-deepin-client/daemon/internal/dbus/types.go`
- Create: `spark-pass-deepin-client/daemon/internal/dbus/service_test.go`
- Modify: `spark-pass-deepin-client/daemon/cmd/spark-pass-deepin-sync-daemon/main.go`

**Interfaces:**
- Consumes: `Session` interface
  `Login()`, `Logout()`, `SyncNow()`, `IsOnline() bool`, `UserInfo() map[string]dbus.Variant`,
  `SwitcherDump() string`, `SwitcherGet(name) bool`, `SwitcherSet(name, enabled) error`,
  `Snapshot() (state IntString, lastSync uint64)`。
- Produces: `dbus.NewService(conn *dbus.Conn, session Session) (*Service, error)`，
  `Service.Own() error`，`Service.Close()`。

- [ ] **Step 1: 写失败测试**

`service_test.go` 在真实 session bus 上导出服务，使用第二个 `dbus.Conn` 调用：

```go
// 两个 bus name 和两个对象路径
assert nameHasOwner("com.deepin.sync.Daemon")
assert nameHasOwner("com.deepin.deepinid")
// 方法
dump := callString("/com/deepin/sync/Daemon", "com.deepin.sync.Daemon", "SwitcherDump")
assert JSON has keys enabled, network, audio, updater, dock, launcher,
  background, screensaver, appearance, power, screen_edge, peripherals
// 属性
state := getProperty("State") // signature "(is)"
assert state == (100 or 200)
last := getProperty("LastSyncTime") // uint64
userInfo := getProperty("UserInfo") // a{sv}
// 兼容路径
assert methodExists("/com/deepin/deepinid", "com.deepin.deepinid", "Login")
assert methodExists("/com/deepin/deepinid", "com.deepin.sync.Daemon", "Login")
```

`Login()` 必须在 100ms 内返回，不得阻塞等待浏览器。

- [ ] **Step 2: 运行并确认失败**

Run:

```bash
cd daemon
dbus-run-session -- go test ./internal/dbus -run TestServiceContract -v
```

Expected: FAIL。

- [ ] **Step 3: 实现 D-Bus 导出**

- `conn.RequestName("com.deepin.sync.Daemon", dbus.NameFlagDoNotQueue)` 与
  `conn.RequestName("com.deepin.deepinid", ...)`，任一失败即返回错误。
- `/com/deepin/sync/Daemon` 导出 `com.deepin.sync.Daemon`：
  `SwitcherDump() (string, *dbus.Error)`、`SwitcherGet(string) (bool, *dbus.Error)`、
  `SwitcherSet(string, bool) *dbus.Error`、`IsOnline() (bool, *dbus.Error)`、
  `Register(string, string) *dbus.Error`、`OnMessage(map[string]dbus.Variant) *dbus.Error`。
- `/com/deepin/deepinid` 导出 `com.deepin.deepinid`：
  `Login()`、`Logout()`、`Get() ([]byte, *dbus.Error)`、`Set(map[string]dbus.Variant)`、
  `GetToken() (string, *dbus.Error)`（空串）、`HasConfirmPrivacy(string) (bool, *dbus.Error)`、
  `ConfirmPrivacy(string)`、`RevokeAccess(string)`、`UnlockDevice()`。
  同一路径再导出 `com.deepin.sync.Daemon` 的 `Login/Logout` 兼容接口。
- 属性通过手动导出 `org.freedesktop.DBus.Properties` 实现 `Get/GetAll/Set`；
  `State` 用 `IntString{State int32; Description string}`，`LastSyncTime` 用 `uint64`，
  `UserInfo` 用 `map[string]dbus.Variant`。
- 变更时 `conn.Emit` 发送 `StateChanged`、`LastSyncTimeChanged`、
  `UserInfoChanged`、`SwitcherChange`。
- `Credential` 值绝不进入日志。

- [ ] **Step 4: 运行测试**

Run: `cd daemon && dbus-run-session -- go test ./internal/dbus -v`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): export deepin sync dbus contract in Go"
```

---

### Task 5: Spark Pass OIDC 登录、设备注册与 API 客户端

**Files:**
- Create: `spark-pass-deepin-client/daemon/internal/oidc/client.go`
- Create: `spark-pass-deepin-client/daemon/internal/api/client.go`
- Create: `spark-pass-deepin-client/daemon/internal/oidc/client_test.go`
- Create: `spark-pass-deepin-client/daemon/internal/api/client_test.go`

**Interfaces:**
- Produces:
  - `oidc.Client` with `AuthorizeURL(state, nonce, verifier string) string`,
    `WaitCallback(ctx) (code, state string, err error)`,
    `Exchange(ctx, code, verifier string) (*TokenSet, error)`,
    `Refresh(ctx, refreshToken string) (*TokenSet, error)`,
    `UserInfo(ctx, accessToken string) (map[string]any, error)`。
  - `oidc.TokenSet{AccessToken, RefreshToken, IDToken string, Expiry time.Time,
    Sub, Username, Email, Avatar string}`
  - `api.Client` with
    `RegisterDevice(ctx, name, platform, recoveryCode, approverToken string) (*DeviceCredentials, error)`,
    `Get(ctx, module string) (*Record, error)`,
    `Put(ctx, module string, baseRevision int64, data json.RawMessage) (*Record, error)`,
    `Status(ctx) ([]Status, error)`。

- [ ] **Step 1: 写失败测试**

`client_test.go`：

- 用真实 Spark Pass discovery 获取端点；错误 `nonce` 的 ID Token 必须拒绝；
- `AuthorizeURL` 必须含 `code_challenge_method=S256`、`state`、`nonce` 和精确
  `redirect_uri`；
- 用真实 Authorization Code（Playwright 注入本地会话后取得）交换 Token，
  断言 `Sub` 非空、`ClientID=deepin-sync`。

`api/client_test.go` 使用真实同步服务端与真实 Access Token：

- 首次注册返回 `device_token` 与 `recovery_code`；
- 无批准第二次注册返回 403；
- `recovery_code` 注册成功且轮换；
- 写入/读取 appearance，冲突返回 409 + `current`。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && go test ./internal/oidc ./internal/api`
Expected: FAIL。

- [ ] **Step 3: 实现 OIDC**

- `go get github.com/coreos/go-oidc/v3@latest golang.org/x/oauth2@latest`。
- `oidc.NewProvider(ctx, issuer)` + `provider.Verifier(&oidc.Config{ClientID: "deepin-sync"})`。
- PKCE：`oauth2.GenerateVerifier()`、`oauth2.S256ChallengeOption(verifier)`；
  回调比对 `state`；ID Token 比对 `Nonce`。
- 回环服务器绑定 `127.0.0.1:53683`，只处理 `GET /callback`，5 分钟超时。
- 用 `oauth2.Config.Exchange` 与 `TokenSource` 实现刷新；刷新失败清除会话。
- Token 只写 `credentials.Store`：`access_token`、`refresh_token`、`id_token`、
  `device_token`、`recovery_code`。

- [ ] **Step 4: 实现 API 客户端**

- `Authorization: Bearer`，同步请求加 `X-Device-Token`。
- 409 返回 `ErrConflict{Current *Record}`。
- 401 返回 `ErrUnauthorized`；403 返回 `ErrDeviceApprovalRequired`。

- [ ] **Step 5: 运行测试**

Run: `cd daemon && go test ./internal/oidc ./internal/api`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): add spark pass oidc and sync api client"
```

---

### Task 6: DDE 模块端点与同步引擎

**Files:**
- Create: `spark-pass-deepin-client/daemon/internal/modules/modules.go`
- Create: `spark-pass-deepin-client/daemon/internal/engine/engine.go`
- Create: `spark-pass-deepin-client/daemon/internal/state/state.go`
- Create: `spark-pass-deepin-client/daemon/internal/modules/modules_test.go`
- Create: `spark-pass-deepin-client/daemon/internal/engine/engine_test.go`

**Interfaces:**
- Produces:
  - `modules.Endpoints` `map[string]modules.Endpoint`；`Read(ctx) (json.RawMessage, error)`、
    `Write(ctx, []byte) error`。
  - `state.State`：`Enabled bool`、`Modules map[string]bool`、
    `Revision map[string]int64`、`LocalHash map[string]string`、`LastSync int64`；
    `Load(path)`, `Save(path)`。
  - `engine.Engine.SyncOnce(ctx) (engine.Outcome, error)`，`Outcome{State IntString}`。

- [ ] **Step 1: 写失败测试**

`modules_test.go` 用真实会话 bus：

- 每个模块 `Read` 返回含 `version` 的 JSON；`Write(Read())` 不报错；
- `network` 的 `contents` 可 Base64 解码；
- 服务不存在时返回 `ErrUnavailable`，不 panic。

`engine_test.go` 用真实同步服务端与临时 state 文件：

- 首次同步上传所有启用模块；
- 远端 revision 更高时下载并 `Write`；
- 本地 hash 变化时先上传；
- 409 时采用 `current` 后重试一次；
- 单模块 `Write` 失败不阻断其他模块。

- [ ] **Step 2: 运行并确认失败**

Run:

```bash
cd daemon
dbus-run-session -- go test ./internal/modules ./internal/engine -v
```

Expected: FAIL。

- [ ] **Step 3: 实现端点表**

| 模块 | service | path |
| --- | --- | --- |
| network | `com.deepin.daemon.Network` | `/com/deepin/daemon/Network` |
| audio | `com.deepin.daemon.Audio` | `/com/deepin/daemon/Audio` |
| peripherals | `com.deepin.daemon.InputDevices` | `/com/deepin/daemon/InputDevices` |
| updater | `com.deepin.LastoreSessionHelper` | `/com/deepin/LastoreSessionHelper` |
| dock | `com.deepin.dde.daemon.Dock` | `/com/deepin/dde/daemon/Dock` |
| launcher | `com.deepin.dde.daemon.Launcher` | `/com/deepin/dde/daemon/Launcher` |
| background | `com.deepin.daemon.Appearance` | `/com/deepin/daemon/Appearance/Background` |
| screensaver | `com.deepin.daemon.ScreenSaver` | `/com/deepin/daemon/ScreenSaver` |
| appearance | `com.deepin.daemon.Appearance` | `/com/deepin/daemon/Appearance` |
| power | `com.deepin.daemon.Power` | `/com/deepin/daemon/Power` |
| screen_edge | `com.deepin.daemon.Zone` | `/com/deepin/daemon/Zone` |

用 `dbus.Object.Call("com.deepin.sync.Config.Get", 0)` 取 `[]byte`；
`Set` 传 `[]byte`。连接超时 5 秒。

- [ ] **Step 4: 实现引擎**

每个模块：

1. 读本地 JSON，计算 SHA-256。
2. hash 与 `LocalHash` 不同：`PUT baseRevision=Revision`；成功更新；409 用
   `current` 重试一次。
3. 否则 `GET` 远端；远端 revision 更高则 `Write` 并更新。
4. 单模块失败记录错误并继续；最终 `State=200` 或 `1001`。

同步前后由 Session 更新 `State`、`LastSyncTime` 并发送信号。

- [ ] **Step 5: 运行测试**

Run: `cd daemon && dbus-run-session -- go test ./internal/modules ./internal/engine -v`
Expected: PASS。

- [ ] **Step 6: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): sync DDE modules through com.deepin.sync.Config"
```

---

### Task 7: 登录/登出编排、刷新与自动同步

**Files:**
- Create: `spark-pass-deepin-client/daemon/internal/session/session.go`
- Create: `spark-pass-deepin-client/daemon/internal/session/session_test.go`
- Modify: `spark-pass-deepin-client/daemon/cmd/spark-pass-deepin-sync-daemon/main.go`

**Interfaces:**
- Produces: `session.Manager` 实现 Task 4 的 `Session` 接口；
  `New(cfg, creds, oidcClient, apiFactory, engine) *Manager`；
  `Start(ctx)` 启动定时器；`Close()`。

- [ ] **Step 1: 写失败测试**

- `Login()` 立即返回；回调完成后 `UserInfo` 含 `Username`、数字 `UserID`、
  `Region=CN`，`IsOnline=true`。
- `ensureAccessToken()` 在过期前 60 秒刷新；刷新失败触发登出。
- `Logout()` 调 `/revoke`（失败也继续）、删除凭证、清空 `UserInfo`、`IsOnline=false`。
- `Set(map)` 兼容旧客户端 token 字段。
- 登录后立即同步一次；之后每 5 分钟同步。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && dbus-run-session -- go test ./internal/session -v`
Expected: FAIL。

- [ ] **Step 3: 实现**

- `/userinfo` 映射：`Username = name || preferred_username || email`；
  `UserID = int64(sha256(sub)[:6] 大端 & 0x7fff...)`；`Region="CN"`；
  `Avatar`、`Email`、`Sub`。
- 设备注册：无 `device_token` 时注册；`recovery_code` 只存凭证库，并通过
  `notify-send` 提示运行 `spark-pass-sync recovery-code`。
- 定时同步：`time.NewTicker(5*time.Minute)`；`SwitcherSet("enabled", true)`
  触发一次。
- 注销：撤销 refresh token；关闭定时器；清空凭证。

- [ ] **Step 4: 运行测试**

Run: `cd daemon && dbus-run-session -- go test ./internal/session -v`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): orchestrate login, refresh and automatic sync"
```

---

### Task 8: 打包、D-Bus 激活与控制中心门控

**Files:**
- Create: `spark-pass-deepin-client/daemon/data/com.deepin.sync.Daemon.service`
- Create: `spark-pass-deepin-client/daemon/data/com.deepin.deepinid.service`
- Create: `spark-pass-deepin-client/daemon/data/spark-pass-deepin-sync.service`
- Create: `spark-pass-deepin-client/daemon/scripts/install-dev.sh`
- Create: `spark-pass-deepin-client/daemon/scripts/uninstall-dev.sh`
- Create: `spark-pass-deepin-client/daemon/cmd/spark-pass-sync/main.go`
- Create: `spark-pass-deepin-client/daemon/scripts/install_test.sh`
- Modify: `spark-pass-deepin-client/CMakeLists.txt`

**Interfaces:**
- Produces: 安装到
  `/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon`（真实 Go 二进制），
  `/usr/bin/spark-pass-sync`，两个 D-Bus service 文件与用户 systemd unit。

- [ ] **Step 1: 写失败测试**

`install_test.sh` 用 `DESTDIR` 运行安装脚本，断言：

- 门控路径存在、可执行、是 ELF；
- 两个 `.service` 文件存在且 `Exec=` 为绝对路径；
- 不复制 `.env`、token、state；
- `spark-pass-sync status` 可运行。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && ./scripts/install_test.sh`
Expected: FAIL。

- [ ] **Step 3: 实现**

- 安装脚本支持 `DESTDIR`，需要 root 时打印明确的 `sudo` 命令。
- `spark-pass-sync` 子命令：`status`、`login`、`logout`、`sync`、`recovery-code`。
- D-Bus service `Exec=/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon`。
- systemd 用户 unit `Type=dbus`、`BusName=com.deepin.sync.Daemon`、
  `WantedBy=graphical-session.target`。
- CMake 只安装客户端；daemon 由脚本/Makefile 安装，避免 Go 与 CMake 耦合。

- [ ] **Step 4: 运行测试**

Run: `cd daemon && ./scripts/install_test.sh`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon CMakeLists.txt
git -C <workspace>/spark-pass-deepin-client commit -m "feat(daemon): add packaging and control center gate"
```

---

### Task 9: 真实控制中心联调

**Files:**
- Create: `spark-pass-deepin-client/daemon/tests/control_center_test.go`
- Create: `spark-pass-deepin-client/docs/control-center-integration.md`

**Interfaces:**
- Consumes: 已安装 daemon 与真实 `gxde-control-center`。

- [ ] **Step 1: 写失败测试**

- 控制中心进程启动后 Cloud Sync 可见（门控文件存在）。
- `SwitcherDump` 含 11 个模块键。
- `SwitcherSet("appearance", true)` 触发 `SwitcherChange`。
- `Login()` 后 `State` 为 `100` 或 `200`，`UserInfo` 有 `Username`。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && dbus-run-session -- go test ./tests -run TestControlCenter -v`
Expected: FAIL（未安装）。

- [ ] **Step 3: 安装并实测**

Run:

```bash
sudo daemon/scripts/install-dev.sh
systemctl --user daemon-reload
systemctl --user restart spark-pass-deepin-sync
```

打开真实控制中心，点击 Cloud Sync，登录并切换模块；把命令输出与截图路径写入
`docs/control-center-integration.md`。

- [ ] **Step 4: 修复兼容问题**

按真实调用修正方法签名/属性/信号，每次修复后重跑契约测试。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon docs
git -C <workspace>/spark-pass-deepin-client commit -m "test: verify control center cloud sync integration"
```

---

### Task 10: 客户端登录窗口改造

**Files:**
- Modify: `spark-pass-deepin-client/src/ui/login_window.cpp`
- Modify: `spark-pass-deepin-client/src/ui/login_window.h`
- Modify: `spark-pass-deepin-client/src/main.cpp`
- Modify: `spark-pass-deepin-client/src/CMakeLists.txt`
- Create: `spark-pass-deepin-client/daemon/tests/client_login_test.go`

**Interfaces:**
- Consumes: daemon `Login()`、`Logout()`、`UserInfo`。
- Produces: 不依赖 QWebEngine 的登录窗口。

- [ ] **Step 1: 写失败测试**

`client_login_test.go` 启动 daemon 与客户端：

- 未登录时显示登录按钮；
- 点击调用 `com.deepin.sync.Daemon.Login`；
- 登录后窗口隐藏；
- 退出调用 `Logout` 并恢复按钮。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && dbus-run-session -- go test ./tests -run TestClientLogin -v`
Expected: FAIL。

- [ ] **Step 3: 实现**

- 移除 `QWebEngineView`、`QWebChannel`、Deepin URL 与 `OnAuthorized` 代理。
- 用 Dtk `DWidget` 构建品牌页、说明、登录按钮、退出按钮、状态标签。
- 通过 `QDBusInterface("com.deepin.sync.Daemon", "/com/deepin/deepinid",
  "com.deepin.deepinid")` 调用 `Login/Logout`，监听 `UserInfoChanged`。
- CMake 移除 WebEngine/WebChannel。
- 删除所有 token/session 日志。

- [ ] **Step 4: 构建与测试**

Run:

```bash
cd <workspace>/spark-pass-deepin-client
cmake -S . -B build -DCMAKE_BUILD_TYPE=Debug
cmake --build build -j$(nproc)
cd daemon && dbus-run-session -- go test ./tests -run TestClientLogin -v
```

Expected: 构建成功，测试 PASS。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add src CMakeLists.txt daemon docs
git -C <workspace>/spark-pass-deepin-client commit -m "feat(client): replace deepin id web login with spark pass daemon login"
```

---

### Task 11: 端到端双设备验证

**Files:**
- Create: `spark-pass-deepin-client/daemon/tests/e2e_two_device_test.go`
- Create: `spark-pass-deepin-client/docs/e2e-two-device.md`

**Interfaces:**
- Consumes: 两个独立 `SPARK_PASS_SYNC_STATE_DIR` 的 daemon 实例、真实服务端、真实 DDE。

- [ ] **Step 1: 写失败测试**

- 设备 A 登录并开启全部模块，修改 appearance 与一个 Wi‑Fi。
- 设备 B 用 `recovery_code` 注册并同步。
- 断言 B 的 `com.deepin.sync.Config.Get` 返回 A 的 appearance 与 Wi‑Fi。
- 断言数据库密文不含 SSID/PSK，日志不含 PSK。

- [ ] **Step 2: 运行并确认失败**

Run: `cd daemon && dbus-run-session -- go test ./tests -run TestE2ETwoDevice -v`
Expected: FAIL。

- [ ] **Step 3: 实现测试夹具**

两个临时 state 目录与两个 daemon 进程（测试专用 bus name 后缀），共享真实服务端；
结束后清理账户与设备。

- [ ] **Step 4: 运行**

Run: `cd daemon && dbus-run-session -- go test ./tests -run TestE2ETwoDevice -v`
Expected: PASS；结果写入 `docs/e2e-two-device.md`。

- [ ] **Step 5: 提交**

```bash
git -C <workspace>/spark-pass-deepin-client add daemon docs
git -C <workspace>/spark-pass-deepin-client commit -m "test: verify two-device sync including wifi passwords"
```

---

## 自审记录

- 规格覆盖：登录、OIDC、设备注册、10 模块、Wi‑Fi、D-Bus、控制中心、打包、
  双设备、令牌撤销均有任务。
- 语言决策：守护进程 Go，依据本机 `dde-session-daemon` 为 Go 1.27；客户端继续
  Qt5/Dtk。
- 类型一致性：`TokenSet`、`api.Client`、`engine.Engine`、`modules.Endpoint`、
  `session.Manager` 在任务间名称一致。
- 待实测风险：`com.deepin.sync.Config.Set` 对 `network` 的副作用未验证；Task 6
  第一条测试先做“读后原样写回”，失败则改为 NetworkManager 专用适配器。
