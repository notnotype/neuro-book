# 附录

本文是 [plan.md](../plan.md) 的附录。

## 附录 A：逐元素细节

**详情状态区各种类**（第一行是主状态行，按钮 primary；次要行按钮 secondary 或 ghost）：
- 待生效：`pendingText`，副句“现在运行的是 x”，多条变化逐条，没有按钮（重启在底部）；`data-plugin-pending`。
- 封禁：“已被 X 封禁”，副句逐市场写原因（危险色，`data-plugin-ban-item`）与加载状态，按钮“卸载”（危险的 ghost，`data-plugin-banned-uninstall`）。
- 问题：标题 `status.problems`（“N 个问题”），副句为快照时刻（`data-plugin-problems-snapshot`）。每条一行：等宽小标签 `tag`（`data-plugin-problem-tag`）、`what`，下一行 `why`；行上 `data-plugin-problems="<类别>"`、`data-plugin-problem-line`。`tag`：入口失败与受阻写入口名；贡献被拒写所属入口，顶层的写“清单”；消息目录写语言。`what`：激活失败、受阻、“<贡献点> 的 <id> 被拒”、文字没有取到；位置与入口名不同时加“（位置）”。`why`：激活错误原文、受阻原因、拒绝原因与详情。没登记的原因（安全模式与封禁除外）是没有标签的一条（`data-plugin-not-loaded`）。
- 可更新：`status.updatable`，副句“当前 x · 上次检查 时刻”，按钮“更新”（`data-plugin-update`、`data-plugin-update-run`）。
- 检查失败：原因与时刻，按钮“重试”（`data-plugin-update-error`、`data-plugin-retry-check`）。
- 不兼容：`status.incompatibleLine`，没有按钮（`data-plugin-incompatible`）。

**属性清单的行**：来源（`originLine`，`data-plugin-origin`）、代码仓库（链接，`data-plugin-repository`、`-repository-link`）、发布者（`data-plugin-publisher`）、贡献（`data-plugin-contributes`）；固定时“版本：固定在 x.y.z”（`data-plugin-pinned`）带“取消固定”（`data-plugin-pinned-unpin`，发 `pin(false)`；封禁时停用、`title` 写原因）；本地来源写“本地来源，不参与检查更新”。安全模式那句（`data-plugin-not-loaded="safe-mode"`）留在说明下。

**市场源行**：第一行名字（`min-width: max-content`，封顶行宽一半）、官方或第三方徽标、插件数、地址（省略号）；第二行状态文字两行槽位（`data-plugin-market-state-text`），前面同色状态点。右侧“刷新”（`data-plugin-market-refresh`）与“更多”（`data-plugin-market-more`）；菜单项停用时 `title` 写 `blockedReason`。状态点 `data-plugin-market-dot="<状态>"`：未开放或停用空心、最新绿、旧副本琥珀、失败红。`data-plugin-market-row`、`-state`、`-name` 不变。

**结果行**：第一行 名称（`flex-shrink: 1`，下限约 4 字）、id（等宽，`flex-shrink: 2`，下限约 8 字符）、版本（不缩）、市场名（`flex-shrink: 10`，可到 0）、第三方标签（不缩）。尾格 `data-plugin-market-action="<形态>"`：安装（secondary）、更新到 x（secondary 带上箭头，`data-plugin-market-updatable`）、已安装（对勾加灰字，`data-plugin-market-installed`）、需要新版应用（灰字，`data-plugin-market-incompatible`）；待生效徽标 `data-plugin-market-pending` 不变；“取消获取”不变。

