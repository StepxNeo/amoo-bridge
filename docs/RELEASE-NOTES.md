## macOS / Windows 安装包预览版

- macOS：原生 Swift / AppKit 应用，Universal（Apple Silicon + Intel），DMG 拖入 Applications 安装，另提供 ZIP。
- Windows：Electron 桌面网关，x64 每用户 NSIS Setup.exe 和便携 ZIP；AgentBus 3 通道支持 USB / 无线 ADB。
- 两个平台均内置固定版本 Google platform-tools 37.0.3，构建前核对项目锁定的归档大小、SHA1 与 SHA256；保留第三方许可通知。
- 发布后的 SHA256SUMS.txt 汇总两个平台的四个安装/归档文件；SHA256SUMS-macos.txt 另列 macOS 产物。各平台 Actions artifact 内保留各自构建时的清单。

### 安装与安全提示

**这是未签名/未公证的预览版本，不是生产稳定版。** macOS 仅 ad-hoc 签名，没有 Developer ID 或 Apple 公证；Windows 没有 Authenticode 签名。系统可能阻止启动或显示警告。仅在确认项目来源与校验值后按系统提供的针对单个应用的审批方式处理，不要关闭全局防护。

构建工作流执行基础打包、归档、版本、ADB 和安装 smoke 测试；这些检查不代替实体手机、USB 驱动、UI 或长任务兼容性测试。

**两平台当前内核不同：** macOS 保留原 UI 自动化实现；Windows 使用独立 AgentBus 3 实现。macOS 旧版默认密钥为 sk-amoo，并保留旧路径文件读取与 /tmp 诊断日志行为；请阅读 README 的平台差异及安全说明。Windows 首次随机生成密钥，本机路径读取默认关闭。

不支持完整 OpenAI 工具调用/图片/多客户端会话隔离；SSE 为合成最终回复而非真正逐 token 输出。失败或超时后请先确认手机结果，避免重复执行任务。

使用和构建说明：https://github.com/StepxNeo/amoo-bridge#readme
