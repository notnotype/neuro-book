---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.desktop-update
owners:
  - desktop-shell
  - nbook.workbench
---

# 桌面版的更新

## 目标与非目标

装好的桌面版自己发现新版本、经用户同意后在后台下载，下一次启动时换上；只升不降。便携版不自动更新，只提示有新版本并打开下载页。壳的其余行为见 [`runtime.desktop-shell`](desktop-shell.md)。

不承诺：

- 不降级：远端版本不高于本地时什么都不做；回到旧版本要用户手动重装（状态根与作品数据不随之回滚，旧版本可能读不了新版本写过的数据）。
- 不在关窗或运行中换文件；没有“现在重启并更新”。
- 更新包的真实性只靠 HTTPS 与发布账号的安全：更新清单里的摘要只防传输损坏，不防冒充（不签名）。
- 没有更新频道的选择（只有 `stable`）、没有预发布版本、没有关闭自动检查的设置。
- npm 包 `@notnotype/neuro-book` 的更新不在本 Spec：`nbook` 由用户自己升级。
- 代理：更新的检查与下载不走系统代理；Electrobun 2.0.8 起由原生核心发起，推断也不读环境变量 `HTTP_PROXY`、`HTTPS_PROXY`（读上游源码得出，待 Windows 实测），只能直连 GitHub 的机器上更新会更慢或失败。

## 术语与参与者

- **更新源**：本仓库 GitHub Releases 里最新 Release 的下载地址；里面有更新清单（版本、包的摘要）与完整包、增量补丁。
- **远端版本**：更新清单里写的产品版本。版本按语义化版本比较，只比较稳定版本号。
- **已下载的更新**：下载、校验完、等着换上的更新包，放在安装目录之外由更新器管理的位置；至多一份。
- **换上**：用已下载的更新替换安装目录里的程序文件，然后启动新版本。
- **安装的使用与换上**：运行这份安装里程序的壳（连同它的服务端）在整个运行期间都算在用这份安装；终端里由这份安装自带的 Bun 运行的 `nbook` 进程（桌面版的“在终端里使用 nbook”，[`runtime.desktop-shell`](desktop-shell.md) 输出 41）在它运行期间同样算在用，npm 或 bun 全局装的 `nbook` 用的是用户自己的 Bun，不算。壳只在没有别的壳在用时才发起换上。真正替换程序文件的是更新器的换上程序：它在发起换上的壳退出之后替换整个程序目录、启动新版本，失败时把程序目录还原、重新启动旧版本。从壳退出到新版本起来的这段时间里，如果又有人打开了旧程序，正在运行的程序文件换不掉：换上程序会等一阵（实测约 5 分钟，在 Electrobun 2.0.6 上；2.0.8 的等待常量没变，尚未重测），这期间旧程序关掉就照常换上、启动新版本，一直开着这次换上就失败并还原（输出 8），不会留下新旧混杂的程序文件。

## 输入与前置条件

- 只对安装版生效：有便携标记（[`runtime.desktop-shell`](desktop-shell.md) 的术语）的是便携版，按输出 10。
- 更新针对安装目录，不针对状态根。设了环境变量 `NBOOK_STATE_ROOT` 的启动不自动下载、不换上，按输出 10 只提示（换上之后由新版本接着启动，新版本拿不到这次启动的环境）。

## 输出与可观察行为

