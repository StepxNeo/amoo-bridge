# Amoo Bridge 1.1.2

让电脑上的 OpenAI 兼容聊天客户端使用安卓手机里的 Amoo。**非官方工具，需要自己的安卓设备、Amoo 和可用的手机会话，不是云端模型服务。**

## 下载与平台区别

**[v1.1.2 预览版已发布](https://github.com/StepxNeo/amoo-bridge/releases/tag/v1.1.2)**，双平台原生 CI 构建与安装/归档基础检查通过。手机互通仍待真机验证；这不是已签名的稳定发行版。

| 下载 | 文件 |
| --- | --- |
| macOS 安装映像（Apple Silicon + Intel，约 18 MB） | [DMG](https://github.com/StepxNeo/amoo-bridge/releases/download/v1.1.2/Amoo-Bridge-1.1.2-macos-universal.dmg) |
| macOS 完整应用归档 | [ZIP](https://github.com/StepxNeo/amoo-bridge/releases/download/v1.1.2/Amoo-Bridge-1.1.2-macos-universal.zip) |
| Windows x64 安装器（约 122 MB） | [Setup.exe](https://github.com/StepxNeo/amoo-bridge/releases/download/v1.1.2/Amoo.Bridge-1.1.2-Setup-x64.exe) |
| Windows x64 便携归档（约 154 MB） | [ZIP](https://github.com/StepxNeo/amoo-bridge/releases/download/v1.1.2/Amoo.Bridge-1.1.2-x64.zip) |
| 四个文件的完整性校验 | [SHA256SUMS.txt](https://github.com/StepxNeo/amoo-bridge/releases/download/v1.1.2/SHA256SUMS.txt) |

GitHub 发布资产中的 Windows 文件名使用点号 `Amoo.Bridge`；本地构建及 Actions artifact 中为带空格的 `Amoo Bridge`。

| 项目 | macOS | Windows |
| --- | --- | --- |
| 应用 | 原生 Swift / AppKit，macOS 12+ | Electron + Node.js，Windows 10/11 x64 |
| 发行目标 | universal（Apple Silicon + Intel）DMG、ZIP | x64 NSIS 安装器、ZIP |
| 手机通道 | **旧 UI 自动化**，依赖手机前台界面、广播、logcat 与界面读取；不是 AgentBus | **AgentBus 协议 3**，指定已有会话 |
| 连接 | USB 自动连接；没有 Windows 同等无线配对流程 | USB、Android 无线调试，明确选择设备 |
| API Key | 默认 **`sk-amoo`**，应在设置中更改 | 首次随机生成，以窗口为准 |
| 本机路径读取 | 旧逻辑自动识别消息路径并尝试读文件，**没有 Windows 的目录白名单保护** | 默认关闭，开启后仍需明确授权目录 |
| 诊断 | **会保存请求正文**，见下方安全说明 | 默认不记录聊天正文 |

两个平台目标发行包都内置固定 **Google Android SDK Platform-Tools 37.0.3**，通常不需要另装 ADB。不是把 Swift 应用直接编译成 Windows EXE，也不意味着两个平台功能、安全边界或手机兼容性相同。

## 安装

先从上述 Releases 页面下载对应系统的资产和 `SHA256SUMS.txt`，按下文检查哈希。**哈希是完整性检查，不是代码签名或安全认证。**

### Mac

1. 打开 DMG，将 `Amoo Bridge Mac.app` 拖入「应用程序」；或解压 ZIP 后移动应用。不要直接在磁盘映像中长期运行。
2. 启动应用。当前仅做本地 ad-hoc 签名，**没有 Apple Developer ID 签名或公证**。Gatekeeper 可能阻止运行；只在核实来源后考虑系统提供的单个应用「打开」/「隐私与安全性」确认入口。
3. 若系统仍拒绝或单位策略不允许，请停止安装，等待签名发行版或由管理员评估。不要全局关闭 Gatekeeper，也不要把“未签名”理解为已通过安全审查。

### Windows

1. 选择 NSIS `Setup-x64.exe` 按当前用户安装，或把 x64 ZIP **完整解压**到可写目录后打开 `Amoo Bridge.exe`；不要只提取 EXE 或在压缩包内运行。
2. 当前没有 Authenticode 签名或 SmartScreen 信誉保证，可能被拦截。先核对来源和哈希；若没有可信的单应用放行方式，或组织策略禁止，请停止并联系管理员/等待签名版本，**不要关闭 SmartScreen 或杀毒软件**。
3. ZIP 的“便携”只表示运行时与 ADB 随包，设置仍保存在当前用户的应用数据目录；不自动更新。

## 连接手机

### USB（两平台）

1. 手机上安装并登录 Amoo，开启开发者选项和「USB 调试」。使用支持数据传输的线缆连接电脑，必要时选择「文件传输 / MTP」。
2. 手机解锁后确认「允许 USB 调试」，仅授权自己信任的电脑。Windows 如无法识别设备，检查手机厂商 USB 驱动。
3. **Mac：**打开 Amoo 聊天界面并保持手机可交互，等待应用显示 USB 连接；界面变化、锁屏或后台限制可能使 UI 自动化失效。
4. **Windows：**刷新设备，多台设备时明确选择 serial；先在手机创建会话，再点「读取会话列表」，填写并保存目标 `sessionId`。不自动创建、重置或切换手机会话。

### 无线（Windows）

Android 11+ 在同一可信网络开启「无线调试」。先使用**配对页面**的地址、端口和六位配对码，再使用无线调试**主页面**的连接地址连接；两个端口通常不同。刷新后选择该设备。不要把 ADB 暴露到公网，使用后关闭无线调试。

Mac 当前 USB 自动连接逻辑排除无线 serial；不要把 Windows 的无线配对/AgentBus 支持套用到 Mac。Windows 也不会自动猜地址、自动配对或断线重发。

## 客户端只填三行

```text
Base URL: http://127.0.0.1:8788/v1
API Key: 复制应用窗口/设置中的值（Mac 默认 sk-amoo；Windows 是随机值）
模型名: amoo-phone
```

端口被占用时会尝试后续端口，**以应用显示为准**。选择支持自定义 OpenAI Base URL 的客户端，保留 `/v1`，不要再重复拼接。网关只供本机使用，不应通过端口转发或反向代理公开。

## API 能做什么，不能做什么

- 提供 `/v1/models` 和 `/v1/chat/completions`，使用 Bearer Key；它是手机会话桥接，不是完整 OpenAI 服务。
- 只取最后一条用户输入，手机继续使用自己的会话历史；不完整转发 system 提示和客户端多轮历史。问题长度有限（默认最多 1000 字符），不是无限上下文。
- 不支持完整工具调用、图片推理、结构化输出或不同客户端的会话隔离。不要让多个客户端共享敏感手机会话。
- SSE 是等待后返回最终文本的兼容形式，**不是模型逐 token 实时输出**。Windows 会发送等待心跳；不要据此假定 Mac 的流事件细节相同。
- Windows 同时只接受一个请求，忙时返回 409；超时/客户端断开只停止本地等待，**不取消手机任务**。先查看手机结果，再决定是否重试，避免重复发送。
- Windows AgentBus 仅实现最小握手、`sessions.list`、`chat.send`、`chat.history`；手机服务的版本、权限及后台条件仍需真机验证。Mac 仍受旧 UI 自动化限制。

## 文件与隐私：两个平台务必分开看

**Mac 保留旧风险，没有在 1.1.2 中同步完成安全重写：**

- 默认 key 是公开固定值 `sk-amoo`，不是随机秘密；使用前请更改。仅监听回环也不能防止本机其他进程访问。
- 消息里出现可访问的绝对路径或 `~/...` 时，会尝试读取本机文件并发送给手机 Amoo；file part 也可能被转为文本。没有 Windows 的默认关闭和授权目录白名单。不要输入敏感路径或把不可信客户端接入网关。
- 旧预算为最多 3 个文件、每文件读取内容最多 16 KB、问题与文件合计约 8000 字符，可能截断；不支持把二进制/图片当文本理解。
- `/tmp/amoo-gateway.log` 会记录请求正文前缀，`/tmp/amoo-last-body.json` 会保存最后一次聊天请求的**完整 body**。排障前先脱敏；使用后按需要清理这些文件，勿直接上传日志。不要在这一版本处理敏感资料。

**Windows：**随机初始 key 明文保存在当前用户 `settings.json`，不是凭据保险库；默认不记录聊天正文。消息引用本机路径默认不读取，需开启并授权目录，附有文件数/大小/字符预算及真实路径检查；它不是抵御恶意本地进程竞态的文件系统沙箱。消息本身携带的 base64 文本附件不受路径开关控制。默认不开放浏览器跨域；需要浏览器时配置精确 Origin，仍需 Bearer Key。

## 常见问题

- **没有下载资产：**看 [Actions](https://github.com/StepxNeo/amoo-bridge/actions) 的 release 工作流是否成功。推送 tag 或写好文档不等于已发布；不要从未知镜像下载替代包。
- **找不到手机 / unauthorized / offline：**检查数据线、USB 调试授权、驱动和手机解锁状态。多设备明确选 serial；无线确认配对端口与连接端口没有混淆。
- **401 / 连不上：**核对当前端口、Base URL 与 key；Mac 的默认值不适用于 Windows。不要为了排障把监听地址改成公网。
- **Windows 没有会话或等待超时：**先确认手机已有目标会话和可用 AgentBus 服务；查看手机任务是否已执行，不要盲目重试。Windows CI smoke 不验证真实协议互通。
- **Mac 点击/读取失败：**检查手机 Amoo 界面、锁屏和版本变化。Mac 并没有切换到 AgentBus；不要用 Windows 的协议承诺判断 Mac 行为。
- **文件没读出 / 内容不全：**Windows 检查路径读取开关及授权目录；两平台都有文本预算和格式限制。不要通过放宽到整个磁盘来解决授权问题。

## 开发与打包

需要 Node.js（按 `package.json` 的引擎要求），依赖用 `npm ci`。开发 Electron 外壳可 `npm start`；不会启动 Swift Mac UI。详细 Windows 流程见 [docs/WINDOWS.md](docs/WINDOWS.md)，验证边界见 [docs/IMPLEMENTATION-STATUS.md](docs/IMPLEMENTATION-STATUS.md)。

```sh
npm ci
npm test
# Windows 主机：
node scripts/fetch-platform-tools.cjs --platform windows
npm run build:win
# macOS 主机（Xcode Command Line Tools）：
node scripts/fetch-platform-tools.cjs --platform macos
npm run build:mac
```

`build:mac` 使用 `scripts/package-macos.sh`，构建原生 universal app、DMG 和 ZIP；原 `./build.sh` 保留，用于构建 `dist/Amoo Bridge Mac.app`。`build:win` 使用 electron-builder 生成 x64 NSIS + ZIP。不要用 Linux 测试通过来声称完成这两种原生构建。

固定下载脚本按锁文件取得 Google Platform-Tools **37.0.3**：先用官方仓库 metadata 提供的 **SHA1** 核对归档，再记录/锁定 **SHA256** 供后续可复现校验。**锁文件 SHA256 是维护者计算并锁定的值，不是 Google 官方 SHA256 声明。** 不使用 `latest` 别名；打包必须内置真实工具和上游 NOTICE。

`.github/workflows/release.yml` 在 `main` 推送、`push tags v*` 与 `workflow_dispatch` 时构建双平台；tag 触发时上传到 GitHub **prerelease**，手动运行用于构建验证。CI 实际结果和资产以 Actions / Releases 页面为准。当前未配置 API auth；具备远端权限的维护者仍可通过 SSH 推 tag（例如 `git push origin v1.1.2`）触发工作流，不需要把 API token 写进仓库。该操作不是用户安装步骤。

### 检查 SHA256

在资产和同次发布的 `SHA256SUMS.txt` 所在目录：

```sh
# macOS：逐项核对清单
shasum -a 256 -c SHA256SUMS.txt
```

```powershell
# Windows：计算所下载文件，并与清单中的同名条目逐字比较
Get-FileHash '.\Amoo.Bridge-1.1.2-Setup-x64.exe' -Algorithm SHA256
```

ZIP/DMG 同样可计算核对；清单必须来自同次发布。任何不一致都停止安装。清单和资产若同时被替换，哈希不能证明真实性；当前没有签名认证。

## 许可证与致谢

仓库目前**没有项目 LICENSE**；公开源码不等于授予使用、修改或再分发的开源许可。对外分发前需确认作者授权与第三方条款。依赖、Electron 与 Google Platform-Tools 的通知见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，应随包保留原通知文件。

StepX 只作为协议互操作行为参考，**没有复制 StepX 源码**，不宣称拥有其授权、官方合作或背书。
