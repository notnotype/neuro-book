# t27 计划：桌面版更新走应用的网络设置，并显示下载进度

第 2 稿（2026-12-02）。第 1 稿曾因开发者指出“上游 2.0.8 修了代理”暂停；核对后 2.0.8 修的是 Hutch 构建时的下载，运行时更新器既不认代理、也不发下载进度（见 t28 记录），开发者选回本方案。

## Context

开发者的 Windows 机只开了系统代理（127.0.0.1:7890），没有代理环境变量。2026-12-02 从 v0.19.0 更新到 v0.19.1 时下载失败。

- 壳日志：`desktop.update.download-failed … Delta preparation unavailable (HttpConnectionClosing); streaming the full update`，另有成串的 `ECONNRESET`、`ECONNREFUSED`。
- 实测 93 MB 的完整包：直连 45 KB/s，走代理 8.6 MB/s。

原因有两层：

1. **检查**：Electrobun 2.0.6 的 `Updater.checkForUpdate` 在壳进程（主进程运行时是 Bun，`electrobun.config.ts` 的 `mainProcess: "bun"`）里用 `fetch`。Bun 的 `fetch` 只认按次的 `proxy` 选项与代理环境变量，不读系统代理。
2. **下载**：`Updater.downloadUpdate` 把下载、校验、暂存整个交给自带的原生程序 `extractor.exe`（Zig 的 `std.http.Client`）。
   - 二进制里没有任何代理变量名，它完全不认代理。
   - 它不发 Range 请求，只做普通 GET。
   - 下载地址只取 `version.json` 的 `baseUrl`，也就是装进包里的 GitHub 地址。
   - 它也不报进度，所以现在的进度条是不确定的（Spec 输出 4）。

应用里已经有网络设置：网络页的“跟随系统 / 自定义 / 直连”，背后是 nb-host 的网络出口 [`network/egress`](../../../../../docs/specs/network/egress.md)，模型请求就走它。

开发者 2026-12-02 的要求：

- “桌面版更新应该也要走代理的”。
- “为什么不走应用内用户已经配置的代理？”
- “能加一个进度条吗？”

开发者 2026-12-02 定下的决定：

