# Windows x64 开发、打包与验证

应用版本：**1.1.0**。Electron 主入口约定为 `desktop/main.cjs`。本链路只构建 Windows x64：NSIS 每用户安装器 + 便携 ZIP。现有 Swift/macOS 构建不受影响。

## 环境与依赖

- Windows 10/11 x64；CI 使用 `windows-2022`、Node.js 24 / npm。
- 精确固定 Electron `45.6.0`、electron-builder `26.18.0`（创建链路时通过 npm registry 确认可用，不是占位版本）。升级须更新并审查 lock。
- 根目录 `package-lock.json` 已通过 `npm install` 生成。之后开发和 CI 一律 `npm ci`；本链路不手写 lock。
- 当前官方 registry `npm audit` 报告 electron-builder 的开发/打包传递依赖存在 7 项告警（6 moderate、1 high，涉及 minimatch/tar）；生产应用自身无 npm 运行时依赖。不能据此声称整个供应链无漏洞；打包环境不要处理不可信归档/构建输入，正式发布前需复查上游修复。未使用跨 major overrides 强行替换打包库，以免在没有 Windows 构建验证时引入不兼容。
- 没有项目 LICENSE 时，不应推断本项目具有任何开源授权。打包软件的第三方授权见 `THIRD_PARTY_NOTICES.md`。

## 本地开发：不需要下载 ADB

```powershell
npm ci
npm test
$env:AMOO_ADB_PATH = 'C:\Android\platform-tools\adb.exe'
npm start
```

`AMOO_ADB_PATH` 是桌面主入口应支持的显式 adb 路径约定；也可以按应用入口支持的 PATH 查找策略使用本机已安装 adb。开发不要求存在 `vendor/platform-tools`，不自动联网下载，`npm start` 不做发行门禁。可在应用入口支持的设备缺失状态下运行界面。不要把带有个人设备信息的配置放入仓库。

打包时则**必须带真实 Windows ADB**：`vendor/platform-tools` 会作为完整目录复制到 `resources/tools/platform-tools`，桌面入口应使用 `process.resourcesPath` 定位，不从 ASAR 中执行 adb。不存在此目录不会被静默视为“可选”；`npm run build:win` 会直接失败。显式开发路径不替代发行包内的 ADB。

## 取得固定版本 Windows platform-tools

仓库没有填入未经验证的 Google SHA256；也不把 `platform-tools-latest-windows.zip` 当作固定版本。当前 CI 使用 **workflow_dispatch 必填 URL + 预期 SHA256** 的人工锁定方式。push/PR 只运行测试，不声称生成可发行包。

维护者须先独立确认**具体固定版本** Windows ZIP 和其 SHA256，例如由可信 Google SDK 仓库元数据定位版本与下载项（`https://dl.google.com/android/repository/repository2-1.xml`），再通过可信渠道确认对应归档的 SHA256。注意 XML 可能只提供 SHA1，不能把 SHA1 填入 SHA256 参数，也不能在同一不可信下载后把刚算出的 hash 当作“独立验证”。若没有可信预期 SHA256，不运行发布打包、不编造 hash。不使用第三方未知重打包、不使用 latest 别名。

提供已确认值后，本地 Windows 可执行：

```powershell
./scripts/fetch-platform-tools.ps1 `
  -Url 'https://trusted.example/fixed-version/platform-tools_rXX.X.X-windows.zip' `
  -Sha256 '<independently-verified-64-hex-sha256>'
```

上面 URL/hash **仅表示格式，不是可用来源或真实 hash**。脚本只接受 HTTPS、拒绝 latest 字样；下载到临时目录；**比较实际 SHA256 与外部输入的预期值，不一致立即失败**；在解压之前限制 ZIP 路径；执行 `adb.exe version`；检查 `adb.exe`、`AdbWinApi.dll`、`AdbWinUsbApi.dll` 的 PE 签名以及原始 NOTICE；验证成功才放入 `vendor/platform-tools`。完整平台工具目录保留上游通知。

也可将自行独立核实的官方固定 Windows platform-tools 完整解压到 `vendor/platform-tools`，不经过下载脚本。运行 `npm run adb:verify` 可确认基本结构与可执行性，但该命令本身不证明来源，维护者仍须保留归档来源和预期校验记录。二进制 vendor 目录不提交 Git。

## 构建和产物

在 Windows 仓库根目录运行：

```powershell
npm ci
npm test
npm run adb:verify
npm run build:win
npm run artifacts:verify
npm run smoke:win
```

`build:win` 拒绝 Linux/macOS、验证 Windows ADB 后调用 electron-builder，显式 `--publish never`。产物：

- `release/Amoo Bridge-1.1.0-Setup-x64.exe`：NSIS 每用户安装；不请求提权；可选择安装路径。
- `release/Amoo Bridge-1.1.0-x64.zip`：解压即用，含 Electron runtime 和真实 ADB。
- `release/SHA256SUMS.txt`：两个归档的 SHA256。`artifacts:verify` 会重新读取归档并逐项比较，非仅打印 hash。

这里默认**未签名**，且禁用自动签名发现与 EXE 资源编辑。Windows SmartScreen 警告属于预期行为；不应宣传为已签名、已通过信誉验证。将来采用代码签名必须独立配置安全凭据与审核。

