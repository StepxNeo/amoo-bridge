# 1.1.2 实现与验证状态

本文区分**实现/配置目标**和**实际运行证据**。文档更新本身不证明构建、上传或真机互通已经成功；维护者应在本轮实际检查结束后更新验证结果，不把计划写成完成。

## 1.1.2 交付目标与平台边界

| 平台 | 实现 | 目标产物 | 尚不能据此声称 |
| --- | --- | --- | --- |
| macOS 12+ | 保留原生 Swift/AppKit、旧 UI 自动化；构建 arm64 + x86_64 universal | DMG + ZIP，内置 macOS Platform-Tools 37.0.3 | 已转 AgentBus、已公证、已在两种架构真机验证 |
| Windows 10/11 x64 | Electron + Node.js，AgentBus 协议 3 | NSIS 每用户安装器 + ZIP，内置 Windows Platform-Tools 37.0.3 | 已签名、已验证所有手机版本、与 Mac 功能/安全特性一致 |

- `npm run build:mac` 使用 `scripts/package-macos.sh`；原 `./build.sh` 保留，负责原生 app 构建。Mac 的 ad-hoc 签名只用于本地完整性，不是 Developer ID 签名或 Apple 公证。
- `npm run build:win` 使用 Windows 原生打包链路；Electron 主进程、隔离 preload、本地界面以及 Node HTTP/ADB/AgentBus 实现独立于 Swift。
- 固定下载入口：`node scripts/fetch-platform-tools.cjs --platform windows`（Mac 为 `--platform macos`），锁文件为 `scripts/platform-tools.lock.json`。先通过官方 metadata 的 **SHA1** 核对归档，再计算/锁定 **SHA256** 用于后续可复现校验；**不是 Google 官方 SHA256 声明**，不用 `latest`。
- `.github/workflows/release.yml` 目标为 `push tags v*` 和 `workflow_dispatch` 双平台构建；tag 触发成功后发布 GitHub **prerelease**，保留未签名/未真机验证提示。工作流已配置不等于工作流已成功运行。
- 当前没有远端 API auth，但有权限的维护者可通过 SSH 推 tag；触发、构建成功、发布成功是三个不同状态。资产只有在发布运行成功后才出现在 [Releases](https://github.com/StepxNeo/amoo-bridge/releases)，运行状态见 [Actions](https://github.com/StepxNeo/amoo-bridge/actions)。

## 历史实际验证记录（不是本轮 1.1.2 验收）

此前实现记录的环境为 Linux / Node 22.22.1：

- `npm install --ignore-scripts` 生成 lock；当时 `npm test` 为 35/35 通过。
- 包含 HTTP → mock TCP AgentBus 3 → 单次 `chat.send` → history → OpenAI 完成对象的测试，不是实体手机互通。
- 覆盖分片/合帧、错误协议、RPC ID 匹配、超时不重发、取消本地等待、forward 清理、无线设备分支、Windows ADB 路径分支、网关启停竞争、文件白名单/符号链接越界、UNC 不探测、标题请求不干扰新问题等。
- 当时入口/preload/UI/脚本的 `node --check` 与 `git diff --check` 通过。
- 当时官方 npm registry 审计报告 7 项开发打包链传递依赖告警（6 moderate、1 high，minimatch/tar）；这是历史快照，不是本轮重新审计结论，更不是供应链安全证明。

不得沿用以上数字来声称新增 1.1.2 下载、macOS 打包和发布链路已经通过。当前轮次的命令、测试数和结果由维护者实际执行后追加/更新。

## 本轮状态：待 CI / 真机确认

| 检查 | 文档阶段状态 |
| --- | --- |
| 1.1.2 当前源码单元测试、语法/格式检查 | Linux Node 22：`npm test` 37/37 通过；`bash -n`、Node 语法及 `git diff --check` 通过；Windows CI 同样通过测试 |
| 固定 37.0.3 下载与锁值校验 | 已从 Google HTTPS 下载两个归档，SHA1 匹配官方 SDK 元数据并计算 SHA256；两平台 CI 下载验证通过 |
| macOS universal 编译、随包 ADB 架构、DMG/ZIP、校验和与 smoke | [原生 CI 47257075945](https://github.com/StepxNeo/amoo-bridge/actions/runs/47257075945) 通过；主程序双架构存在性及 Intel runner 启动通过，Apple Silicon 尚未实机运行 |
| Windows NSIS/ZIP、校验和、解压/安装后 smoke | 同次 Windows CI 通过，包括真实静默安装、解压后应用与内置 ADB 检查 |
| tag 触发、双平台 job、prerelease 和最终资产 | [v1.1.2 发布运行 47257655670](https://github.com/StepxNeo/amoo-bridge/actions/runs/47257655670) 成功；[Release](https://github.com/StepxNeo/amoo-bridge/releases/tag/v1.1.2) 已核实四个安装/归档资产和校验清单 |
| Mac Apple Silicon / Intel 设备上的安装和真实聊天 | 待真机 |
| Windows 实体机 + 安卓 USB/无线、会话与真实请求 | 待真机 |

这里“待”是明确的证据边界，不代表测试已失败；也不能以静态审查或 Linux mock 测试替代原生平台结果。CI 的 `--version`、随包 ADB `version`、归档/安装检查只能证明相应 smoke 路径，不能证明手机 UI 或 AgentBus 服务端互通。

## 保留的风险与未实现项

### Mac：旧行为没有同步安全重写

- **仍是 UI 自动化，不是 AgentBus**，依赖手机界面、解锁/前台及 Amoo 行为，UI 更新可能破坏流程；没有 Windows 同等的无线配对入口。
- 默认 key 为 **`sk-amoo`**，不是随机值，使用前应更改；只监听回环不构成本机进程隔离。
- 自动尝试读取消息引用的可访问本机路径，没有 Windows 的默认关闭/授权目录白名单；文件内容会发送到手机 Amoo，存在敏感文件外发风险。
- `/tmp/amoo-gateway.log` 保存请求正文前缀，`/tmp/amoo-last-body.json` 保存最后一次聊天请求完整 body；排障需脱敏，必要时清理，不能宣称默认不留正文。

### Windows：有限协议桥接，不是完整 StepX/OpenAI 服务

- 随机初始 key 明文存于用户 `settings.json`，非凭据保险库；默认不记录聊天正文。路径读取默认关闭，需授权目录，但不能防御恶意本地进程竞态；消息自带文本附件不受路径开关控制。
- 仅最小 AgentBus 3 握手、`sessions.list`、`chat.send`、`chat.history`；手动选择已有会话，不自动 reset；服务端额外上下文/后台条件需真机确认。
- 仅最后一条用户输入和手机自身历史；不完整转发客户端上下文，不做客户端会话隔离；并发 409、不排队。无真实 token 流、工具调用、图片或结构化输出承诺。
- 超时/断开只停止本地等待，不取消手机任务，不自动重发、后台保活或跨断线续等。
- 未实现 Windows Job Object；无 shell 的 `execFile` 与超时不保证递归终止全部后代。退出不终止共享 ADB server。

### 发布与授权

- 两平台均无正式发行代码签名；Mac 无公证，Windows 无 SmartScreen 信誉保证；不指导全局关闭系统防护，不把校验和当签名。
- 不实现自动更新。没有项目 LICENSE，不能推断公开源码授予分发许可；正式分发仍需作者授权与第三方条款审查。
- StepX 仅作协议行为参考，**没有复制 StepX 源码**，不宣称其授权或官方背书。

普通用户安装、三行配置、隐私风险和排障见 [README](../README.md)；Windows 开发、固定下载、打包与完整边界见 [WINDOWS.md](WINDOWS.md)。