1. **何时检查。** 壳进入运行中（第一个窗口加载了页面）之后在后台检查一次，之后运行期间每 24 小时检查一次。检查失败（网络、更新源不可用、清单不合格式）只写壳的日志，不打扰用户，下一次按时再查。
2. **只升不降。** 远端版本高于本地版本才算有更新；等于或低于时什么都不做，即使包的摘要不同。远端版本缺失或不是稳定版本号时当作检查失败。
3. **提示。** 有更新时，在最近一次获得焦点的产品窗口里发一条常驻的工作台通知“NeuroBook <远端版本> 可以更新”，唯一的动作是“下载”（[`workbench.notifications`](../workbench/notifications.md)）；用户点关闭（通知的 `onClose`，同上输出 18）就是“以后”：页面把它交回壳，这次运行里不再重发同一个版本的提示，更高的版本出现时照常提示；这个窗口通知中心里留下的“下载”照样能点。用户还没选时这个窗口关掉或刷新，壳把通知重新发到最近获得焦点的产品窗口（刷新的页面就绪后也算）；没有产品窗口时等有了再发。
4. **下载。** 选“下载”后在后台下载；本地版本有现成的增量补丁时下载补丁，否则下载完整包。下载期间另发一条“正在下载”的通知（更新器不报下载的百分比，进度条是不确定的），可以关掉，下载照常继续；窗口关掉或刷新时，进度通知按输出 3 的规则重新发。
5. **目标移动。** 选“下载”时先重新检查一次，下载或校验失败后也重新检查一次：远端已是更高的版本（提示之后又发了新版本）时，按新版本重新提示，不下载旧的那份；远端不再高于本地时什么都不做；下载失败后仍是同一个版本时发一条“更新没有下载成功”的通知，动作是“重试”。
6. **下载完成。** 下载并校验完以后，进度通知改为“<远端版本> 已下载，下次打开 NeuroBook 时安装”，没有动作。设置为留在系统托盘时（[`runtime.desktop-shell`](desktop-shell.md) 输出 28），关窗不会退出，“下次打开”改写成“从系统托盘退出 NeuroBook，再打开时安装”；有更新可下载的提示里同一句也这样换。之后的检查只在远端版本高于已下载的版本时才提示。
7. **已下载的更新至多一份。** 已下载的更新保留到换上为止。之后发现更高的版本、用户选“下载”时，旧的那份从此不再换上（更新器开始准备新的时把它删掉；准备开始之前就失败的，旧的文件可能还在，但不会再被换上）；新的下载失败时这次运行没有可换上的更新，下一次检查再来。远端版本不高于已下载的版本时不替换。
8. **下次启动时换上。** 壳启动后、取桌面锁之前，发现有已下载的更新、版本高于本地、这次启动不是只提示的启动（输出 10）：
   - 先取得这份安装的独占（术语“安装的使用与换上”）：有别的壳在用这份安装（包括另一个状态根上的壳）时取不到，这次不换，照常启动旧版本，已下载的更新保留，下一次启动再试（占用者是终端里的 `nbook` 时另有通知，见输出 12）；取到之后再核对一次已下载的更新（别的壳可能刚换过）；
   - 取到了：启动页显示“正在更新到 <版本>”，交给更新器换上，旧进程退出，由更新器启动新版本接着完成这次启动；这期间壳的退出不被拦下（[`runtime.desktop-shell`](desktop-shell.md) 的“状态与转换”）。旧进程随即退出，这一页可能来不及显示；从旧进程退出到新版本出现窗口的几秒里没有窗口；
   - 别的壳正在发起换上时启动的壳（包括设了 `NBOOK_STATE_ROOT` 的）等它发起完，至多 30 秒；等不到时启动页说明“另一个 NeuroBook 正在更新”，给“重试”“退出”，不在换上的同时启动旧程序；
   - 换上进行中又打开 NeuroBook：旧程序照常启动，换上程序等它关掉（术语“安装的使用与换上”）：关掉了就照常换上、启动新版本；一直开着，这次换上失败并还原（下一条），更新器重新启动的旧程序按 [`runtime.desktop-shell`](desktop-shell.md) 输出 1 转交给已在运行的壳，多出一个窗口；
   - 换上失败（发起不了、换不了文件、新版本起不来）：旧版本照常启动（更新器还原后重新启动它，或者壳发起不成时自己接着启动），写壳的日志，在第一个产品窗口里通知一次“更新没有完成”；这份已下载的更新不再自动换上，之后按输出 1 重新检查，检查到同一个或更高的版本时照常提示，用户选“下载”后下一次启动再换。
   - 新版本起来以后崩溃不算换上失败：更新器只确认新版本已经启动，不确认它运行正常。