**确认框**：身份块（图标格、名称与版本、id · 发布者、市场写的发布者不同时另写）。来源、代码仓库、贡献三行（`data-plugin-confirm-origin`、`-repository`、`-contributes`）。仓库：有原地址时划掉原值加“变了”；`previousRepository` 为 null 时只有“变了”，`title` 写“与已安装版本不同”；新版本没写地址时这一行仍画，划掉原值、现值写“新版本没写地址”。三层：`danger`（本地改动标题加副句，`data-plugin-confirm-modified`；降级 `data-plugin-confirm-downgrade`）、`scope`（标题加小标签“+ 服务端代码”“+ N 个 Agent 工具”，`data-plugin-confirm-added="server|tools"` 在各自标签上）、`blocked`（标题“重启后 N 个插件受阻”，明细 `data-plugin-preview-blocked`、`-blocked-item`；没核对的一行 `data-plugin-preview-unchecked`）。没有的层不画，三层都没有时整区不画。信任句、`same-content` 说明、`data-plugin-confirm-pause` 照旧。

## 附录 B：文案（`src/plugins/plugins/locales/zh-CN.json`、`en-US.json`）

两份目录都查过，下列新键与现有键、分组不重名。

| 键 | 中文 | 英文 |
|---|---|---|
| `groups.otherThirdParty` | 其余第三方 | Other third-party |
| `groups.thirdParty`、`groups.builtin`（改字） | 第三方、内置 | Third-party、Built-in |
| `status.updatableShort` | 可更新 | Update |
| `problems.what.entryFailed`、`entryBlocked` | 激活失败、受阻 | Failed to activate、Blocked |
| `problems.what.contributionRejected` | {{capability}} 的 {{id}} 被拒 | {{id}} rejected by {{capability}} |
| `problems.what.catalogUnavailable` | 文字没有取到 | Strings not loaded |
| `problems.tagManifest`、`problems.atLocation` | 清单、（{{location}}） | manifest、({{location}}) |
| `detail.problemsSnapshotAt` | 服务端的问题截至 {{time}} | Server problems as of {{time}} |
| `detail.status.current`、`running` | 当前 {{version}}、现在运行的是 {{version}} | Current {{version}}、Running {{version}} |
| `detail.props.origin`、`version`、`pinnedAt` | 来源、版本、固定在 {{version}} | Source、Version、Pinned at {{version}} |
| `market.sources.summaryMarkets_*` | {{count}} 个市场 | {{count}} markets |
| `market.sources.summaryStale_*`、`summaryFailed_*` | {{count}} 个旧副本、{{count}} 个刷新失败 | {{count}} stale、{{count}} failed |
| `market.sources.moreLabel` | 更多操作：{{name}} | More actions: {{name}} |
| `market.result.needsNewApp`（改字） | 需要新版应用 | Needs newer app |
| `confirm.changed` | 变了 | Changed |
| `confirm.modifiedTitle`、`modifiedBody` | 会覆盖你在安装目录里的改动、安装目录里的文件与安装时不同 | Overwrites your local changes、Files differ from install |
| `confirm.scopeTitle`、`scopeServer`、`scopeTools_*` | 能做的事变多了、+ 服务端代码、+ {{count}} 个 Agent 工具 | Can do more、+ server code、+ {{count}} Agent tools |
| `confirm.blockedTitle_*` | 重启后 {{count}} 个插件受阻 | {{count}} plugins blocked after restart |
| `confirm.repositoryUnknownFrom`、`repositoryNone` | 与已安装版本不同、新版本没写地址 | Differs from installed、Not given |

删掉不再引用的键（删前逐个全仓 `grep`，含 Lab 草稿区）：`page.problemsSnapshot`、`detail.section*`、`detail.latest`、`detail.pinLabel`、`detail.pinnedState`、`detail.unpinnedState`、`detail.compatLabel`、`detail.checkFailedLabel`、`detail.installedFrom`、`detail.contributesLabel`、`confirm.warningsLabel`、`confirm.originChanged`、`confirm.modified`、`confirm.repositoryChanged*`、`confirm.addedServer`、`confirm.addedTools`、`status.pinned`、`preview.blockedTitle`，以及没人再用的整句键 `problems.entryFailed` 等。

## 附录 C：测试清单

