# Amoo Bridge — macOS / Windows

## Windows 新增实现（1.1.0）

保留下方原始 Swift/macOS 应用；新增 `desktop/` 中的 **Electron + Node.js Windows 外壳**，独立实现 AgentBus 3 通道和 OpenAI 兼容网关。不是把 AppKit 直接编译为 EXE，也没有复制 StepX 的 AGPL 源码。

- 支持 USB / 无线 ADB、明确选择设备和目标会话、托盘常驻、单实例、Windows 登录启动。
- `adb forward tcp:0 localabstract:agentbus` → 协议 3 握手 → `chat.send` → 按 `runId` 轮询历史，严格识别终态；不会自动重发。
- `/v1/models`、`/v1/chat/completions`、Bearer 鉴权、合成 SSE（等待心跳，完成后一次返回文本）。只监听 `127.0.0.1`，随机初始密钥，默认不开放浏览器跨域。
- 仅发送最后一条用户输入，手机继续使用指定会话自身的历史；不提供完整 OpenAI 工具调用、图片、结构化输出或多会话隔离语义。请勿多个客户端共享敏感手机会话。
- 文件 part 支持 UTF-8 文本。读取消息中引用的本机路径默认关闭，需开启并明确授权目录；有文件数、字节数及总字符预算。
- Windows 构建目标：每用户 NSIS `Setup-x64.exe` + 含运行时与 ADB 的便携 ZIP + `SHA256SUMS.txt`。

开发运行：

```powershell
npm ci
npm test
# 可选：指定已有 ADB；也支持应用内填写和 SDK/PATH 探测
$env:AMOO_ADB_PATH = 'C:\Android\platform-tools\adb.exe'
npm start
```

在窗口中连接设备，点击「读取会话列表」，填写并保存目标 `sessionId`，再复制 Base URL / API Key / 模型名到客户端。请先在手机创建会话；程序不自动重置现有会话。

**打包方式、固定版本 ADB 下载校验、Windows Actions 操作及验证范围见 [Windows 文档](docs/WINDOWS.md)。** `npm run build:win` 需要 Windows 和已核实的 Windows platform-tools；当前不把未执行的 Windows 构建或真机互通当作已验证结果。

上游目前没有 LICENSE；本次修改不授予对原项目的分发权。正式发布衍生软件前需取得作者授权。第三方依赖与 ADB 通知见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

---

## 原 macOS 版本

让电脑上的聊天客户端用上手机里的 Amoo。Mac 本机跑一个 OpenAI 兼容网关，USB 连手机即可。非官方工具。

**用法**：双击 `dist/Amoo Bridge Mac.app`；手机开启 USB 调试、USB 用途切到「传输文件 / MTP」后连线；客户端填三行——

- Base URL：`http://127.0.0.1:8788/v1`
- API Key：`sk-amoo`
- 模型名：`amoo-phone`

端口被占用会自动顺延，以界面显示为准。改动源码后执行 `./build.sh` 重新构建。

**电脑文件注入**：Amoo 只有手机侧的文件能力，电脑文件由网关代读——客户端消息里出现真实存在的绝对路径（`/Users/...`、`~/...`、`E:\...` 等）或附带 file part 时，网关读出内容以内嵌文本随消息发给 Amoo，Amoo 收到的就是纯文本，不会再去手机存储里找。预算：问题 1000 字符 + 文件内容共 8000 字符，单文件 16KB、最多 3 个，超限自动截断；二进制文件和图片无法内嵌，只给提示。上限可在 `main.swift` 的 `kMax*` 常量处调整。

