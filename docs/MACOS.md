# macOS 原生构建与打包

macOS 继续使用现有 **Swift + AppKit + WKWebView**：`Sources/main.swift`、`Sources/AmooDriver.swift` 与 `Resources/index.html`。不运行 Electron，也不复用 Windows 的 electron-builder 产物。

## 构建环境与输入

- 在 **macOS** 上安装 Xcode / Command Line Tools（`xcode-select --install`）；需要可编译 macOS 12 的 macOS SDK、Swift 编译器、`lipo`、`codesign`、`ditto`、`hdiutil`。
- 默认用 Node.js 读取仓库 `package.json` 的 `version`；显式指定 `AMOO_VERSION` 后无需 Node.js。
- 目标是 macOS **12.0+**，主程序包含 **arm64 + x86_64** 两个 slice。在任一架构的 Mac 上交叉编译另一个 slice，不要求 Rosetta 来构建；smoke 只执行本机可运行的 slice。
- 从 [Google 官方 platform-tools 下载页](https://developer.android.com/tools/releases/platform-tools) 获取 [macOS ZIP](https://dl.google.com/android/repository/platform-tools-latest-darwin.zip)，解压后的完整 `platform-tools` 放入 `vendor/platform-tools/`。不要混入 Windows/Linux 文件或仅 Intel 的旧版 adb。下载与来源/校验记录由供应步骤负责；构建脚本**不联网、不自动下载、不伪造供应校验**。
- `vendor/platform-tools/adb` 必须可执行且是含 arm64、x86_64 的 Mach-O；必要时先 `chmod +x vendor/platform-tools/adb`。`AMOO_PLATFORM_TOOLS_DIR` 可指定另一份已下载的完整目录。保留其 `NOTICE.txt` 等官方许可文件。

```bash
cd /path/to/amoo-bridge
bash build.sh                    # 读取 package.json 版本
bash scripts/package-macos.sh    # 重新构建，并生成 DMG / ZIP / SHA256

# 可选：统一覆盖 app 内版本、smoke 预期与产物名称
AMOO_VERSION=1.1.1 bash scripts/package-macos.sh
# VERSION 也可作为版本 fallback；AMOO_VERSION 优先。
# AMOO_BUILD_NUMBER 可单独设置 CFBundleVersion；默认与发布版本相同。
```

版本格式为数字 `MAJOR.MINOR.PATCH`，不接受路径字符或预发布后缀。`Resources/Info.plist` 作为模板，脚本只修改 bundle 副本，将 `CFBundleShortVersionString`、`CFBundleVersion` 和 `LSMinimumSystemVersion=12.0` 写入其中。Swift 界面版本与 `--version` 都从该 bundle 读取，无另一份硬编码发布版本。

## 构建行为

`build.sh` 在临时目录分别以 `-target arm64-apple-macosx12.0` 和 `-target x86_64-apple-macosx12.0` 编译原 Swift 源码，再用 `lipo -create` 合并；不降级到本机单架构。输出：

```text
dist/Amoo Bridge Mac.app/
  Contents/Info.plist
  Contents/MacOS/AmooBridgeMac
  Contents/Resources/index.html
  Contents/Resources/AppIcon.icns
  Contents/Resources/THIRD_PARTY_NOTICES.md
  Contents/Resources/vendor/platform-tools/adb
  Contents/Resources/vendor/platform-tools/…
```

ADB 查找顺序保留用户手动设置优先，其后是 bundle 内 `Contents/Resources/vendor/platform-tools/adb`，再保留旧开发目录、SDK、Homebrew 与 PATH fallback。正式安装无需额外安装 adb，也不依赖仓库路径。显式设置无效的自定义路径不会遮蔽可用的 bundle adb。

签名按由内到外进行：对 platform-tools 中每个 Mach-O 文件单独 ad-hoc 签名并校验，再签整个 `.app`。任何签名或 `codesign --verify --deep --strict` 失败均使构建失败，**没有“跳过签名仍成功”分支**。最终复制到 `dist` 后再次验证签名。供应目录中的符号链接会被拒绝，避免签名/分发意外引用外部文件。

构建与打包都会执行：

- `lipo -verify_arch arm64 x86_64` 与 `lipo -archs` 检查主程序、adb；
- bundle 内 `adb version`（无需手机）；
- `Contents/MacOS/AmooBridgeMac --version`，必须精确输出 `Amoo Bridge <version>`。

`--version` 在配置初始化、单实例唤醒、窗口创建、网关端口监听和定时器之前退出，可供无交互 smoke 使用。不会将已有 GUI 实例唤醒作为测试成功。

## 发行产物

`package-macos.sh` 总是先运行 `build.sh`，不接受旧的/未知架构 `.app` 跳过构建。以版本 `1.1.1` 为例：

```text
release/Amoo-Bridge-1.1.1-macos-universal.dmg
release/Amoo-Bridge-1.1.1-macos-universal.zip
release/SHA256SUMS-macos.txt
```

- DMG：使用 `hdiutil create -format UDZO -imagekey zlib-level=9` 创建只读压缩 HFS+ 映像，根目录包含 `.app` 与 `/Applications` 的符号链接；执行 `hdiutil verify`。
- ZIP：使用 `ditto -c -k --sequesterRsrc --keepParent` 保留 app bundle/元数据，不使用通用 zip 重打包。解压后再次验证签名与 `--version`。
- SHA256：仅含本次 DMG 与 ZIP 的相对文件名和校验值，在临时目录先 `shasum -a 256 -c` 自检。固定命名为 `SHA256SUMS-macos.txt`，每次更新为本次 macOS 构建的两项，不会覆盖 Windows 的 `SHA256SUMS.txt`。只在全部测试通过后发布这三个文件；不会清空 `release`。

校验下载文件：

```bash
cd release
shasum -a 256 -c SHA256SUMS-macos.txt
```

安装时打开 DMG，把 `.app` 拖入 Applications，或解压 ZIP 后移动 `.app`。这是 **ad-hoc** 签名，不是 Developer ID 签名，**没有 notarization**；不能声称 `spctl` Gatekeeper 发布验证通过。互联网下载的文件可能带 quarantine，用户需按组织策略在系统设置“隐私与安全性”允许打开；ad-hoc 签名不自动绕过 Gatekeeper。

## Swift 审查与验证边界

- socket 绑定显式使用 `Darwin.bind`，避免新工具链中同名符号解析歧义；不改变 localhost 监听业务。
- 显式使用 `-swift-version 5`，保留现有基于 Thread、DispatchQueue、NSLock、URLSession 的并发实现，不在打包任务中进行 Swift 6 actor/Sendable 迁移。现代编译器仍可能报告并发捕获等警告；这不是启用 Swift 6 严格并发后的兼容性承诺。
- 现有 `Gateway.forward` 异步回调捕获并修改局部结果，以及网关/设备状态跨队列读写，仍有历史并发风险；本次未冒险改动 native 业务。`--version` smoke 也不证明 USB 真机/聊天/网关业务无竞态。
- 当前实现时的执行主机是 **Linux**，只能验证 shell 语法、脚本 fail-fast 与源代码/命令结构。未在此机器执行 macOS Swift 编译、`lipo`、签名、DMG、ZIP macOS 元数据或 adb Mach-O 运行。**真实双架构构建、签名成功与发行 smoke 必须由 macOS 主机执行上述脚本后确认**，脚本不会把缺少 macOS 的情况误报为成功。
