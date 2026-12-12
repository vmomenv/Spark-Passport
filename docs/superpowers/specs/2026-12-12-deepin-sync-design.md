# Spark Pass × GXDE 云同步设计

日期：2026-12-12
状态：待确认
安全方案：C（服务端托管密钥）

## 1. 目标

把 GXDE 控制中心 Cloud Sync 的全部模块接入星火通行证，并替换缺失的 Deepin
同步守护进程与闭源服务端：

- 身份认证：Spark Pass OIDC
- 客户端：改造 `deepin-deepinid-client`，新增同步守护进程
- 服务端：新建 `spark-pass-deepin-sync-server`
- 同步模块：Network、Sound、Mouse、Update、Dock、Launcher、Wallpaper、
  Theme、Power、Corner
- Wi‑Fi：包含密码，新设备登录后自动恢复

## 2. 已确认的安全取舍

选择方案 C：

- 服务端使用主密钥加密存储同步数据。
- 新设备通过 Spark Pass 登录后自动拉取并解密同步数据。
- 服务端具备解密 Wi‑Fi 密码的能力。
- 服务端被攻破、主密钥泄漏或数据库+密钥同时泄漏时，攻击者可获取 Wi‑Fi 密码。

这不是端到端加密。必须通过部署、访问控制、密钥管理和审计降低风险。

## 3. 非目标

- 不兼容 Deepin 闭源服务端协议。
- 不迁移旧 Deepin 云端的既有数据（没有公开接口/数据导出）。
- 不改动 GXDE 控制中心的 Cloud Sync UI，除非 D-Bus 契约无法兼容。
- 不实现 Deepin ID 账户登录。
- 不同步用户文件、相册、浏览器数据。
- 不在第一期实现跨用户共享。

## 4. 总体架构

```text
GXDE 控制中心 Cloud Sync
        │ D-Bus com.deepin.sync.Daemon
        ▼
spark-pass-deepin-sync-daemon（新）
  ├── Spark Pass OIDC 登录（系统浏览器 + PKCE）
  ├── 本地设备密钥/Refresh Token（系统密钥环）
  ├── 设置采集与应用（DDE D-Bus / NetworkManager）
  ├── 冲突处理
  └── HTTPS 客户端
        │
        ▼
spark-pass-deepin-sync-server（新）
  ├── Spark Pass Access Token 校验（/userinfo）
  ├── 设备与模块记录
  ├── AES-256-GCM 加密存储
  └── PostgreSQL
```

两个新项目：

1. `<workspace>/spark-pass-deepin-client`
   - 基于 `GXDE-OS/deepin-deepinid-client`
   - Qt/QML/QWebEngine 登录 UI 改为 Spark Pass
   - 新增 `spark-pass-deepin-sync-daemon`
   - 包名/二进制保持控制中心可调用的 D-Bus 服务名
2. `<workspace>/spark-pass-deepin-sync-server`
   - Node.js + TypeScript + Express + Prisma + PostgreSQL
   - 独立部署，复用 Spark Pass 作为 IdP
   - 不进入现有 Spark Pass Monorepo，避免耦合

## 5. 客户端设计

### 5.1 二进制与服务

- `deepin-deepinid-client`：保留名称，作为登录/授权 UI 与 D-Bus 激活入口。
- `spark-pass-deepin-sync-daemon`：常驻用户会话，负责同步。
- D-Bus：
  - `com.deepin.deepinid`（登录会话，兼容现有控制中心）
  - `com.deepin.sync.Daemon`（同步状态与模块开关）

启动方式：

- 控制中心点击登录 → 激活 `com.deepin.deepinid.Client`
- 登录完成 → 启动/唤醒 sync daemon
- 用户注销 → daemon 清理内存 Token，保留系统密钥环中的 Refresh Token（可选）

### 5.2 Spark Pass 登录

不使用内嵌 WebEngine 登录 Deepin ID。改为 RFC 8252：

