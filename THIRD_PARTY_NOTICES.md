# Third-party notices

This file is a notice inventory, not a license grant for Amoo Bridge. No project license is inferred or declared here. Review the original terms before redistributing any package.

## Electron

The Windows desktop package includes Electron, pinned in `package.json`. Electron is distributed under the MIT license and bundles Chromium, Node.js and other components with their own terms. Electron distributions contain `LICENSE` and `LICENSES.chromium.html`; keep those files with both installed and ZIP distributions. The upstream notices, not this summary, are authoritative.

- https://github.com/electron/electron/blob/main/LICENSE
- https://www.electronjs.org/

## Android SDK Platform-Tools (ADB)

Release builds include independently verified Windows Android SDK Platform-Tools under `resources/tools/platform-tools`. Platform-Tools/ADB contain components with upstream terms (including Apache-licensed AOSP components); do not interpret that as a blanket grant covering every file in the SDK archive. Preserve the complete archive's `NOTICE.txt` or `NOTICE`, any license files, and the relevant upstream terms. The release maintainer is responsible for confirming redistribution rights for the exact archive used, and recording its fixed source/version and independently verified SHA256.

No Platform-Tools binary is committed here. A packaged release must include real `adb.exe`, `AdbWinApi.dll` and `AdbWinUsbApi.dll`; development may instead use a separately installed ADB. The fetch/build checks are integrity and smoke checks, not legal review.

- https://developer.android.com/tools/releases/platform-tools
- https://android.googlesource.com/platform/packages/modules/adb/
- https://developer.android.com/studio/terms

## Build tooling and transitive dependencies

Electron-builder is build-time tooling (MIT upstream) and uses additional dependencies and installers with their own terms. The npm lockfile records the concrete dependency tree. Review its packages and any runtime dependencies added by the desktop implementation before distributing. This short inventory does not purport to reproduce every upstream license text; retain upstream license files in artifacts.

- https://github.com/electron-userland/electron-builder/blob/master/LICENSE

## StepX / protocol interoperability

StepX is referenced only for protocol interoperability behavior. No StepX source code is copied by this packaging implementation, and no StepX license or endorsement is claimed. Names and marks remain with their respective owners.