9. **更新之后。** 新版本第一次启动、进入运行中之后，在第一个产品窗口里通知一次“已更新到 <版本>”。
10. **只提示的启动。** 便携版、设了 `NBOOK_STATE_ROOT` 的启动照常检查（输出 1、2），有更新时通知“NeuroBook <版本> 可以下载”，动作是“打开下载页”（在系统默认浏览器打开最新 Release 的页面），关掉就是“以后”；不下载、不换上。设了 `NBOOK_STATE_ROOT` 时通知另说明“不设这个环境变量打开 NeuroBook 时可以自动更新”。便携版的检查不经 Electrobun 的更新器，由壳直接读更新清单里的版本，规则同输出 1、2，检查失败只写日志；下载与换上不提供。

11. **结果的身份。** 壳写下“已更新”“更新没有完成”这两种结果时给它一个跨启动不变的身份，存进状态文件，转给页面的提示带上它；同一条结果因为没显示成而在下一次启动重交时身份不变，同一版本的另一次失败是另一个身份。旧版本写下、没有身份的结果按种类、版本与安装包的哈希算出同一个身份。页面收到不带身份的结果提示时照常显示，不转给订阅者（[`telemetry.client`](../telemetry/client.md) 输出 12 据此去重）。
12. **终端里的 `nbook` 占用安装。** 终端里由这份安装的 Bun 运行的 `nbook`（见术语“安装的使用与换上”）在运行期间让壳认出它在用，且挡住换上。
    - 壳在输出 8 取这份安装的独占失败时，再试一次判断占用者是不是终端里的 `nbook`：是它的，这次不换、照常启动旧版本、保留已下载的更新（同输出 8 的第一条），并在第一个产品窗口发一条通知“<版本> 已下载。终端里的 nbook 正在运行，关掉它以后再打开 NeuroBook 时安装”；每次这样推迟的启动发一次。占用者是别的壳时照旧，不发这条通知。判断本身极短，期间的 `nbook` 看到的是安装正在被换上。
    - `nbook` 在壳正取安装独占或正判断占用者的这几秒里启动，以 1 退出、码 `desktop-updating`，说明“NeuroBook 正在更新，稍后再试”，不留任何占用的标记（[`runtime.cli`](cli.md) 输出 26）；其余时候 `nbook` 在整个运行期间让壳认出它在用。占用的标记打不开（权限、杀毒软件占着）时 `nbook` 照常运行并警告 `install-lock-failed`，这次运行不算在用，壳可能照常换上。
    - 效果：短命令只占一两秒，几乎碰不上；长驻的 `nbook start` 开着时更新推迟到它关掉之后的下一次启动，用户每次启动都看到原因。壳退出后到换上之间新起的 `nbook`，与“换上进行中又打开旧程序”同一种情形（输出 8 的第四条），短命令很快退出，换上照常完成。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 空闲 | 检查到更高的版本 | 提示中 |
| 提示中 | 关掉通知（“以后”） | 空闲；这次运行不再提示同一版本 |
| 提示中 | “下载” | 下载中 |
| 下载中 | 下载与校验完成 | 已下载；之后的检查只在远端高于已下载的版本时提示 |
| 下载中 | 失败，重新检查到更高的版本 | 提示中（新版本） |
| 下载中 | 失败，仍是同一版本 | 提示中（下载失败，“重试”） |
| 已下载 | 检查到比已下载更高的版本 | 提示中（新版本）；选“下载”时丢弃旧的 |
| 已下载 | 下一次启动，取到独占 | 换上，新版本启动 |
| 已下载 | 下一次启动，有人在用 | 旧版本照常启动，保留更新 |
| 已下载 | 下一次启动是只提示的启动 | 旧版本照常启动，保留更新，不换上 |

时序与寿命：