**dom 测试**
- `PluginsPage.dom.test.ts`：第 382、419、428、486、536、685、722、788、900、1032、1048、1062、1265 行起的用例；`data-plugin-group` 的 10 处“祖先 + 后代”定位改成复合选择器或 `[data-plugins-rail]`。第 735、737 行按整句断言 `origin-changed`、`repository-changed` 的文字，改为断言划掉的原值与“变了”徽标；第 906、907 行（主徽标是已固定）随“需要开发者确认的点”第 1 条改。
- `PluginMarketPage.dom.test.ts`：第 327、342、376、456、480、619、639、658、685、786、932、942、982、993、1033 行起的用例（源行先展开，移除与停用先开菜单，`[data-plugin-section=banned]` 改 `[data-plugin-status-row=banned]`）；第 927、936、939 行的 `data-plugin-group` 定位。

**e2e**
- `railItem`：`plugins.e2e.ts:72`、`plugin-authoring.e2e.ts:112`、`plugin-sources.e2e.ts:154`、`plugin-marketplace.e2e.ts:232`、`plugin-code.e2e.ts:378` 改成 `[data-plugins-rail] [data-plugin-row="…"]`，删“两组各一次”的注释（`plugins.e2e.ts:69`、`plugin-authoring.e2e.ts:111`、`plugin-sources.e2e.ts:153`）；`plugin-authoring.e2e.ts:176` 改复合选择器。
- `plugins.e2e.ts:199-206`：问题按条的文字与快照时刻。
- `plugin-sources.e2e.ts:446、459`：`data-plugin-pinned` 在属性行。第 304 到 306、423 行属性名不变，不改。
- `plugin-marketplace.e2e.ts`：新辅助函数 `openMarketSources(page)`（`aria-expanded="false"` 时才点摘要），`marketRow` 与第 533 行点“添加”之前调用；第 283、284、494、511、512、555、556、574 行改成先展开、先开菜单。
- `plugin-links.e2e.ts:248、265`：点“添加”之前调用同一个辅助函数。

**否定断言先变异**（改回再看它失败）：需处理的插件不在其余第三方；计数 0 不写；官方源菜单里没有“移除”、第三方没有“停用”（原第 283、511、556 行原样搬过去会因菜单没开而空过）；只有本窗口问题时不写快照时刻；状态区实底按钮只有一个；封禁且有新版本时没有 `[data-plugin-update-run]`。

**新增 `data-*`**：`data-plugin-group-title`、`data-plugin-readout`、`data-plugin-status-area`、`data-plugin-status-main`、`data-plugin-status-row`、`data-plugin-problem-tag`、`data-plugin-problems-snapshot`、`data-plugin-props`、`data-plugin-pinned-unpin`、`data-plugin-disabled-note`、`data-plugin-market-sources-toggle`、`data-plugin-market-dot`、`data-plugin-market-more`、`data-plugin-market-action`、`data-plugin-confirm-origin-was`、`data-plugin-confirm-layer`、`data-plugins-restart-pending`。
**去掉**：`data-plugins-snapshot`、`data-plugin-section`、`data-plugin-secondary-status`。
**位置变了、名字不变**：`data-plugin-group`（祖先 → 行）、`data-plugin-market-remove`、`-toggle`（按钮 → 菜单项文字）、`data-plugin-confirm-origin-changed`、`-repository-changed`（提醒行 → “变了”徽标）、`data-plugin-confirm-added`（提醒行 → 小标签）、`data-plugin-pinned`（来源节一行 → 属性清单的版本行，只在固定时有）。

## 附录 D：Lab 场景

- nb-ui（`neuro-book/src/plugins/lab/web/fixtures/nb-ui/`）：`display.ts` 的 Badge 加 `info`（soft、带图标）；DescriptionList 加 `slot`（值里放链接与按钮）；`feedback.ts` 的 AlertDialog 加 `wide`（480、长说明）。
- 插件页（`web/lab/fixtures.ts` 与 `PluginsPageFixture.vue`）：改 `pinned`、`problems`、`market-states`；新增 `multi-status`（问题加可更新，主次行与唯一主按钮）、`move`（点“更新”看 Hello 从需处理移到其余第三方）、`confirm-layered` 与 `confirm-layered-english`（三层齐全，含来源与仓库变了、降级）、`market-sources-open`（展开，640 宽看名字）。新建文件后 `touch` 组件索引。
