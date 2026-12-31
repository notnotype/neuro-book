---
schema: nbook.spec/v1
kind: architecture
status: implemented
capability: theme.system
owners:
  - ui
---

# 主题系统参考

## 概述

NeuroBook 的主题由 **nb-ui 的两条轴**承担：**主题包**（形状 / 材质 / 排版 / 角色映射）与**配色**（颜色，按明暗分档）。产品只装 `nbook` 与 `macos` 两套主题包，配色取主题包自带的 `defaultColorway[明暗]`。老的自研 8 主题体系与自定义主题（`custom-*`）已整体下线，不留兼容层。

业务组件只消费 CSS 变量，不维护第二套颜色源。

新应用（`packages/neuro-book`）的事实源与运行时流程见下两节；旧应用（`packages/neuro-book-legacy`）的做法见其源码，只作参照。

## 事实源

- 配置项（[`settings.configuration`](../settings/configuration.md)），工作台在描述里声明，定义在 `src/plugins/workbench/shared/contracts.ts`：
  - `nbook.workbench/theme`：`"nbook" | "macos"`，默认 `"nbook"`；
  - `nbook.workbench/appearance`：`"light" | "dark" | "system"`，默认 `"light"`；
  - 两项都允许用户层与项目层。
- `src/ui/theme/`：装载两套主题包（已装过则跳过，与 `/lab` 共存）与无状态的应用、清除函数：把主题包、明暗与配色写到文档根（`<html>` 的 `data-nb-theme`、`data-nb-appearance`、`style.colorScheme` 与配色变量），清除时去掉它们。Lab 与工作台共用，偏好与状态各管各的。
- nb-ui 侧
  - `src/theme/theme-loader.ts`：装载校验（含 `defaultColorway` 指向的配色必须存在）与 fallback 兜底层。
  - `src/tokens.css`：设计 token、主题层基线与「角色 → 配色变量」映射。
  - `themes/nbook`、`themes/macos`：`vars.css`（主题取值）+ 自带两套配色。

## 运行时流程

1. 工作台渲染的页面挂载时，按配置的两项求出主题包、明暗与配色，写到文档根；`appearance` 为 `system` 时读 `prefers-color-scheme` 的当前值并监听变化，只改文档的明暗与配色，不改写配置。
2. 配置变化（命令、另一个窗口、外部改文件）时重新应用；页面卸载时停止应用与监听。应用不放在一直存活的插件激活作用域里。
3. 产品页面（首页与工作台根）的背景、文字颜色与字体消费 nb-ui 的 token，切换主题后看得见变化；窗口、菜单、提示与命令面板这些挂在工作台外面的浮层用同一份主题字体。宿主的启动与失败页保留自己的样式。
4. Lab（`/lab`）是离开时整页加载的独立页面，自己管文档根与偏好，不读产品配置（[`ui.component-lab`](../ui/component-lab.md)）；离开 Lab 后整页加载，工作台按最新配置重新应用。
5. 切换走命令 `nbook.settings.switch-theme`、`nbook.settings.switch-appearance`（[`workbench.commands`](../workbench/commands.md)），写入目标为 `auto`：项目层已覆盖主题时写项目层，否则写用户层。
6. **切换过渡**：换主题包或换明暗时，整页用浏览器的 View Transitions 渐变到新主题（250ms）：旧画面一直不透明地垫在下面，只有新画面淡入，新画面画得慢时多看一会儿旧画面，不露出底色（磨砂窗口仍用浏览器缺省的交叉淡入）。与上一次要求应用的主题完全相同时什么都不写（主题来源的依赖常在主题没变时让它重算，重写文档根上的自定义属性会让整页重算样式）。第一次写入、只改配色变量（编辑器里改色、拖动）、只改场景图或图标集（Agent 工作中与空闲之间换图、场景提供者画好新图）、浏览器不支持、系统偏好“减弱动效”时直接写，不渐变。渐变期间写入由浏览器在下一帧调用：期间又来了新的应用、或页面已卸载，迟到的旧主题不写；被后来的渐变跳过的渐变（浏览器以 `AbortError` 拒绝它的几个 Promise）不算失败，页面不留未处理的拒绝。

## 变量体系

分三层，取值来源各不相同：