- 换上发生在取桌面锁之前：新版本的壳取锁、问服务端，旧版本不会和新版本同时拥有窗口。
- 在用与发起换上互斥：发起换上时没有别的壳在用这份安装。壳退出之后、新版本起来之前新打开的旧程序，靠操作系统的文件占用让换上程序换不了文件：它等一阵，旧程序关掉就换上，一直开着就失败、还原，不会替换正在使用的文件。
- 通知只在产品窗口里出现；启动页上不提示更新，“正在更新”除外。

## 副作用与数据

- 更新只改安装目录与更新器的下载位置，不读写状态根。
- 已下载的更新至多一份；换上后删除，下载更高的版本前先删旧的（输出 7）。

## 失败与恢复

| 情形 | 呈现 | 恢复 |
|---|---|---|
| 检查失败 | 只写日志 | 下一次按时检查 |
| 下载或校验失败 | 通知说明，给“重试”，或改提示更高的版本 | 重试；下一次启动再查 |
| 换上时安装被占用（含终端里的 `nbook`） | 不换，旧版本照常启动；占用者是终端里的 `nbook` 时另发通知（输出 12） | 关掉终端里的 `nbook`，下一次启动再试 |
| 启动时别的壳正在发起换上 | 等至多 30 秒，之后启动页说明“另一个 NeuroBook 正在更新” | 重试或退出 |
| 换上进行中再打开 | 旧程序启动；换上程序等它关掉再换，一直开着就失败并还原，通知“更新没有完成” | 重新检查、再选下载，下一次启动再换 |
| 换上失败 | 旧版本启动，通知“更新没有完成” | 重新检查、重新下载 |

## 边界与兼容

- 更新源、应用标识与发布频道是一次性的选择（[`runtime.desktop-shell`](desktop-shell.md) 的“输入与前置条件”），发出去以后不改。
- 信任边界：能改本仓库 GitHub Release 的人能给已装用户推更新；HTTPS 防中途篡改，清单摘要防传输损坏。
- 页面只显示壳交来的提示、把用户的选择交回壳（[`runtime.desktop-shell`](desktop-shell.md) 输出 13），不能让壳下载别的地址。

## 验收与 Smoke

用 Windows 上的真实安装包与本地的更新源（与 GitHub Releases 同样的文件布局）。A、B、C 是同一条发布链构建出的、只差版本号的包（首个桌面版本之前就能构建，不依赖已发布的版本）：

1. **升级。** 装 A，更新源放 B：运行中出现提示，“下载”后通知已下载；关掉再打开：几秒后是 B（启动页的“正在更新”可能来不及显示），通知“已更新到 B”；状态根与作品不变，没有在安装目录或缺省位置之外建出新的状态根。
2. **拒绝降级。** 装 B，更新源放 A：不提示、不下载。已下载 C 之后更新源换成 B：不提示，C 照常在下次启动时换上。
3. **目标移动。** 提示 B 之后、下载之前更新源换成 C：点“下载”后改提示 C，不下载 B；再点“下载”，下载的是完整包（没有 A 到 C 的补丁）。
4. **安装被占用。** 已下载 B，另一个状态根（`NBOOK_STATE_ROOT`）上的同一份安装还在运行时，不设环境变量再打开：不换，旧版本启动；都关掉后再打开：换上。换上进行中再打开一次：要么新版本已经起来（这次打开转交给它），要么旧程序起来；旧程序一直开着、超过换上程序的等待时，这次换上失败、还原，旧版本运行并通知“更新没有完成”；安装目录里没有新旧混杂的程序文件。
5. **便携。** 便携版发现 B：通知带“打开下载页”，不下载。
6. **设了状态根。** 已下载 B，设了 `NBOOK_STATE_ROOT`（绝对路径）打开：不换，旧版本用这个状态根启动；更新源放 C 时只提示“可以下载”，不下载。
7. **“以后”。** 提示 B 后用户点关闭：刷新页面、换到另一个窗口都不再弹出 B 的提示；通知中心里点“下载”照样开始下载。