1. daemon 生成 `state`、`nonce`、PKCE verifier。
2. 打开系统浏览器到 Spark Pass `/auth`。
3. 回环回调：`http://127.0.0.1:<固定端口>/callback`。
4. 换取 Access/Refresh Token。
5. 校验 ID Token。
6. 调用 `/userinfo` 获取 `sub`。
7. 将 Refresh Token 存入系统密钥环（`libsecret`）。
8. 将 Session 映射为控制中心期望的 `UserInfo`。

固定回环端口需要在 Spark Pass 注册多个本地 redirect URI；默认使用
`http://127.0.0.1:53683/callback`。

### 5.3 同步守护进程

实现控制中心需要的 D-Bus 方法/属性：

`com.deepin.sync.Daemon`：

- `SwitcherDump()`：返回模块状态的稳定序列化格式
- `SwitcherGet(name)` / `SwitcherSet(name, bool)`
- `IsOnline()`
- `Register(name, path)`
- `OnMessage(map)`
- 属性 `State`、`UserInfo`、`LastSyncTime`
- 信号 `SwitcherChange`、`StateChanged`、`UserInfoChanged`

`com.deepin.deepinid`：

- `Login`、`Logout`
- `GetToken`、`SetToken`
- `UserInfo`、`HardwareID`、`MachineName`
- 隐私确认方法

实现前必须从控制中心生成的 C++ D-Bus 头文件核对精确签名，不能凭旧文档猜测。

### 5.4 模块适配器

每个模块一个独立适配器，负责采集、应用和冲突合并：

> 2026-12-12 修正：所有模块统一通过目标守护进程的
> `com.deepin.sync.Config.Get/Set` 读写，详见 12.10。下表列出实际服务。

| 模块        | 数据来源                           | 说明                                       |
| ----------- | ---------------------------------- | ------------------------------------------ |
| network     | `com.deepin.daemon.Network` | 包含 Wi‑Fi SSID、安全类型、密码、DNS 的 JSON |
| audio       | DDE Audio D-Bus                    | 音量、输出设备、声音主题                   |
| peripherals | DDE InputDevices                   | 鼠标、触控板、键盘                         |
| updater     | 更新设置                           | 自动更新、镜像源                           |
| dock        | DDE Dock                           | 位置、大小、插件                           |
| launcher    | DDE Launcher                       | 布局、排序                                 |
| background  | 壁纸/屏保配置                      | 路径、模式、屏保                           |
| appearance  | 主题、字体、图标、光标             | 注意本机路径差异                           |
| power       | 电源管理                           | 休眠、合盖、亮度策略                       |
| screen_edge | 热区/边缘                          | 触发区域                                   |

每个适配器必须先完成“读取本机真实值 → 应用测试值 → 恢复”实验，才能接入同步。
不允许用静态假数据。

### 5.5 Wi‑Fi 密码

- 只在 `network` 模块中同步。
- 密码进入服务端加密载荷，不进入日志、错误信息、D-Bus 调试输出。
- 应用 Wi‑Fi 密码使用 NetworkManager secret agent 或 DDE 授权接口；不得把密码
  写入普通配置文件。
- 新设备恢复后，由 NetworkManager 重新创建连接。
- 删除连接/关闭同步时，服务端对应密文删除，客户端本地不保留额外副本。

### 5.6 冲突处理

- 服务端每模块维护单调递增 `revision`。
- 客户端推送必须带 `baseRevision`。
- 冲突返回 `409` 和当前服务端版本。
- 标量模块：按 `updatedAt` + `deviceId` 最后写入胜出。
- 列表模块（network/dock/launcher）：按稳定 ID 合并；删除使用 tombstone。
- Wi‑Fi：按连接 UUID 合并；同 UUID 冲突以最近更新为准。

## 6. 服务端设计

### 6.1 技术栈

- Node.js 22 + TypeScript
- Express 5
- Prisma 6 + PostgreSQL
- Redis（限流/短期缓存）
- Zod
- Vitest + Supertest

### 6.2 认证

- 客户端携带 `Authorization: Bearer <Spark Pass access_token>`。
- 服务端调用 Spark Pass `/userinfo` 校验并取 `sub`。
- 短期缓存 `token hash -> sub`，不记录完整 Token。
- Token 过期后客户端用 Refresh Token 重新获取。
- 服务端不信任客户端提交的 `sub`。