- 用本方案（2.0.6 上的本机中转），代理与进度条都由我们自己做。
- 向上游提 [#636](https://github.com/blackboardsh/electrobun/issues/636)（运行时更新器认代理），并补了[评论](https://github.com/blackboardsh/electrobun/issues/636#issuecomment-7339447839)请上游发下载进度。上游文档写的是“目前”只报粗粒度阶段，没说不支持。
- 升级 Electrobun（t28）等上游支持代理与进度之后再做：2.0.8 起原生核心自己读 `version.json`，本方案的换地址在那时失效，升级时删掉中转、改用官方接口。

期望结果：

- 更新的检查与下载按网络页的设置选路，规则与模型请求相同。
- 下载时通知显示确定的百分比。

## 技术选型

| 问题 | 选用 | 理由；否决了什么 |
|---|---|---|
| 选路 | nb-host 的 `createEgress`（`@notnotype/nb-host/network`） | 已实现环境变量、Windows、macOS、Linux 系统代理与旁路；不另写 |
| 让原生下载程序走代理 | 壳在回环地址上起更新中转，Electrobun 的更新源换成中转地址 | 否决“改 Electrobun 上游”：要自建 Electrobun，Hutch 用的是预编译包 |
| 中转的 HTTP 服务 | `Bun.serve` | 壳已在用 Bun 的接口；不引新库 |

## 关键设计

### `packages/neuro-book/src/desktop/update-relay.ts`（新，核心，不依赖 Electrobun）

```ts
export interface UpdateRelayOptions {
    readonly upstream: string;                 // 装进包里的更新源，例如 GitHub 的 latest/download
    readonly fetch: typeof fetch;              // 适配层给出口的 fetchFor()
    readonly onProgress: (progress: {readonly file: string; readonly received: number; readonly total: number | null}) => void;
    readonly report: (event: string, error?: unknown) => void;
}
export interface UpdateRelay { readonly baseUrl: string; stop(): Promise<void>; }
export function startUpdateRelay(options: UpdateRelayOptions): UpdateRelay;
```

- **监听**：只监听 `127.0.0.1` 的随机端口，`baseUrl` 写成 `http://127.0.0.1:<端口>`。Electrobun 的 `prepareNativeUpdate` 只收 https，或回环地址上的 http；更新冒烟用的本机更新源已经证明原生程序接受回环的 http。
- **路径与方法**：只收 GET 与 HEAD，路径只能是一段文件名（`[A-Za-z0-9._-]+`），否则回 404。查询串（Electrobun 的防缓存参数）原样带上，转发到 `${upstream}/${文件名}`。
- **转发**：
  - 重定向由出口的 `fetch` 跟随，最终的响应原样交回：状态、`Content-Length`、`Content-Type`、正文流。
  - 出口选不出路（`EgressError`）或连不上时回 502，原因写进壳日志。原生程序据此报下载失败，失败按 Spec 输出 5 处理。
- **进度**：只数大文件，`.json` 清单不算。
  - 边转发边数字节，每变化一个整百分点、且至少隔 250 毫秒才交一次。
  - 没有 `Content-Length` 时 `total` 为 null，通知退回不确定的进度条。
  - 补丁失败、改下完整包时，会出现一个新文件，进度从这个文件重新算。
- **中途断开**：原生程序中途断开时，取消上游读取，不留悬挂的连接。

### `packages/neuro-book/desktop/src/bun/index.ts`（适配层）

- `desktopUpdates()` 先读 `Updater.getLocalInfo()`，留下原来的 `baseUrl` 作为中转的 `upstream`，再起中转，然后把 `info.baseUrl` 改成中转地址。
  - 这依赖 Electrobun 2.0.6 把 `getLocalInfo()` 读到的对象缓存在模块里、之后的检查与下载都读同一个对象（`Updater.ts` 的 `getLocalInfo`、`checkForUpdateOperation`、`prepareNativeUpdate`）。
  - 适配层已经依赖过它的私有格式：`scanApplyResults` 读换上结果文件。
  - 这条依赖写进模块头和桌面壳 README 的升级复测清单。
  - 改的是同一个对象，读回核对没有意义。改为在第一次检查成功后核对中转是否收到过清单请求：没收到，说明 Electrobun 改了内部写法、检查绕过了中转，记 `update.relay-bypassed`；更新照旧直连，不会失效。
- 出口：`createEgress({setting: () => 当前网络设置, startupEnv: process.env, platform: process.platform})`。
- 网络设置的取值顺序：
  1. 页面交来的值；
  2. 没交来时用缓存；
  3. 没有缓存时用缺省的“跟随系统”。
- 便携版与设了 `NBOOK_STATE_ROOT` 的启动只检查，也走中转。
- **回环地址不能走代理环境变量**：Electrobun 2.0.6 取清单的 `fetch` 不写 `proxy`，Bun 会按进程环境的 `HTTP_PROXY` 把 `http://127.0.0.1:<端口>` 也交给代理（本机实测 Bun 1.4.4：`HTTP_PROXY` 指向不通的端口、`NO_PROXY` 为空时，取本机服务报 `ECONNREFUSED`）。所以起中转之前先把环境快照交给出口，再在进程环境的 `NO_PROXY` 末尾追加 `127.0.0.1`（实测运行中改 `process.env.NO_PROXY` 对之后的请求生效）。服务端子进程会继承它，无害：出口对本机目标本来就直连（egress 输出 2）。原生下载程序不认代理，不受影响。

### 网络设置交给壳：`src/shared/desktop-bridge.ts`、`src/plugins/network/web/plugin.ts`、`src/shared/host.ts`

- 新页面消息 `{type: "network-settings", values: {mode: "system" | "custom" | "direct", url: string}}`，schema 与 `nbook.network` 的设置项同源。
- `WindowDesktop` 加 `reportNetwork(values)`。
- `nbook.network` 的浏览器入口按设置变化交给壳，写法照 `nbook.desktop` 的 `report`：用户层不可用时不交，层恢复时补交一次。
- **缓存**：壳把最后一份值写进 `logs/desktop/settings-cache.json`，放在单独的 `network` 键下，复用 `desktop-settings.ts` 的读写与“逐项取缺省”。
  - 自定义地址按 egress 输出 4 不带用户名密码，所以缓存里没有凭据。

### 进度送到页面：`src/desktop/update.ts`、`src/shared/desktop-bridge.ts`、`src/web/host/desktop-updates.ts`

- `UpdaterPort.download(target, onProgress)` 多一个回调。
- 控制器只在当前提示是这次下载的 `downloading` 时，把百分比记在提示上，并发壳消息 `{type: "update-progress", id, percent}`。
- 页面对同一 `id` 的通知 `update({progress: percent})`。
- 窗口刷新或转交后，新的 `update-hint` 带上当前百分比（`UpdateHintSchema` 加可选的 `progress`）。

## Spec 与文档改动

- [`runtime/desktop-update.md`](../../../../../docs/specs/runtime/desktop-update.md)：
  - 输出 1、4 改写：检查与下载按网络页的设置选路；下载时有确定进度，没有大小时退回不确定。
  - 术语补“更新中转”。
  - “不承诺”删去“更新器不报百分比”的说法。
  - 失败表补“选不出路”一行。
  - 实现合同写明对 Electrobun 缓存对象的依赖。
- [`network/egress.md`](../../../../../docs/specs/network/egress.md)：使用方补桌面壳的更新；壳在自己的进程里按页面交来的设置建出口。
- [`runtime/desktop-shell.md`](../../../../../docs/specs/runtime/desktop-shell.md)：桥消息清单加 `network-settings`、`update-progress`。
- `packages/neuro-book/desktop/README.md`：升级 Electrobun 的复测清单加一条，“改 `getLocalInfo()` 的 `baseUrl` 仍对检查与原生下载生效”。

## 切片

1. **中转核心**：`update-relay.ts` 与 `update-relay.test.ts`。
   - 测试用真实的 `Bun.serve` 上游与真实的中转。
   - 覆盖：转发、跟随重定向、防缓存参数、路径拒收、502、进度节流、没有长度、客户端中途断开后上游被取消。
   - 提交。
2. **进度**：控制器、桥与页面，`update.test.ts`、`desktop-updates.test.ts`，`desktop-update.e2e.ts` 补进度条一步。提交。
3. **网络设置交给壳**：桥消息、`reportNetwork`、网络插件入口、壳缓存。`desktop-settings.test.ts` 与网络插件的 dom 测试。提交。
4. **适配层接线**与 Spec、README。提交后按下文的 Windows 实测验证。

自跑验证：`bun run test:affected --since master`、`bun run typecheck`（应用包）、上面列出的 e2e 文件。

## 验收映射

- desktop-update 输出 1、4（改写后）：`update-relay.test.ts`、`update.test.ts`、`desktop-updates.test.ts`、`desktop-update.e2e.ts`。
- 选不出路时下载失败（失败表新行）：`update-relay.test.ts` 的 502 一组，加 `update.test.ts` 的下载失败一组（已有）。
- 网络设置交给壳与缓存：`desktop-settings.test.ts`、网络插件的 dom 测试。
- 原生程序经中转下载、换上：发布流水线的更新冒烟，即场景 1、2。本机更新源是回环地址，中转按 egress 输出 2 旁路直连，所以冒烟走的是“中转 → 原生程序”这条真实路径。

## 验证

- **开发机上的真实代理**：在 pc-notype 上用 Bun 跑一个脚本，用真实的 `createEgress`（跟随系统）加 `startUpdateRelay`，再用 `curl.exe --noproxy '*'` 经中转下 GitHub 上 v0.19.1 的完整包。判据：速度与直接走 7890 同量级，进度回调走到 100。这一步不装测试版、不碰正式安装。
- **合入后**：用 `bun run release rehearse` 跑更新冒烟（要推 master，届时再请授权）。
- **未验证的边界**：
  - 从“带修复的版本”经代理自动更新到下一版，要等带修复的版本发出、装上之后的下一次发版才能真实发生。
  - 开发者的机器要先手动装一次带修复的版本。
  - e2e 只跑 `desktop-update.e2e.ts`，先在起点上跑一遍记作基线。

## 不做与风险

- **不做**：
  - 不给更新单独设代理，只用网络页的那一份。
  - 自动配置脚本（PAC）与 SOCKS 照 egress 报“不支持”，不另做。
- **风险**：
  - 改 Electrobun 缓存对象的 `baseUrl` 在升级 Electrobun 后可能失效。“没收到清单请求”的日志兜住“不生效时能发现”，此时照旧直连，升级复测清单兜住“发现失效”。
  - 中转只在壳运行期间存在。换上发生在壳退出之后，但换上不联网，所以不受影响。
