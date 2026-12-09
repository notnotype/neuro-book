# t06 的 Windows 验证清单

分支 `feat/w00038-t06-uri-install`。本机是 Linux，打包、安装与点链接只能在 Windows 上验。条目来源：

- 计划第 7 节；
- 第 1 片报告的 Windows 清单（Electrobun 2.0.8、Hutch 0.31.0）；
- 第 3 片报告与审查的待实测项。

## 构建

1. 在 Windows 上取这个分支。在仓库根先跑 `NBOOK_TELEMETRY=off bun run release:smoke`（PowerShell：`$env:NBOOK_TELEMETRY = "off"`），再在 `packages/neuro-book` 下跑 `bun desktop/scripts/build.ts ../../dist/release/release-manifest.json`。
2. 进 `desktop/`：清掉 `HTTPS_PROXY`、`HTTP_PROXY`，`hutch install`，`hutch electrobun build --env=stable`（Hutch 0.31.0 取自 `package.json` 的 `config.hutch`）。
   - 第一次会下载 Hutch 0.31.0 与 Electrobun 2.0.8。
   - 测试包可以在构建副本里把 `generatePatch` 改成 `false`，免得构建时从 GitHub 拉上一版。
3. 核对 `artifacts/`：
   - 有 `*-checksum.json`，没有 `*-update-v2.json`；
   - 便携包照旧从完整包打（`scripts/portable.ts`）。

## 升级复测（第 1 片）

4. 安装包能装能起；托盘的打开、退出照常。
5. 无标题栏窗口：
   - 最大化落在工作区，不盖住任务栏；
   - 页面标题栏能拖动（`app-region`）；
   - 最小尺寸仍生效；
   - Mica、Acrylic 这类透明窗口没有系统按钮重影。
6. 便携包：
   - 能启动（2.0.8 的更新器在这里会抛错，壳要兜住）；
   - 有新版本时出现提示，提示来自壳自己读的清单。
7. 自动更新：
   - 上一版（2.0.6 的安装）能更新到这一版；
   - 这一版的客户端更新时，`update.json` 与 `checksum.json` 用同一个查询串；
   - 失败场景仍会出“更新没有完成”的提示；
   - 记下换上程序等旧程序要多久。
8. 页面里的 `window.open` 与带 `target` 的链接，不会开出两个窗口；按住 Ctrl 点链接照常。
9. 安装界面的标题（2.0.8 改成了 `{app_name} Setup`）。
10. 更新检查读不读环境变量里的代理；设着 `HTTPS_PROXY` 时，Hutch 0.31.0 构建会不会失败。

## 链接（第 2、3 片）

要装正式标识（`io.github.notnotype.neurobook`）的包：只有正式标识才注册协议。

11. 启动一次后看注册表 `HKCU\Software\Classes\nbook`：
    - 默认值 `URL:NeuroBook`；
    - `URL Protocol` 为空串；
    - `DefaultIcon` 是 `"<launcher>",0`；
    - `shell\open\command` 是 `"<launcher>" -- "%1"`。

    中文系统上，默认值显示为“(默认)”。
12. 在 Edge 里点 `nbook://install?source=github:o/r`（换成一个真实的公开插件仓库），分别在三种情况下点：
    - 应用没开：冷启动，等页面就绪后，设置窗口切到插件页，安装框预填，焦点在“取消”；
    - 应用开着：送到最近用过的那个窗口；
    - 窗口最小化或在后台：看它是到前台，还是只在任务栏闪烁（Windows 的前台限制）。
13. `nbook://market/add?url=https://…`：打开添加市场框，预填地址，第三方警告照常。
14. 构造的链接：
    - 带引号、空格、` --inspect=9229` 的链接，不会多拆出参数、也不会被当成选项。例如 `nbook://x" --inspect=9229 "`；
    - 无效链接发通知，通知里不回显原文。
15. 版本不同的壳在跑时点链接：出错误页，链接丢失（已知限制）。

## 记录

每项记“通过、失败、跳过”加一句说明，写进 `evidences/windows-acceptance.txt`。截图按 pc-notype 的规矩，不按区域截屏。