### 6.3 API

```text
GET  /health
GET  /v1/sync/status
POST /v1/devices
GET  /v1/sync/:module
PUT  /v1/sync/:module
DELETE /v1/sync
```

同步载荷：

```json
{
  "module": "network",
  "baseRevision": 7,
  "deviceId": "uuid",
  "updatedAt": "2026-12-12T00:00:00Z",
  "data": { "...": "..." }
}
```

服务端返回：

```json
{
  "module": "network",
  "revision": 8,
  "updatedAt": "...",
  "data": { "...": "..." }
}
```

### 6.4 数据模型

```text
sync_accounts
  id uuid pk            # Spark Pass sub
  created_at

sync_devices
  id uuid pk
  account_id uuid fk
  name
  platform
  last_seen_at
  created_at

sync_records
  account_id uuid
  module text
  revision bigint
  ciphertext bytea
  nonce bytea
  key_version int
  updated_at
  deleted bool
  PRIMARY KEY(account_id, module)

sync_user_keys
  account_id uuid pk
  wrapped_dek bytea
  key_version int
  created_at

sync_audit_logs
  id
  account_id
  device_id
  action
  module
  created_at
  metadata jsonb        # 不含秘密
```

### 6.5 加密

- `SYNC_MASTER_KEY`：32 字节，部署环境提供，不进入数据库。
- 每个账户生成随机 DEK（32 字节），用 KEK AES-256-GCM 封装。
- 模块载荷用 DEK AES-256-GCM 加密，AAD 包含
  `accountId + module + revision + keyVersion`。
- 服务端解密后通过 TLS 返回给已认证设备。
- 主密钥轮换：重新封装所有 DEK；载荷无需重加密。
- 备份必须同时包含数据库和 `SYNC_MASTER_KEY`；否则无法恢复。
- 日志、审计、错误信息不得包含 Wi‑Fi 密码、Token、DEK。

### 6.6 部署

- 独立 Docker Compose：server + PostgreSQL + Redis + Nginx。
- HTTPS。
- 只接受 Spark Pass 签发的 Access Token。
- 生产预检：主密钥、数据库、Redis、Spark Pass 可达性。
- 备份/恢复脚本。

## 7. 控制中心兼容

优先复用现有 Cloud Sync UI：

- 保持服务名 `com.deepin.deepinid` 与 `com.deepin.sync.Daemon`
- 保持已有模块名
- 保持 `SwitcherDump/Get/Set` 语义
- 登录按钮继续激活 `deepin-deepinid-client`

如果控制中心依赖闭源实现的内部细节，才修改控制中心；修改范围仅限同步模块和登录调用。

## 8. 分阶段交付

### 阶段 1：服务端骨架

- 新项目、数据库、加密、Spark Pass token 校验
- sync API、设备、审计、测试
- 不做客户端

### 阶段 2：客户端登录与 D-Bus 守护进程

- 替换登录为 Spark Pass OIDC
- 实现两个 D-Bus 服务
- 控制中心能显示登录状态和模块开关
- 先同步一个模块（appearance）端到端

### 阶段 3：低风险模块

- appearance、background、screen_edge、power、dock、launcher、audio、peripherals、updater

### 阶段 4：Network / Wi‑Fi

- NetworkManager 读取/应用
- Wi‑Fi 密码加密同步
- 新设备自动恢复
- 多设备冲突

### 阶段 5：端到端与安全验收

- 两台真实设备
- 离线/断网/Token 过期/主密钥轮换
- 备份恢复
- 安全审计

## 9. 测试

- 服务端单元：加密、AAD、revision、冲突、认证、限流
- 集成：真实 PostgreSQL + Spark Pass
- 客户端：D-Bus 契约测试、模块读取/应用测试
- 端到端：设备 A 修改设置 → 设备 B 自动恢复
- 安全：未认证、过期 Token、跨账户、篡改密文、重放、Wi‑Fi 密码不落日志
- 灾难：主密钥丢失、数据库恢复、密钥轮换