`npm run smoke:win` 对 unpacked 目录内的打包 ADB 执行 `version`，并对 Electron 可执行文件执行 `--version`。主入口应输出一行精确 `1.1.0` 后以 0 退出，不打开窗口、不启动网关、不驻留后台。也可指定 ZIP 解压或安装后的 exe：

```powershell
node scripts/smoke-windows.cjs 'C:\SomeDirectory\Amoo Bridge.exe'
```

注意此处是应用版本，不是 `electron --version` 的运行时版本；版本应与 package.json 一致。

## GitHub Actions

1. 提交源码、测试和维护者生成的 lock。
2. push/PR 在 Windows runner 上执行 `npm ci`、`npm test`。
3. 手动触发 Windows workflow，输入已独立确认的固定归档 HTTPS URL 和 SHA256（均必填）。输入通过环境变量传递，不插入 PowerShell 代码。
4. 构建 job 在测试通过后下载并严格校验 ADB，构建两种产物，重新验证产物 SHA256，运行 unpacked smoke。
5. 实际解压 ZIP 并 smoke；实际执行 NSIS `/S` 每用户安装，再对安装目录内的 ADB 和 Electron `--version` smoke。
6. 只上传 Actions artifact（14 天），**不创建 GitHub Release，不使用 release 写权限，不自动发布**。

Actions artifact 的 SHA256 清单用于完整性检查，不是数字签名或独立来源证明；正式分发前应通过可信渠道提供清单。

## 首次连接与请求

1. 启动后通过 USB 连接并授权电脑，或在 Android 11+ 开启无线调试：先用配对页面地址和六位码配对，再用无线调试主页面的连接地址连接。两者端口通常不同。
2. 刷新设备。多台设备时填写明确的 serial，程序不会任选一台。
3. 在手机创建目标聊天会话；点击「读取会话列表」，把返回的会话 ID 填入 `sessionId` 后保存。不自动创建、重置或切换现有会话。
4. 复制窗口的 Base URL、随机生成的 API Key、模型名到 OpenAI 兼容客户端。端口被占用时最多尝试后续 19 个端口，以窗口显示为准。

```powershell
$headers = @{ Authorization = 'Bearer <窗口中的 API Key>' }
$body = @{ model = 'amoo-phone'; messages = @(@{ role = 'user'; content = '你好' }); stream = $false } | ConvertTo-Json -Depth 5
Invoke-RestMethod -Uri 'http://127.0.0.1:8788/v1/chat/completions' -Headers $headers -ContentType 'application/json; charset=utf-8' -Method Post -Body ([System.Text.Encoding]::UTF8.GetBytes($body))
```

### 当前实现范围与安全边界

- **没有实现 Windows Job Object**。ADB 用 `execFile` 直接运行、无 shell、隐藏窗口、UTF-8 输出、超时和输出上限；这不保证递归结束任意后代进程。ADB server 是系统共享服务，不会在退出时 `kill-server`。本程序不启动 scrcpy、Python 或 Java。
- 无线设备与 USB 同等支持，但不会猜测地址或自动配对；每次请求重新建立自己所有的 forward/AgentBus 连接，不做后台自动配对、唤醒、保活 lease 或自动重发。断线后恢复设备再发新请求；不承诺长任务自动续等。
- AgentBus 仅实现协议 3 的最小握手、`sessions.list`、`chat.send` 与 `chat.history`。不实现 StepX 全部功能；服务端可能要求额外上下文或后台服务条件，需真机确认。
- 完成判断要求同一 `runId` 的最新 assistant 消息含明确终态，依赖历史按时间升序返回；不猜测缺少 `runId` 的回复，最多查询最近 100 条。任务超时或客户端断开只停止本地等待，**不取消手机任务**；先查手机结果再决定重试。
- OpenAI 接口只取最后一条用户输入（最多 1000 字符）并复用指定手机会话；不完整转发系统提示/多轮历史，也不隔离不同客户端。并发请求返回 409，不排队。无设备时返回真实错误，不伪造演示回复。
- SSE 为等待心跳 + 最终文本和结束帧，不是 token 流；SSE 头发出后的错误在流内以 `error` JSON 返回。
- API Key 明文存于当前用户应用数据目录 `settings.json`，不应当作系统凭据保险库。默认不记录聊天正文；健康检查不泄露密钥或会话。浏览器必须配置精确 Origin，仍需 Bearer Key。
- 引用本机路径读取默认关闭，并要求授权目录（解析真实路径，阻止常规符号链接越界）；不是应对恶意本地进程同时替换目录的文件系统安全边界。消息自身携带的 base64 文本附件不需要开启路径读取。
- 应用不自动更新。便携 ZIP 的“便携”指运行时/ADB 随包，用户设置仍放在 Electron 的当前用户应用数据目录。

## 验证边界

Linux 可以运行 `npm test`、`node --check scripts/*.cjs`（逐文件），并对打包配置/脚本做静态审查；Linux 不能证明 Windows 安装器或 Electron 正常工作。未在 Windows CI 运行通过前，不应声称 Windows 打包成功。Windows CI 的安装、归档和 `--version` smoke 也**不是**实体手机测试：USB 驱动、设备授权、ADB 连接、Amoo/StepX 协议互通、界面与真实请求需要 Windows 真机和安卓设备单独验证。

StepX 仅用于协议行为参考；没有复制其代码或声称拥有其授权。该说明不替代对新增依赖和分发权利的审查。