8. **终端里的 `nbook` 挡住换上（Windows 上手动）。** 已下载 B，终端里开着桌面版装的 `nbook start`，再打开 NeuroBook：不换，旧版本启动，第一个窗口里通知“B 已下载。终端里的 nbook 正在运行，关掉它以后再打开 NeuroBook 时安装”；关掉终端里的 `nbook` 后再打开：换上。同样条件下另一个状态根上的壳在用安装时不发这条通知。
9. **换上时的 `nbook`。** 壳持有这份安装的独占（或正在判断占用者）时，运行 `nbook --version`：以 1 退出、码 `desktop-updating`，之后没有任何标记残留，壳放掉独占后 `nbook` 照常运行；占用标记的文件打不开时 `nbook` 照常运行、带 `install-lock-failed` 警告；npm 装的 `nbook` 不受影响。

Smoke：发布流水线的 Windows 作业用本次构建的包与同一链路构建的、版本号更高的测试包跑场景 1、2；有了上一个正式的桌面版本以后，另用它到本次版本跑一遍场景 1。

## 实现合同

- **公开入口**：更新的流程核心 `UpdateController`（`packages/neuro-book/src/desktop/update.ts`）与启动时的换上 `applyAtStartup`、对账 `reconcileAtStartup`（`update-install.ts`），只依赖 `UpdaterPort`、`UpdateStatePort` 与时钟，不依赖 Electrobun；对外的合同只有通道根下的状态文件 `nbook-update-state.json` 与安装锁 `nbook-install.lock`，核心里的符号不是包的公开接口。
- **owner 与依赖方向**：owner 是 `desktop-shell`（壳一侧）与 `nbook.workbench`（页面一侧）。壳的核心由 [`runtime.desktop-shell`](desktop-shell.md) 的 `DesktopShell` 装配；Electrobun 适配层 `packages/neuro-book/desktop/src/bun/index.ts` 用 Electrobun 2.0.8 的 `Updater` 实现 `UpdaterPort`，核心不反向依赖它。2.0.8 的更新器是原生核心：程序不在安装目录下（便携包）时 `Updater.getLocalInfo()` 抛错（读上游源码推断，待 Windows 实测），适配层经 `readLocalInfo` 兜底，改读 `Resources/version.json`，并用 `createManifestOnlyUpdater`（`src/desktop/portable-update.ts`）只取更新清单做检查；页面一侧 `src/web/host/desktop-updates.ts` 只经 `src/shared/desktop-bridge.ts` 的消息收壳交来的提示、交回用户的选择。
- **关键不变量**：
  - 只认稳定版本，远端不高于本地就什么都不做；已下载的更新只在高于本地、且没有记为失败或作废时才换上（`update.test.ts`、`update-install.test.ts`）。
  - 选“下载”时先重新检查，下载绑定检查到的目标；目标变了改提示新目标，不下旧的（`update.test.ts`）。
  - 只有不设 `NBOOK_STATE_ROOT` 的壳读写状态文件，且只在持安装独占或桌面锁期间写；启动时有别的壳持安装的共享锁就不换上（`update-install.test.ts`）。
  - 换上之前先写换上记录、交给更新器之前再查一次是否已作废，作废就撤回记录；换上的终态按更新器的结果文件与换上程序的进程对账，对账出终态之前这次运行不检查、不下载（`update-install.test.ts`、`update.test.ts`）。
  - 页面只在就绪时向壳报 `page-ready`、离开时报 `page-gone`，从往返缓存恢复后重新报；壳至多持有一条当前提示（`desktop-updates.test.ts`、`update.test.ts`）。

## 证据