## 10. 风险

1. 闭源守护进程的精确 D-Bus 行为未知 → 以控制中心生成头文件和真实调用为准。
2. 不同 DDE/GXDE 版本的系统设置 API 不一致 → 适配器按版本探测。
3. NetworkManager 修改 Wi‑Fi 需要授权 → 需设计 secret agent。
4. 方案 C 的服务端可解密 Wi‑Fi 密码 → 必须保护主密钥和数据库。
5. GXDE 控制中心可能依赖闭源实现未文档化的字段 → 通过真实联调修正。
6. 工程量远大于普通登录接入 → 必须按阶段验收，不能一次性交付。

## 11. 验收标准

- 控制中心 Cloud Sync 显示已登录 Spark Pass 账户。
- 10 个模块开关均能真实读写同步数据。
- 设备 A 修改设置，设备 B 登录后自动恢复。
- Wi‑Fi 密码可恢复，但不出现在日志/审计/API 错误中。
- 服务端数据库只存密文。
- 未认证/跨账户请求被拒绝。
- 两台设备冲突有确定结果。
- 备份恢复后数据可用。

---

# 12. 源码审查修正（以此节为准）

以下结论来自实际 GXDE 控制中心与客户端源码审查，优先级高于前文尚未修正的描述。

## 12.1 登录触发与 D-Bus 拓扑

控制中心实际行为：

- `SyncWorker` 的 `DeepinId` 代理：
  - service: `com.deepin.sync.Daemon`
  - path: `/com/deepin/deepinid`
- 点击登录调用的是 `com.deepin.sync.Daemon` 上的 `Login()`，不是直接激活
  `com.deepin.deepinid.Client`。
- 控制中心同时从 `com.deepin.sync.Daemon` 读取：
  - `com.deepin.sync.Daemon`
  - `com.deepin.deepinid`

因此新守护进程必须同时注册两个 bus name：

```text
com.deepin.sync.Daemon
com.deepin.deepinid
```

并在两处导出客户端/控制中心实际调用的 interface。不能假设它们是两个独立服务。

必须实现 union of：

- `com.deepin.sync.Daemon`
  - `SwitcherDump() -> s`（JSON 字符串）
  - `SwitcherGet(s) -> b`
  - `SwitcherSet(s, b)`
  - `IsOnline() -> b`
  - `Register(s, s)`
  - `OnMessage(a{sv})`
  - 属性 `State`（`IntString`，即 `(is)`）、`LastSyncTime`（`t`，秒）、
    `UserInfo`（`a{sv}`）
- `com.deepin.deepinid`
  - `Login`、`Logout`
  - `Get`/`Set(QVariantMap)`（客户端实际调用）
  - `GetToken`/`SetToken`（XML 声明，需兼容）
  - `UserInfo`、`HardwareID`、`MachineName`
  - 控制中心版本还包含 `GetHardware`、`UnlockDevice`、`IsLogin`、`DeviceUnlocked`

实现前以控制中心生成头文件与真实 introspection 为准。

## 12.2 控制中心 UI 门控

Cloud Sync 是否出现不是 D-Bus 决定，而是文件检查：

```cpp
QFile::exists("/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon")
```

该检查在控制中心启动时执行一次，文件不存在则整个模块隐藏。

两个方案：

1. 安装真实 daemon 到该精确路径。
2. 给控制中心打最小补丁，改为 D-Bus 探测。

同时详情页只在：

```text
UserInfo["Region"] == "CN"
```

时显示。需要决定是否让新客户端返回 `Region=CN`，或补丁控制中心。

## 12.3 UserInfo 必须包含数字 UserID

旧客户端：

```cpp
userInfo().value("UserID").toLongLong() <= 0
```

会取消登录。Spark Pass `sub` 是 UUID，不能直接作为 `UserID`。

设计：

- `UserInfo["UserID"]` 使用稳定的数字映射（例如服务端生成的 64 位 ID）。
- `UserInfo["Username"]` 使用显示名。
- `UserInfo["Region"]` 为 `CN`（若接受）。
- Spark Pass UUID 单独保存在 `sub` 字段，不替换数字 UserID。

