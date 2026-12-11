# Deepin ID / 云同步旧系统审计

审计对象：本机已安装的 `deepin-deepinid-client 7.0.2gxde1`（GXDE 版本），
以及公开源码 `GXDE-OS/deepin-deepinid-client`、`GXDE-OS/gxde-control-center`。

## 1. 组件拆分

旧系统不是单一应用，而是三层：

```text
控制中心 Cloud Sync 模块
        │ D-Bus com.deepin.sync.Daemon
        ▼
deepin-deepinid-daemon（同步守护进程，闭源/未安装）
        │
        ▼
Deepin ID 云服务（闭源）

deepin-deepinid-client（登录窗口）
        │ D-Bus com.deepin.deepinid
        ▼
登录/Token 会话
```

### 已安装

- `deepin-deepinid-client`：登录窗口，QWebEngine + QWebChannel。
- `gxde-control-center`：包含 Cloud Sync 与 Network/WiFi 设置界面。
- `deepin-daemon`：DDE 系统设置守护进程（外观、网络等），**不包含云同步实现**。

### 未安装/未运行

- `/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon` 不存在。
- D-Bus `com.deepin.sync.Daemon` 没有运行。
- 因此控制中心的 Cloud Sync 会判定 `syncIsValid = false`，同步功能实际不可用。

`syncworker.cpp` 中明确检查：

```cpp
m_model->setSyncIsValid(
    QFile::exists("/usr/lib/deepin-deepinid-daemon/deepin-deepinid-daemon")
);
```

## 2. 登录客户端实际做什么

源码：`src/ui/login_window.cpp`、`src/ui/sync_client.cpp`

- 使用内嵌 QWebEngine 加载 Deepin ID 登录页。
- 默认 OAuth 回调：
  `https://sync.deepinid.deepin.com/oauth/callback`
- 登录成功后将 token 信息通过 D-Bus `Set(QVariantMap)` 交给
  `com.deepin.deepinid`。
- 登录客户端本身**不做同步**：

```cpp
auto reply = d->daemonIf->Set(d->session);
```

没有 WiFi、文件、设置同步逻辑。它只负责拿到会话并交给同步守护进程。

## 3. 控制中心云同步模块

源码：`gxde-control-center/src/frame/modules/sync/syncmodel.cpp`

`moduleMap()` 定义的同步项：

```cpp
{ Network,   { "network" } },
{ Sound,     { "audio" } },
{ Mouse,     { "peripherals" } },
{ Update,    { "updater" } },
{ Dock,      { "dock" } },
{ Launcher,  { "launcher" } },
{ Wallpaper, { "background", "screensaver" } },
{ Theme,     { "appearance" } },
{ Power,     { "power" } },
{ Corner,    { "screen_edge" } }
```

结论：

- **Network 设置被纳入云同步**。
- WiFi 不是单独的同步项，而是 DDE Network 设置的一部分。
- 因此云同步开关开启且后端支持时，WiFi 网络配置**有可能**随 `network` 模块同步。
- 但同步守护进程与云服务后端闭源，公开源码无法确认：
  - 是否包含 WiFi 密码；
  - 密码是否加密；
  - 是否只同步 SSID/代理/DNS 等非敏感字段。

不能根据客户端源码断言“同步 WiFi 密码”，也不能断言“不同步”。

## 4. 隐私政策中的描述

旧客户端随包提供的隐私政策提到云同步会读取：

- 设备信息
- 系统信息
- 系统语言、声音、电源、鼠标
- 主题、壁纸、启动器、Dock、热区
- 应用配置

政策描述为“系统配置同步”，未明确列出 WiFi 密码字段。具体数据仍由闭源后端决定。

## 5. 本机实际状态

- `deepin-deepinid-client` 已安装但未运行。
- 只有 D-Bus 激活文件：
  `com.deepin.deepinid.Client`
- 没有 `deepin-deepinid-daemon`。
- 没有 `~/.config/deepinid` 或 `~/.local/share/deepinid`。
- 因此当前系统不存在可用的隐藏云同步功能，也不存在本地 WiFi 同步实现。

## 6. 对“改造成星火通行证”的影响

### 可以复用的部分

- Qt/QWebEngine 登录窗口 UI 结构。
- D-Bus 客户端/会话模型。
- 控制中心 Cloud Sync 的模块列表与开关 UI。

### 必须替换的部分

- Deepin ID OAuth 登录页 → Spark Pass OIDC。
- Deepin ID Token → Spark Pass Access/Refresh Token。
- `com.deepin.deepinid` 的 `Set(QVariantMap)` 会话协议。
- 所有 Deepin 云服务地址。

### 服务端

Deepin ID 服务端和同步后端**没有公开源码**，无法克隆改造。可选路线：

1. 只改造客户端，接入现有 Spark Pass OIDC；不实现云数据同步。
2. 新建独立同步服务，使用 Spark Pass 做身份认证，自行设计设置/WiFi 同步协议。
3. 保持 Deepin 同步守护进程，只替换登录入口；需要编写 Token 适配层，且仍依赖闭源 daemon。

路线 2 涉及 WiFi 密码等敏感数据，必须先明确：

- 是否同步 WiFi；
- 是否保存密码；
- 加密与密钥管理；
- 用户授权与撤销；
- 多设备冲突策略；
- 数据保留与删除。

## 7. 建议的两个新项目

### 项目 A：`spark-pass-deepin-client`

基于 `GXDE-OS/deepin-deepinid-client`：

- 移除内嵌 Deepin ID 登录页。
- 使用系统浏览器 + 回环回调 + PKCE 的标准原生 OIDC 流程。
- 使用 Spark Pass 的 `sub` 作为账户标识。
- 保留控制中心 Cloud Sync UI 时，明确标注“仅身份登录，未实现数据同步”。

已克隆到：

```text
<workspace>/spark-pass-deepin-client
```

### 项目 B：`spark-pass-deepin-sync-server`（待确认）

由于 Deepin 同步服务端闭源，这是新建项目，不是 fork：

- 使用 Spark Pass OIDC 认证。
- 只实现明确批准的同步模块。
- 默认不同步 WiFi 密码。
- 若同步 WiFi，必须端到端加密并单独授权。

在确认同步范围和隐私策略前，不应创建“假同步服务”。

## 8. 结论

- 旧客户端没有隐藏的本地同步或 WiFi 功能。
- 控制中心把 `network` 纳入云同步，因此 WiFi 相关配置**可能**被同步，但闭源后端无法验证。
- 本机同步守护进程缺失，旧云同步实际上不可用。
- 可安全复用的是登录 UI 与控制中心同步框架，不能复用闭源同步协议。
- 服务端没有公开源码，必须新建并重新定义数据范围，不能假装“改造”。