- 批准依据：[桌面发行提案](../../proposals/desktop-distribution.md) 4.6（2026-11-13 `accepted`）；[ADR 0051](../../adr/0051-desktop-shell-electrobun-tag-release.md) 决定 6。开发者 2026-11-14 看过 Windows 验收第 1 轮后同意晋升为 `implemented`。换上期间的保证改为由更新器的换上程序与操作系统的文件占用承担（不再要求壳独占到新版本接手），开发者 2026-11-14 在 [w00046 t10](../../../.agents/works/w00046-desktop-release/tasks/t10-auto-update/README.md) 选定（设计审查发现 Electrobun 2.0.6 在发起换上的进程退出之后才替换文件，壳管不到那段）。
- 批准依据：输出 12、终端里的 `nbook` 占用安装与验收 8、9依据开发者 2026-12-15 的决定（[w00035 Work 决定 7 到 9](../../../.agents/works/w00035-nbook-cli/README.md)、[t01 决定 1 到 6](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/README.md)）与已接受的 [t01 计划](../../../.agents/works/w00035-nbook-cli/tasks/t01-design/plan.md)。
- 实现入口：核心 [`desktop/update.ts`](../../../packages/neuro-book/src/desktop/update.ts)、[`update-install.ts`](../../../packages/neuro-book/src/desktop/update-install.ts)；Electrobun 适配层 [`desktop/src/bun/index.ts`](../../../packages/neuro-book/desktop/src/bun/index.ts)；页面一侧 [`web/host/desktop-updates.ts`](../../../packages/neuro-book/src/web/host/desktop-updates.ts)。；终端里的 `nbook` 占用安装（输出 12）：[`src/cli/install-use.ts`](../../../packages/neuro-book/src/cli/install-use.ts)、[`src/shared/install-locks.ts`](../../../packages/neuro-book/src/shared/install-locks.ts)、[`src/desktop/update-install.ts`](../../../packages/neuro-book/src/desktop/update-install.ts)
- 合同测试：[`update.test.ts`](../../../packages/neuro-book/src/desktop/update.test.ts)、[`update-install.test.ts`](../../../packages/neuro-book/src/desktop/update-install.test.ts)、[`desktop-updates.test.ts`](../../../packages/neuro-book/src/web/host/desktop-updates.test.ts)、[`desktop-update.e2e.ts`](../../../packages/neuro-book/e2e/desktop-update.e2e.ts)；终端里的 `nbook` 占用安装：[`src/cli/install-use.test.ts`](../../../packages/neuro-book/src/cli/install-use.test.ts)、[`src/desktop/terminal-command.test.ts`](../../../packages/neuro-book/src/desktop/terminal-command.test.ts)
- Smoke：入口 [`.github/workflows/release.yml`](../../../.github/workflows/release.yml)：`desktop` 作业的 [`smoke-update.ts`](../../../packages/neuro-book/desktop/scripts/smoke-update.ts) 跑场景 1、2，发布之后的 `upgrade-from-previous` 作业跑“上一个正式版本到本次”（第一次发布没有上一版，跳过）。第一次运行：v0.13.0 的 [Release 运行 43715099679](https://github.com/notnotype/neuro-book/actions/runs/43715099679) 场景 1、2 在 GitHub 的 Windows runner 上通过、发布完成门禁通过，`upgrade-from-previous` 跳过（[`release-v0.13.0.txt`](../../../.agents/works/w00046-desktop-release/tasks/t11-release-pipeline/evidences/release-v0.13.0.txt)）。场景 1、2 在 Windows 开发机上用测试包跑通（[`windows-smoke-r1.txt`](../../../.agents/works/w00046-desktop-release/tasks/t11-release-pipeline/evidences/windows-smoke-r1.txt)）。更新器与换上程序的行为另有 Windows 实测第 1 轮 [`windows-update-r1.txt`](../../../.agents/works/w00046-desktop-release/tasks/t10-auto-update/evidences/windows-update-r1.txt)。；终端里的 `nbook` 挡住换上（验收 8）：Windows 真机手动场景待跑；验收 9 的命令行一侧由 `install-use.test.ts` 的真实进程用例覆盖