1. **配色变量**（随配色变化）：33 个键，契约在 nb-ui `src/colorway/colorway-contract.ts`，由主题包自带的配色给出具体值。
2. **角色变量**（主题决策）：`--panel-surface` / `--control-surface` / `--overlay-surface` / `--dialog-surface` / `--dialog-surface-nested` / `--divider` / `--elevation-*` 等，浮层的面分三档：菜单与气泡 `--overlay-surface`（`nbook` 亮色下气泡档的阴影 `--elevation-popover` 与菜单同档，取较轻的一档，暗色不变），对话框与浮动窗口 `--dialog-surface`（缺省同 `--overlay-surface`），叠在对话框上的对话框 `--dialog-surface-nested`（缺省同 `--dialog-surface`）；映射写在 nb-ui `src/tokens.css`，主题可在自己的 `vars.css` 里改判。交互反馈也在这一层：拖动边界悬停线的 `--sash-line-color`、`--sash-line-size`、`--sash-line-inset`（只缩自由端）、`--sash-line-radius`、`--sash-line-glow`，拖放落点高亮的 `--drop-area-fill`、`--drop-area-border`，落点分区的 `--layout-scrim`、`--layout-sector-fill`、`--layout-sector-line`、`--layout-sector-active-fill`、`--layout-sector-active-line`，实时布局的 `--layout-slot-border`、`--layout-slot-fill`、`--layout-merge-fill`、`--layout-merge-border`、`--layout-merge-border-width`、`--layout-card-radius`、`--layout-card-shadow`。
3. **主题新增角色**：`--page-surface`（稿面）等由主题包 `manifest.declares` 声明，fallback 兜底层保证「别的主题激活时也成立」。工作台外壳的分隔方式也在这一层：nbook 声明 `--shell-gap`、`--shell-ground`、`--shell-card-radius`、`--shell-card-shadow`、`--shell-chrome-surface`、`--shell-chrome-line`、`--shell-seam`、`--shell-join-divider`、`--shell-pane-divider`、`--shell-pane-divider-inset` 并给卡片的取值，fallback 是平铺；macos 不写，是平铺（[`ui/workbench-shell.md`](../ui/workbench-shell.md) 输出 38）。（planned）岛的外观也在这一层：`--shell-gap-block`（岛上下的缝）、`--shell-island-line-width`、`--shell-island-line`、`--shell-island-shadow`（岛的软边与投影，只给工作台用，`--shell-card-shadow` 不变）、`--shell-chrome-text`、`--shell-chrome-text-muted`（直接压在窗体底上的字），以及编辑器标签纸样的 `--editor-tab-sheet`、`--editor-tab-sheet-hover`、`--editor-tab-sheet-press`、`--editor-tab-rim`；都由配色变量推出来，只改配色的主题自动有一套。编辑器标签条的底色 `--editor-tabs-surface` 也在这一层：nbook 取正文面（`--panel-surface`）往正文字色（`--text-main`）混 7%，fallback 相同；主题可以改深浅（[`workbench/editor.md`](../workbench/editor.md) 输出 53）。
4. **语法变量**（角色变量的一组）：`--syntax-comment`、`--syntax-keyword`、`--syntax-string`、`--syntax-number`、`--syntax-type`、`--syntax-tag`、`--syntax-attribute`、`--syntax-regexp`、`--syntax-variable`、`--syntax-punctuation`，给源码编辑器的语法着色用（[`workbench/editor.md`](../workbench/editor.md) 输出 65）。缺省写在 nb-ui `src/tokens.css`，全部由配色变量推导（状态色、强调文字色与文字色，彩色的往正文字色加深），所以每套配色、只改配色的声明式主题都自动有一套。主题包可以在自己的 `vars.css` 里改判，但只写成配色变量的引用或 `color-mix()`，不写字面色：以它为基底的声明式主题（护眼主题、“我的主题”）会原样拿到这些值。声明式主题这一期不能单独改它们（不在 `vars` 的白名单里）。

布局组件的桥接：nb-layout 不依赖 nb-ui，它的组件不读上面这些名字，读的是 `--nb-layout-*`（`--nb-layout-sash-line-color`、`--nb-layout-card-radius`……，旧名的 `--layout-` 前缀并进命名空间，名单是 nb-layout 根入口导出的 `NB_LAYOUT_THEME_VARS`）：

- nb-ui 的 `src/tokens.css` 在 `:root` 上把旧名接到新名（`--nb-layout-sash-line-color: var(--sash-line-color);`）。所以主题、声明式主题与配色照旧写旧名，装了 nb-ui 的宿主外观与过渡不变。经桥接的除了第 2 层的交互反馈，还有 nb-layout 用到的通用令牌（面、文字、线、圆角、motion、焦点）与两个落点浮层的层级（数值与 nb-ui 的层级登记表相同）。
- 已知限制（不是承诺）：桥接在根元素上计算，只保证根元素上改的旧名传得到 nb-layout；子树要改 nb-layout 的外观，直接改 `--nb-layout-*`。配色放进子树的界面里，nb-layout 拿到的是根上的颜色。
- 不装 nb-ui 的宿主没有桥接，组件用每处 `var()` 的回退：尺寸、时长、圆角与 nb-ui 的缺省相同，颜色用系统色（`Canvas`、`CanvasText`、`Highlight` 一类；投影色用 `#000`）。
- 插件 SDK 的令牌文档（`docs/tokens.md`）不列 `--nb-layout-*`：插件照旧用旧名。