## 12.4 Network 不是 DDE 网络 D-Bus

控制中心 Network 模块直接使用 NetworkManagerQt：

- 读取已有 Wi‑Fi 密码：`Connection::secrets()` / `GetSecrets`
- 需要 NetworkManager secret agent / polkit 授权
- 写回：`AddConnection` / `Update2`

因此设计中的“DDE Network D-Bus”占位不成立。需要：

- 注册 NetworkManager secret agent；
- 处理授权拒绝；
- 处理 802.1x/EAP、VPN、PPPoE、代理凭据；
- Wi‑Fi 合并键使用 `SSID + security type`，不使用连接 UUID。

同步范围必须明确：是否包含企业 Wi‑Fi、VPN、代理密码。

## 12.5 Updater 与 Proxy 是高危模块

更新镜像源同步等于远程代码执行入口；代理同步可被用于中间人攻击。

必须：

- 镜像源使用官方 allowlist；
- 代理只允许已知协议与显式用户确认；
- 从“低风险模块”批次移出；
- 应用前做本地备份与回滚。

## 12.6 加密与令牌修正

- 分离 `dek_version`（载荷 AAD）与 `master_key_version`（DEK 封装）。
- 主密钥不要只放 Docker env；使用 KMS/HSM 或独立 0400 secret 文件。
- 数据库备份与主密钥备份分离，禁止同一份备份同时包含两者。
- 删除账户时删除 DEK，实现 crypto-shredding。
- 回环端口使用临时端口（RFC 8252），不要固定 `53683`；Spark Pass 需要支持
  loopback 动态端口匹配，或明确注册多个端口。
- 同步服务端必须校验 Access Token 的 audience/scope，不能只用 `/userinfo` 接受任意
  Spark Pass Client 的 Token。
- 增加设备凭证：设备生成密钥对，注册后由服务端签发 device token；仅持有用户
  Access Token 不足以拉取全部 Wi‑Fi 密码。
- 登出必须撤销 Refresh Token 并清理系统密钥环。
- 移除源码中现有的 token/session 日志。

## 12.7 客户端技术栈修正

旧客户端是 Qt Widgets + Dtk，不是 QML。改造沿用 Qt Widgets，避免重写。

同步守护进程使用 **Go 1.27**，与系统核心 `dde-session-daemon` / `dde-system-daemon`
保持一致：单静态二进制、`github.com/godbus/dbus/v5` 提供 D-Bus、`go-oidc` +
`golang.org/x/oauth2` 处理 OIDC。理由：

- 本机 `dde-session-daemon` 为 Go 1.27.4 + cgo + GLib/Gio；
- GXDE 辅助守护进程有 Python + pydbus，但核心设置守护进程是 Go；
- 长时间运行、处理 Token 与 Wi‑Fi 密码的进程更适合静态类型与单二进制部署；
- 不引入 Python 运行时、GI 版本和 `PYTHONPATH` 依赖。

## 12.10 已安装 DDE 守护进程自带 `com.deepin.sync.Config`（2026-12-12 实测）

原设计假设需要为每个模块编写独立的 DDE D-Bus / NetworkManager 适配器。实测本机
GXDE 6.1 后确认：各设置守护进程已经导出 `com.deepin.sync.Config`：

```text
Get() -> ay     # UTF-8 JSON 字节串
Set(ay)         # 应用 JSON 字节串
```

已确认可用且返回真实配置的模块：

