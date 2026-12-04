# Windows 实现状态

## 本次交付

采用 Electron + Node.js（报告路线 A）重写跨平台外壳，AgentBus 3（路线 B）替代 UI 自动化；原 Swift/AppKit 与 Resources 不改动。仅参考 StepX 的协议字段与行为，没有复制 Rust 实现。

新增 desktop 主进程、隔离 preload、无远程资源的本地界面；Node built-ins 实现 HTTP、ADB、AgentBus 和消息处理。Windows NSIS/ZIP、归档校验、Windows CI 与第三方通知已配置。

## 实际执行的验证

当前环境 Linux / Node 22.22.1：

- `npm install --ignore-scripts` 成功，生成 package-lock。
- `npm test`：35/35 通过。
- 包括 HTTP → mock TCP AgentBus 3 → 单次 chat.send → history → OpenAI 完成对象的整链路测试。
- 包括分片/合帧、错误协议、RPC ID 匹配、超时不重发、取消本地等待、精确清理 forward、无线设备、Windows ADB 路径分支、网关启动/停止竞争、文件白名单/符号链接越界、UNC 不探测、旧标题请求不干扰新问题。
- `node --check` 主入口/preload/UI/脚本以及 `git diff --check` 通过。
- 官方 npm registry 依赖审计报告 7 项开发打包链传递依赖告警（6 moderate、1 high，minimatch/tar）；未宣称供应链审计通过。默认 npm 镜像不支持 audit endpoint，改用官方 registry 核查。

## 尚未验证 / 未实现

- **没有生成或实测 Windows EXE/安装器**；需在 Windows 或已提供的 Actions workflow 上执行。当前未推送远端、未触发 Actions。
- **没有实体安卓手机互通测试**；AgentBus 服务端可能有额外后台保活或上下文字段要求。
- 不实现完整 StepX、Windows Job Object、手机后台保活、跨断线续等、真实 token 流、OpenAI 工具调用/图片/完整上下文转发、客户端会话隔离、自动更新或代码签名。
- 需要手动选定既有手机会话。不自动 reset，避免破坏用户会话。
- 打包需要维护者提供固定 Windows platform-tools 下载 URL 和独立核实的 SHA256；仓库不伪造校验值，不用 latest 作为固定依赖。
- 上游无 LICENSE；对外分发前仍需作者授权与第三方条款审查。

构建步骤与完整使用边界见 [WINDOWS.md](WINDOWS.md)。