老体系 6 个领域专用变量的映射（唯一映射表，不允许在组件里另起名字）：

| 老变量 | 现变量 |
| --- | --- |
| `--editor-bg` | `--page-surface` |
| `--source-bg` | `--panel-surface` |
| `--source-text` | `--text-main` |
| `--source-muted` | `--text-muted` |
| `--toolbar-bg` | `--toolbar-surface` |
| `--chat-ai-bg` | `--bg-subtle` |

## 消费规则

- 业务 UI 必须使用 `bg-[var(--...)]`、`text-[var(--...)]`、`border-[var(--...)]` 或 CSS 中的 `var(--...)`。
- 禁止新增 Tailwind 调色板类和 `dark:` 变体。
- 禁止直接写固定 hex / rgba 作为业务颜色；测试、外部资产预览和分类色板定义除外。
- 阴影使用 `--shadow-color` 或 `--elevation-*`，文本选区使用 `--selection-bg`。
- Monaco 主题按会话的 `appearance` 选择 light/dark 基底，颜色从宿主的计算样式读（底色、前景、选区、缩进线读配色与角色变量，语法着色读 `--syntax-*`），换算成编辑内核认的十六进制；底色是 `--bg-panel`，与 Markdown 稿纸同一档（开发者 2026-11-10 定；编辑内核要不透明的颜色，所以读配色变量、不读面变量 `--panel-surface`，主题把编辑组的面改成别的颜色时源码编辑器不跟）；`color-mix(...)`、`rgba(...)` 这些写法都认（[`workbench/editor.md`](../workbench/editor.md) 输出 65）。

## 状态语义

- `warning`：草稿、待审、未保存、诊断、占位。
- `success`：完成、已同步、已解决、检查通过。
- `danger`：错误、删除、冲突、不可恢复失败。
- `info`：运行中、引用、pending 信息、普通说明。
- `accent`：选中、当前项、主线强调、主操作。

Amber 的历史用法要按角色拆分：警示徽标走 `warning`，选中/主线强调走 `accent`。

## World Engine 别名层

World Engine 的 `--we-*` 仍是别名层，当前只允许修改其指向，不删除别名。唯一映射源是 `app/styles/theme-vars.css` 中的 `.world-engine-workbench-theme`；真实 `WorldEngineWorkbenchDialog.vue` 必须挂这个 class。

禁止在独立调试面或正式工作台重新写浅绿 `--we-*` 硬编码，也禁止用 `--bg-main: var(--we-bg-canvas)` 这类反向覆盖把局部别名写回全局主题变量。

## 例外

Plot / Workspace / Reference chip 分类色板是类别识别色，不迁移为主题状态色。当前明确保留：

- `plot-thread-panel.types.ts`
- `plot-tree.types.ts`
- `plot-preview.types.ts`
- `workspace-entry-meta.ts`
- `app/styles/reference-chips.css`

分类色用于正文或列表叠底时，应低透明或与 `--bg-panel` / `--bg-main` 混合，不得扩散到通用组件。

Reference chip 的外观只由 `app/styles/reference-chips.css` 管理，组件只输出 `is-chapter`、`is-character` 等语义 class。Profile template 节点类型 accent、Markdown 正文颜色选择器、JsonViewer 语法高亮和备用 Markdown 内容主题属于内容或第三方编辑器色板，不进入配色契约（源码编辑器的语法着色另由角色变量 `--syntax-*` 给出，见“变量体系”）；只要求其周边普通 UI 使用主题状态色、文本色和阴影变量。

NotificationStack 挂在页面根节点之外，但配色变量写在 `<html>` 上，所以它直接消费 nb-ui 的配色变量（不再需要 JS 侧混色快照）。

## 验证

- 变量新增、删除、重命名时同步 nb-ui 侧契约（`colorway-contract.ts` / `tokens.css`）与主题包，本参考只记映射与规则。
- 四个组合（nbook / macos × light / dark）写到文档根的取值与主题包逐项一致，`system` 跟随系统明暗，由 `src/ui/theme/` 的组件测试锁定；产品页面随配置换主题、Lab 显示期间不被改写，由 `e2e/settings.e2e.ts` 验证；切换时整页渐变、编辑器里改色不渐变、连续切换不留未处理的拒绝，由 `e2e/theme-editor.e2e.ts` 验证；工作台外面的浮层与工作台同一串字体，由 `e2e/portal-font.e2e.ts` 验证。
- 常用命令：
  - `bun run --cwd packages/neuro-book typecheck`
  - `bun run --cwd packages/neuro-book test`
  - `bun run --cwd packages/nb-ui test`