| 模块 | 服务 | 对象路径 |
| --- | --- | --- |
| appearance | `com.deepin.daemon.Appearance` | `/com/deepin/daemon/Appearance` |
| background | `com.deepin.daemon.Appearance` | `/com/deepin/daemon/Appearance/Background` |
| audio | `com.deepin.daemon.Audio` | `/com/deepin/daemon/Audio` |
| peripherals | `com.deepin.daemon.InputDevices` | `/com/deepin/daemon/InputDevices` |
| updater | `com.deepin.LastoreSessionHelper` | `/com/deepin/LastoreSessionHelper` |
| dock | `com.deepin.dde.daemon.Dock` | `/com/deepin/dde/daemon/Dock` |
| launcher | `com.deepin.dde.daemon.Launcher` | `/com/deepin/dde/daemon/Launcher` |
| screensaver | `com.deepin.daemon.ScreenSaver` | `/com/deepin/daemon/ScreenSaver` |
| power | `com.deepin.daemon.Power` | `/com/deepin/daemon/Power` |
| screen_edge | `com.deepin.daemon.Zone` | `/com/deepin/daemon/Zone` |
| network | `com.deepin.daemon.Network` | `/com/deepin/daemon/Network` |

所有载荷都是带 `"version": "1.0"` 的 JSON 对象，例如：

```json
{
  "version": "1.0",
  "font_size": 9,
  "gtk": "deepin-dark",
  "icon": "deepin",
  "cursor": "deepin",
  "font_standard": "Noto Sans CJK TC",
  "font_monospace": "Noto Mono"
}
```

`network` 返回 `connections[]`，每项包含 `type`、`filename` 和 `contents`；`contents`
是 `.nmconnection` 文件的 Base64 文本，**包含 Wi‑Fi PSK 明文**。实测包含 `wpa-psk`
与开放网络。

因此修正设计：

1. 同步守护进程不再为每个模块直接调用 DDE 属性接口，而是统一代理
   `com.deepin.sync.Config.Get/Set`。这既覆盖 10 个控制中心模块，又避免重新实现
   每个守护进程的完整设置协议。
2. 服务端载荷校验从“自定义 Wi‑Fi 结构”改为“带 `version` 的 JSON 对象”，并为
   `network` 增加隐私过滤器：解析 `contents`，只允许个人 Wi‑Fi（开放、WPA‑PSK、
   SAE），拒绝企业 EAP、VPN、PPPoE 与代理凭据。
3. `background` 使用 `Appearance` 的 `/Background` 子路径，而不是单独的守护进程。
4. 实测 `com.deepin.sync.Config.Get` 已返回 Wi‑Fi PSK，`Set` 原样写回也能成功，因此
   v1 不需要单独实现 NetworkManager secret agent；仍需在 `Set` 失败时把状态标记为
   失败，不能静默忽略。
5. `Get` 返回的 JSON 已包含明文 Wi‑Fi 密码，daemon 必须只把它交给同步服务端的
   加密请求，禁止写日志、审计或 D-Bus 调试输出。
6. `UserInfo["UserID"]` 以十进制字符串暴露给 Qt 客户端，避免 Qt5 泛型
   `QDBusInterface` 在解析嵌套 `a{sv}` 中的 64 位整数时失败；控制中心用
   `toLongLong()` 读取仍然有效。

## 12.8 测试修正

- 必须运行真实 GXDE 控制中心进程做 D-Bus 契约测试。
- 测试 NetworkManager 授权同意/拒绝、polkit 拒绝、重复 SSID。
- 测试坏 dock/launcher/power 配置的回滚。
- 测试主密钥轮换与 AAD 版本。
- 不允许仅用 mock 验证控制中心可见性。

## 12.9 待拍板问题

1. 是否保留旧客户端作为“第三方应用 OAuth 授权代理”的 `Register/Authorize/
OnAuthorized` 协议？如果保留，需要兼容一整套应用授权会话；如果放弃，Spark Pass
   将取代它，但现有依赖该协议的应用会失效。
2. 是否允许修改 GXDE 控制中心？最小修改可解决文件门控、服务名/接口差异、Region
   门控；不修改则必须精确兼容所有旧行为并在固定路径安装 daemon。
3. Network 同步范围：仅 WPA‑PSK 个人 Wi‑Fi，还是包含 802.1x/EAP、VPN、PPPoE、
   代理密码？
4. 设备凭证强度：是否接受“新设备 Spark Pass 登录后自动注册并获取 device token”，
   还是要求旧设备批准/二次确认？
5. 主密钥托管：KMS/HSM、独立 secret 文件，还是环境变量？备份是否由不同人/系统
   分开保管？
