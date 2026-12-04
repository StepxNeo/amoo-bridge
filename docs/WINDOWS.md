# Windows x64：安装、开发、打包与验证（1.1.2）

Windows 使用 Electron + Node.js，入口为 `desktop/main.cjs`；目标产物为 x64 NSIS 每用户安装器和含运行时/ADB 的 ZIP。**macOS 另走原生 Swift universal DMG + ZIP 链路，仍是旧 UI 自动化，并未使用本页的 AgentBus 实现。** 普通用户先看 [README](../README.md)。

## 下载与安装

从 [v1.1.2 Release](https://github.com/StepxNeo/amoo-bridge/releases/tag/v1.1.2) 获取已发布的预览安装包；Windows 原生 CI 的构建、归档及真实静默安装 smoke 已通过，仍未验证实体手机。下列为本地构建文件名，GitHub 下载资产将 `Amoo Bridge` 规范化为 `Amoo.Bridge`：

- `Amoo Bridge-1.1.2-Setup-x64.exe`：NSIS 每用户安装器，不请求提权，可选安装路径。
- `Amoo Bridge-1.1.2-x64.zip`：完整解压后运行 `Amoo Bridge.exe`，含 Electron runtime 和固定 Google Platform-Tools 37.0.3。
- `SHA256SUMS.txt`：核对同次发布的归档完整性。

```powershell
Get-FileHash '.\Amoo Bridge-1.1.2-Setup-x64.exe' -Algorithm SHA256
```

将输出与清单同名条目比较，ZIP 同理；不一致停止安装。SHA256 不是签名或来源认证。

当前**未做 Authenticode 代码签名**，SmartScreen 可能阻止运行，也没有信誉保证。只从可信发布页面下载；若系统没有可信的单应用确认入口或组织策略不允许，停止并联系管理员/等待签名版本。不要全局关闭 SmartScreen 或杀毒软件。应用不自动更新；ZIP 的设置仍在当前用户 Electron 应用数据目录，不是完全无痕便携。

## 首次连接与请求

1. 手机开启 USB 调试，用数据线连接，解锁后确认授权；必要时切到文件传输模式并安装手机厂商 USB 驱动。
2. 无线方式需要 Android 11+ 的无线调试：先填配对页面地址与六位码，再用主页面连接地址连接。配对和连接端口通常不同；不要暴露到公网。
3. 刷新设备，多设备时明确选择 serial，程序不会任选一台。
4. 手机先创建目标聊天会话；点击「读取会话列表」，保存返回的目标 `sessionId`。不自动创建、重置或切换手机会话。
5. 客户端填写以下三项；端口冲突最多尝试后续 19 个端口，以窗口为准：

```text
Base URL: http://127.0.0.1:8788/v1
API Key: 窗口中的随机 API Key（不是 Mac 默认的 sk-amoo）
模型名: amoo-phone
```

请求示例：

```powershell
$headers = @{ Authorization = 'Bearer <窗口中的 API Key>' }
$body = @{ model = 'amoo-phone'; messages = @(@{ role = 'user'; content = '你好' }); stream = $false } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri 'http://127.0.0.1:8788/v1/chat/completions' -Headers $headers -ContentType 'application/json; charset=utf-8' -Method Post -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
```

## 开发环境

- Windows 10/11 x64；CI 使用 Windows runner。Node.js 版本须满足 `package.json`（最低 22.12.0），CI 的精确版本以工作流为准。
- Electron `45.6.0`、electron-builder `26.18.0` 及传递依赖由 `package-lock.json` 固定，使用 `npm ci`，升级须审查 lock。
- 历史 npm 审计记录存在打包开发依赖告警，不能将“应用无 npm 运行时依赖”解释为供应链无漏洞。发布前复查审计和上游修复；不要让打包环境处理不可信归档或构建输入。
- 项目没有 LICENSE，第三方通知不授予 Amoo Bridge 的使用或分发许可；见 [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)。

本地开发可以使用已有 ADB，不要求预先下载 vendor：

```powershell
npm ci
npm test
$env:AMOO_ADB_PATH = 'C:\Android\platform-tools\adb.exe'
npm start
```

也可在应用中填写 ADB 路径或使用 SDK/PATH 探测。`npm start` 不自动下载工具，也不是发行门禁；无设备可以查看界面，但不能验证手机功能。不要提交个人设置或设备信息。

## 固定下载 Google Platform-Tools 37.0.3

```powershell
node scripts/fetch-platform-tools.cjs --platform windows
npm run adb:verify
```

统一 Node 下载脚本读取 `scripts/platform-tools.lock.json`，下载固定官方归档，不用 `latest` 别名，也不要求每次手工填 URL/hash。锁定过程先对照 Google SDK 仓库 metadata 的 **SHA1** 验证归档，再计算并锁定 **SHA256**，后续下载按锁文件核验，支持可复现构建。

**这里的 SHA256 是维护者在核对官方 metadata SHA1 后计算、锁定的值，不是 Google 发布的官方 SHA256。** SHA1 与 SHA256 不可混填，也不能宣称锁文件提供了独立的官方 SHA256 背书。官方 metadata 入口：<https://dl.google.com/android/repository/repository2-1.xml>。更新版本时须重新审查下载来源、metadata、归档内容与锁值，不能只换 URL 或跳过校验。

打包必须带真实完整 Windows 工具目录：`vendor/platform-tools` 会复制到 `resources/tools/platform-tools`，从 ASAR 外运行，保留上游 NOTICE 和相关 DLL；目录不提交 Git。缺少或无效的 ADB 会使打包失败，开发用 `AMOO_ADB_PATH` 不替代随包 ADB。`adb:verify` 是结构/执行检查，不能单独证明下载来源或分发权利。

## 构建、校验与 smoke

在 Windows 仓库根目录运行：

```powershell
npm ci
npm test
node scripts/fetch-platform-tools.cjs --platform windows
npm run adb:verify
npm run build:win
npm run artifacts:verify
npm run smoke:win
```

`build:win` 拒绝非 Windows 主机，验证 ADB 后调用 electron-builder，显式 `--publish never`；本地构建不会自动创建 Release。输出在 `release/`，文件名见上文。`artifacts:verify` 重新读取归档核对 SHA256，不是仅打印 hash。

`smoke:win` 运行打包目录 ADB 的 `version`，并用 Electron 应用的 `--version` 检查应用版本：应精确输出 `1.1.2` 并以 0 退出，不打开窗口或启动网关。可以检查 ZIP 解压/安装后的程序：

```powershell
node scripts/smoke-windows.cjs 'C:\SomeDirectory\Amoo Bridge.exe'
```

这不是 Electron 运行时版本测试，也不是 UI 或实体手机测试。完整发行验证还应检查 ZIP 解压、NSIS 安装后路径及随包工具。没有执行或没有看到成功结果的检查，不能写成“通过”。

## GitHub Actions 与发布

统一入口为 `.github/workflows/release.yml`：

- `push` tag `v*` 与 `workflow_dispatch` 触发双平台构建，分别使用 Windows 与 macOS 原生 runner。
- Windows 目标为 x64 NSIS + ZIP；Mac 为原生 Swift universal DMG + ZIP，不是 Electron Mac 包。
- tag 触发的成功运行发布 **GitHub prerelease**，附归档与校验清单；手动运行用于构建验证，不应假定会发布 Release。
- 未签名/未真机验证的状态应保留在发行说明里；CI 通过不等于可宣称生产可用。

当前没有配置用于远端 API 操作的 auth，不代表不能发布：有权限的维护者可通过 SSH `git push origin v1.1.2` 触发 tag 工作流；GitHub Actions 发布依赖工作流自己的权限配置。不要向仓库写入个人 token。**推送成功只代表触发，不代表构建或发布成功**；在 [Actions](https://github.com/StepxNeo/amoo-bridge/actions) 和 [Releases](https://github.com/StepxNeo/amoo-bridge/releases) 确认最终结果。

## 实现范围与安全边界

- AgentBus 3：`adb forward tcp:0 localabstract:agentbus` → 握手 → 单次 `chat.send` → 按 `runId` 查询 `chat.history`。另支持 `sessions.list`。不复制 StepX 源码，也不实现其完整功能。
- 每次请求重新建立自身 forward/连接；无后台自动配对、唤醒、保活 lease 或断线自动重发。断线后恢复设备再发新请求。
- 完成判断要求同一 `runId` 最新 assistant 消息有明确终态，依赖历史时间升序，最多查询最近 100 条；不猜测缺失 `runId` 的回复。超时或客户端断开**不取消手机任务**，先查手机结果再重试。
- OpenAI 接口只取最后一条用户输入（最多 1000 字符）并复用手机会话，不完整转发 system/历史，不隔离客户端；并发返回 409，不排队。无设备返回真实错误，不伪造演示回复。
- SSE 是等待心跳和最终文本/结束帧，不是 token 流；头已发出后的错误用流内 `error` JSON 返回。
- 只监听 `127.0.0.1`，Bearer 随机初始 key 明文保存在当前用户 `settings.json`，不等于凭据保险库。默认不记录聊天正文；健康检查不泄露 key/会话。浏览器需精确 Origin 和 Bearer Key。
- 本机路径读取默认关闭，开启后需授权目录，检查真实路径/常规符号链接越界及预算；不是抵御恶意本地进程替换目录竞态的安全沙箱。消息自带 base64 文本附件不要求开启路径读取。
- ADB 用 `execFile` 无 shell 调用，有隐藏窗口、UTF-8、超时和输出上限；**没有 Windows Job Object**，不能保证递归结束任意后代进程。退出时不 `kill-server`，因为 ADB server 是系统共享服务。不启动 scrcpy/Python/Java。
- 不实现真实 token 流、工具调用、图片、完整上下文转发、客户端会话隔离、自动更新或代码签名。

**与 Mac 对比：**Mac 没有以上随机默认 key/默认关闭路径读取/目录白名单/默认不记录正文这一整套承诺。Mac 默认 `sk-amoo`，会自动尝试读消息引用的本机路径，并在 `/tmp/amoo-gateway.log`、`/tmp/amoo-last-body.json` 留存正文片段/完整请求。排障需脱敏，不应处理敏感信息。详见 README。

## 验证边界与排障

Linux 的单元测试、mock AgentBus 集成测试、语法检查与静态审查，不能证明 Windows NSIS、Electron 界面、USB 驱动或手机协议兼容。Windows CI 安装/归档/`--version` smoke 也不能代替实体 Windows + 安卓测试；服务端后台条件、设备授权、真实请求及恢复路径仍待验证。

找不到设备先查线缆/授权/驱动；无线先查配对与连接端口；401 检查窗口随机 key；409 等待前一请求；超时先看手机，勿盲目重发。提交问题只附脱敏日志，不附 `settings.json`、key、完整聊天或文件内容。实际验证记录见 [IMPLEMENTATION-STATUS.md](IMPLEMENTATION-STATUS.md)，最终以维护者实际运行结果更新，不以本文推断。
