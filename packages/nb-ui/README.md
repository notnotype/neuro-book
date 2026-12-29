# nb-ui

NeuroBook 共用的 Vue 界面基础组件与 L1 令牌基座。

## 三层克制 shadcn UI 架构

`nb-ui` 采用三层克制架构，兼顾跨主题原子级一致性与页面排版自由度：

- **L1（强制令牌与光学表面基座）**：33 色配色契约、光学毛玻璃表面类（`.nb-surface-glass-elevated` / `.nb-surface-glass-subtle`）、宣纸稿面（`.nb-surface-paper`）、焦点环（`.nb-focus-ring` / `.nb-ui-focus-ring`）、立体浮层投影（`--shadow-float` / `--shadow-float-dragging`）、弹性动效（`--ease-spring`）与写作 Diff 语义色（`--diff-del-*` / `--diff-add-*`）。所有业务视图与插件（含未来的 `nb-pet`）必须消费令牌，禁止硬编码色值。
- **L2（核心交互原语）**：封装高难交互、键盘无障碍、浮层定位与指针手势（`Select`、`DropdownMenu`、`ContextMenu`、`Tooltip`、`ModalDialog`、`Popover`、`ViewSwitch`、`FilterBar`、`ChoiceGroup`、`Button`、`IconButton`、`Switch`、`Input`、`FloatingShell`、`SidePanel`、`OverlayScrollbar` 等），通过 `cn()`（`tailwind-merge`）开放外部 `class` 安全覆盖圆角、尺寸、内边距与底色。
- **L3（自由排版）**：页面骨架、目录、卡片、信息头、空态、徽章与浮窗内部排版由业务侧直接使用 Tailwind 原子类 + L1 令牌创作，新页面不再使用已标 `@deprecated` 的封闭展示包装件。

## 安装

```bash
bun add @notnotype/nb-ui
```

只支持 Bun。包里是 TypeScript 与 `.vue` 源码，没有编译产物，由宿主的 Vite 与 Tailwind v4 编译（[ADR 0028](../../docs/adr/0028-tailwind-only-host-compiles-nb-ui.md)、[ADR 0029](../../docs/adr/0029-workspace-packages-publish-source-to-npm.md)）。对等依赖是 `vue` 与 `typescript`（Vue 的单文件组件编译器要靠它解析导入的属性类型），Bun 会自动安装。宿主还要装 `vite`、`@vitejs/plugin-vue`、`tailwindcss` 与 `@tailwindcss/vite`。图标插件与 Lucide 图标集随 nb-ui 提供。许可证：AGPL-3.0-only。

## 本地开发

```bash
bun install
bun run dev          # playground
bun run test
bun run typecheck
```

改组件类名、图标、token 或 `src/styles.css` 不需要构建，见“宿主里的样式”。

## 在仓库外的应用里用

先把本包登记到 Bun：

```bash
cd ../nb-ui
bun link
```

再在应用里按登记的包名引用，并安装：

```json
"@notnotype/nb-ui": "link:@notnotype/nb-ui"
```

不要写 `link:../nb-ui`：Windows 上的 Bun 1.3.14 要求链接依赖写登记的包名，不认相对路径。

## Nuxt 模块

```ts
// nuxt.config.ts
export default defineNuxtConfig({
    modules: ["@notnotype/nb-ui/nuxt"],
});
```

模块自动注册 `@notnotype/nb-ui/components` 导出的组件与 `@notnotype/nb-ui/composables` 导出的组合函数，内部零件不注册。`nuxt` 与 `@nuxt/kit` 是可选的对等依赖，只有这个入口用到。

## 手动导入

```ts
import {Button, FloatingShell, FloatingWindow, IconButton, Notification, SegmentedControl} from "@notnotype/nb-ui/components";
import {useNotification} from "@notnotype/nb-ui/composables";
import {cn} from "@notnotype/nb-ui/utils";
```

`./components` 是一个总的出口，按名字导入时打包器只留用到的组件：`package.json` 的 `sideEffects` 只列了样式文件、主题入口（`themes/*/index.ts` 会带进主题的 `vars.css`）与登记缺省文案的 `src/text-port/index.ts`，组件模块都可以摇掉。实测（w00066 t17，Vite 8）：只导入 `Button`、`ModalDialog`、`AnchoredPopover`、`OverlayScrollbar` 时打出约 190 KB（含 Vue 与 reka-ui），组件的 scoped 样式与主题变量都在。所以不另开按组件的子路径：子路径会把内部目录变成公开合同。包体积大多来自别的包，例如 `@notnotype/nb-markdown/display` 现在要带上编辑器的 schema（见该包 README）。

## 组件

每个组件的行为、属性与注意事项见同名 `.md`。清单以 [`src/components/index.ts`](src/components/index.ts) 为准；几个相近的零件怎么选，见 [开发规范](docs/ui-development-spec.md) 的“同类零件的分工”。

### 控件

- [`Button`](src/components/controls/Button.md)：主要、次要、弱化、危险、幽灵几种按钮，可带加载态。
- [`IconButton`](src/components/controls/IconButton.md)：只有图标的紧凑按钮。
- [`ViewSwitch`](src/components/controls/ViewSwitch.md)：换看法：同一份内容换个看法（目录树 / 按分类、列表 / 卡片），无底槽、选中单独浮起。
- [`FilterBar`](src/components/controls/FilterBar.md)：单行筛选：每项带线条图标与可选计数，放不下的收进末端“更多”（选了收起的项原地显影且前排不挪位），支持自动隐藏 0 条项。
- [`SegmentedControl`](src/components/controls/SegmentedControl.md)：旧版分段切换条（分批停用中，新界面按用途改用 `ViewSwitch`、`FilterBar`、`ChoiceGroup` 或 `Select`）。
- [`Switch`](src/components/controls/Switch.md)：开关。
- [`Tabs`](src/components/controls/Tabs.md)：换去处：下面的内容跟着换；只换看法时用 `ViewSwitch`。

### 表单

- [`Field`](src/components/form/Field.md)：字段外壳：标题、说明、错误与读屏关联。
- [`ChoiceGroup`](src/components/form/ChoiceGroup.md)：表单定值单选：无底槽分开的独立小块，选中浮起并带强调色细边。
- [`Input`](src/components/form/Input.md)：单行输入。
- [`Textarea`](src/components/form/Textarea.md)：多行输入。
- [`NumberInput`](src/components/form/NumberInput.md)：数值输入与步进。
- [`DateInput`](src/components/form/DateInput.md)：日期输入：分段打字或从日历里选，值是 `YYYY-MM-DD`。
- [`TagInput`](src/components/form/TagInput.md)：一组短文字：每项一个小块，末尾接着打。
- [`Select`](src/components/popup/Select.md)：从一列值里选一个，收在下拉框里。
- [`SearchSelect`](src/components/form/SearchSelect.md)：可搜索的下拉：输入的文字只是搜索词，选中才改值。
- [`Checkbox`](src/components/form/Checkbox.md)：复选框。
- [`CheckboxGroup`](src/components/form/CheckboxGroup.md)：一组复选框。
- [`RadioGroup`](src/components/form/RadioGroup.md)：表单里选一个值，选项可带说明，纵向或横向。
- [`Slider`](src/components/form/Slider.md)：单值或范围滑动条。

### 弹出列表与浮层

- [`DropdownMenu`](src/components/popup/DropdownMenu.md)：点按钮弹出一列动作，可带勾选项与级联子菜单；选值用 `Select`。
- [`Menubar`](src/components/popup/Menubar.md)：窗口菜单栏。
- [`ContextMenu`](src/components/popup/ContextMenu.md)：右键菜单。
- [`QuickPick`](src/components/popup/QuickPick.md)：输入筛选、挑一项（命令面板、快速打开）；候选与前缀解析归宿主。
- [`AnchoredPopover`](src/components/popup/AnchoredPopover.md)：贴在元素或选区旁边的浮层，不抢焦点，开关由宿主决定。
- [`SuggestionMenu`](src/components/popup/SuggestionMenu.md)：输入时弹出的候选（`@`、`/`）：不抢焦点，键盘由宿主处理。
- [`Popover`](src/components/feedback/Popover.md)：气泡。
- [`Tooltip`](src/components/feedback/Tooltip.md)：悬停提示。
- [`InfoTip`](src/components/feedback/InfoTip.md)：字段标签旁的问号说明（已弃用）。
- [`ModalDialog`](src/components/feedback/ModalDialog.md)：模态对话框。
- [`FloatingShell`](src/components/feedback/FloatingShell.md)：L2 无风格偏见浮层交互壳，支持轻浮窗拖拽与视口钳制（`float`）、右缘呼吸停靠与 0 遮挡让位（`dock`）、以及收起态角落扩展位（`collapsed` / `nb-pet`）。
- [`FloatingWindow`](src/components/feedback/FloatingWindow.md)：非模态浮动窗口，可拖动、可缩放。
- [`AlertDialog`](src/components/feedback/AlertDialog.md)：二次确认。
- [`Drawer`](src/components/feedback/Drawer.md)：四向滑出的抽屉。
- [`SidePanel`](src/components/feedback/SidePanel.md)：贴右边、全高的非模态面板，不压暗页面、点外面不关、没有拖动手势；支持 `floating` 呼吸留白外观。

### 反馈

- [`Notification`](src/components/feedback/Notification.md)：一条通知。
- [`NotificationStack`](src/components/feedback/NotificationStack.md)：在屏幕一角排队显示通知；队列从 `@notnotype/nb-ui/notifications` 导入，不碰 DOM。
- [`Progress`](src/components/display/Progress.md)：进度条（已弃用）。
- [`Spinner`](src/components/display/Spinner.md)：转动的加载指示（已弃用）。
- [`Skeleton`](src/components/display/Skeleton.md)：结构已知时的装饰性占位（已弃用）。
- [`EmptyState`](src/components/display/EmptyState.md)：空状态（已弃用）。

### 布局与导航

- 布局树、分割面板（`Splitter`）与拖放反馈不在 nb-ui，在 [`@notnotype/nb-layout`](../nb-layout/README.md)；改法见[迁移说明](docs/migration-0.4.md#04-之后splitter-移到-nb-layout)。
- [`OverlayScrollbar`](src/components/layout/OverlayScrollbar.md)：接到已有滚动元素上的叠加滑块。
- [`Collapsible`](src/components/layout/Collapsible.md)：受控折叠。
- [`CollapsibleCard`](src/components/layout/CollapsibleCard.md)：可折叠的卡片（已弃用）。
- [`CollapsibleRow`](src/components/layout/CollapsibleRow.md)：可折叠的一行（已弃用）。
- [`Separator`](src/components/layout/Separator.md)：分隔线。
- [`DropIndicatorLabel`](src/components/layout/DropIndicatorLabel.md)：拖放的提示药丸。
- [`Link`](src/components/navigation/Link.md)：行内文字链接，可渲染成路由链接或不带按钮外观的按钮（已弃用）。

### 展示

- [`Badge`](src/components/display/Badge.md)：状态徽章（已弃用）。
- [`Kbd`](src/components/display/Kbd.md)：键帽（已弃用）。
- [`Table`](src/components/display/Table.md)：数据表格（已弃用）。
- [`DataTable`](src/components/display/DataTable.md)：带工具条与分页的数据表格，各种状态下工具条与页脚不动（已弃用）。
- [`CodeBlock`](src/components/display/CodeBlock.md)：代码块（已弃用）。
- [`CopyButton`](src/components/controls/CopyButton.md)：带复制反馈的按钮（已弃用）。

## 界面文字

界面文字的值与翻译端口，行为合同见 [`ui/i18n`](../../docs/specs/ui/i18n.md)：

- `@notnotype/nb-ui/text`：`Text`、`TextRef`、`LocaleMap` 与判别、`resolveLocaleMap`、参数整理。纯 TS，不引 Vue，服务端也能用。
- `@notnotype/nb-ui/text-port`：`TEXT_PORT_KEY`、`useText()`、`defaultTextPort()`、`provideDefaultText(locale)` 与 `registerDefaultCatalog(ns, catalogs, source?)`。宿主在每个 Vue 根上注入自己的端口；没有注入时得到 nb-ui 的缺省端口（`zh-CN`，最小实现），目录是所有已导入的共享包登记的：nb-ui、nb-agent-ui、nb-form、nb-markdown 的 Vue 层在导入时各自登记，所以几个共享包嵌在一起、上面没有宿主时都翻得出来。共享包的根组件调用 `provideDefaultText(locale)`：上面有注入的端口就用它，没有时按 `locale` 建一个缺省端口给子树（合法的语言标签取规范写法，不合法的按 `zh-CN`）。登记表挂在 `globalThis` 上（`Symbol.for("nb-ui.default-catalogs")`），出现两份 nb-ui 模块时也共用一张。
- `@notnotype/nb-ui/locales`：nb-ui 自带的目录（命名空间 `nb-ui`），宿主在引导时登记。写成 `.ts` 模块，消费方不需要开 `resolveJsonModule`。

组件的缺省文案（未传属性时的读屏名称、空态与按钮文字，例如 `ModalDialog` 的 `closeLabel`、`NumberInput` 的 `incrementLabel`、`Table` 的 `emptyText`）走翻译端口，取自这份目录：宿主注入了端口就跟着端口的语言，换语言不重新挂载；没有宿主时是中文。调用方显式传属性时以属性为准，宿主要给某处不同的文案，传属性即可。这些组件在同名 `.md` 里标 `state:inject`。组件内部用 `useUiText()`（`@notnotype/nb-ui/text-port`）取，键类型从中文目录推出，写错键编译不过。

## 宿主里的样式

nb-ui 用 Tailwind v4 写样式，不发预编译的 CSS。宿主的样式入口先导入 Tailwind，再导入 nb-ui：

```css
@import "tailwindcss";
@import "@notnotype/nb-ui/tailwind.css";
@source "../";                           /* 宿主自己的源码，Vite 的根不是包根时要写 */
```

入口会扫描 nb-ui 的组件，所以宿主的构建会产出这些类，不用扫 `node_modules`。设计见 [`src/tailwind.css`](src/tailwind.css) 的头注释；宿主要知道的是：

- **分层**：Tailwind 的标准层序 `theme, base, components, utilities`。nb-ui 的设计 token（`src/tokens.css`）在 `base`，语义类（`.nb-ui-*`，`src/styles.css`）在 `components`。调用方传给组件的原子类在 `utilities`，不用提高特异性就能盖过语义类。配色与主题变量（`themes/*/vars.css`）不分层，靠选择器特异性压过 `base` 的 token。
- **不带重置样式**：库不该重置宿主的元素。用 `@import "tailwindcss"` 带来的重置或你自己的，放进 `@layer base`。只要 Tailwind 的主题与原子类时，下面三部分都要有：少了层序声明，原子类会排到 nb-ui 的 `base` 与 `components` 之前；少了 `layer(…)`，原子类不分层。两种情况下调用方的原子类都会静默输给 nb-ui 的语义类。

  ```css
  @layer theme, base, components, utilities;   /* 写在所有 @import 之前：层序按第一次出现定 */
  @import "tailwindcss/theme.css" layer(theme);
  @import "tailwindcss/utilities.css" layer(utilities);
  @import "@notnotype/nb-ui/tailwind.css";
  ```
- **全局规则放进 `base`**：不分层、特异性低于一个类的规则（`html`、`body`、`*`、重置样式的 `all: unset`）压过所有分层的原子类。
- **字号刻度**：nb-ui 用 `@theme static` 声明 `--text-2xs` 到 `--text-xl`、`--leading-tight|ui|reading` 与 `--font-*`，所以 `text-sm` 取的是 nb-ui 的刻度（数值随主题），`text-md`、`leading-ui` 也能用。Tailwind 的其它刻度不动。
- **原生滚动条**：在根元素（`<html>`）上挂 `nb-ui-scrollbar-thin`，整个应用的原生滚动条变细、按 `--text-main` 与 `--scrollbar-thumb-mix` 混色。这条规则特异性为 0，`nb-ui-scrollbar-none` 或任何原子类都盖得过。

nb-ui 组件内部的图标不用宿主登记：入口自己生成图标规则（`@iconify/tailwind4`、`i-lucide-*`）。例外是你传进去的图标：`Badge`、`DropdownMenu`、`Tabs`、`ViewSwitch`、`FilterBar`、`ChoiceGroup`、`SegmentedControl`、`ContextMenu`、`EmptyState` 的 `iconClass` 接收你代码里的任意类名，生成这个类仍是你的构建的事。

共用的样式登记处（登记，不抄数值）：

- `NB_Z_INDEX`（`@notnotype/nb-ui/theme`）：浮层层级，用 `:style` 绑定。
- L1 光学表面与焦点类（`src/styles.css`）：`.nb-surface-glass-elevated`（消费 `--glass-bg`、`--glass-sheen`、`--glass-blur`、`--glass-border`、`--glass-rim`、`--shadow-float`）、`.nb-surface-glass-subtle`（消费 `--glass-bg-subtle`、`--glass-blur`、`--border-color`、`--glass-rim`）、`.nb-surface-paper`（居中宣纸稿面）、`.nb-focus-ring`（统一可访问焦点环）。
- 浮层外框类（`.nb-ui-popover-surface` 等，`src/styles.css`）：见 [开发规范](docs/ui-development-spec.md) 的“浮层外框”。
- `.nb-ui-menu-item`（及 `__icon`、`__label`、`__hint`、`--multiline`）、`.nb-ui-menu-label`、`.nb-ui-menu-separator`、`.nb-ui-menu-item-danger`：弹出列表的一行，见开发规范的“弹出列表的共同合同”。

## 开发规范

公共组件、主题、token、样式与 playground 的工程规范见 [`docs/ui-development-spec.md`](docs/ui-development-spec.md)。组件场景登记在新应用的 Component Lab（`packages/neuro-book` 开发模式的 `/lab`，合同见 [`ui/component-lab`](../../docs/specs/ui/component-lab.md)），位置是 `packages/neuro-book/src/plugins/lab/web/fixtures/nb-ui/`。playground 只放需要真实浏览器的验收页。

## 配色

配色是一组颜色变量。宿主要提供 `src/colorway/colorway-contract.ts` 列出的基础变量：

```ts
import {applyColorway, defaultDarkColorway} from "@notnotype/nb-ui/colorway";

applyColorway(document.body, defaultDarkColorway);
```

必须提供的公开变量（33 个）：

```text
--color-scheme
--bg-main
--bg-panel
--bg-sidebar
--bg-subtle
--bg-input
--bg-hover
--text-main
--text-secondary
--text-muted
--text-inverse
--border-color
--border-strong
--border-accent
--accent-main
--accent-bg
--accent-text
--status-info          --status-info-bg      --status-info-border
--status-success       --status-success-bg   --status-success-border
--status-warning       --status-warning-bg   --status-warning-border
--status-danger        --status-danger-bg    --status-danger-border
--shadow-color
--selection-bg
--shadow-panel
--overlay-bg
```

库里只带一套配色，id 是 `dark`；`defaultDarkColorway` 是内置表的别名：

```ts
import {applyColorway, nbColorways, nbColorwayIds, nbColorwayMeta, NB_DEFAULT_COLORWAY_ID} from "@notnotype/nb-ui/colorway";

applyColorway(document.body, nbColorways.dark);
```

产品可以加别的 `--*` 变量，但 nb-ui 组件只依赖上面列出的公开变量。

在一套现成配色上换品牌强调色，用 `overrideAccent`：强调色在合同里是五个变量（`--accent-main`、`--accent-text`、`--accent-bg`、`--selection-bg`、`--border-accent`），只换第一个时另外四个还是旧色。它按原表的明暗推出另外四个，返回新表、不改原表：

```ts
import {applyColorway, overrideAccent} from "@notnotype/nb-ui/colorway";
import {nbookTheme} from "@notnotype/nb-ui/themes/nbook";

const light = overrideAccent(nbookTheme.colorways["nbook-light"], {main: "#b23a28"});
const dark = overrideAccent(nbookTheme.colorways["nbook-dark"], {main: "#e06854"});
applyColorway(document.documentElement, prefersDark ? dark : light);
```

悬停与按下的颜色不是配色变量，组件从 `--accent-main` 往正文色混出来，换了强调色自动跟着变，所以没有 `--accent-hover`。

**库里没有亮色配色。** 不装主题时，亮色系统下界面仍是暗色。亮色配色来自主题包，例如 `macos` 带 `macos-light` 与 `macos-dark`；主题的 `defaultColorway.light` 因此要指向它自己的配色。

配色的整套流程（应用、存进 localStorage、启动时恢复）用 `createColorwayStore`，不用每个应用各写一份：

```ts
// 模块顶层创建，就是全应用单例
import {createColorwayStore} from "@notnotype/nb-ui/colorway";

const store = createColorwayStore({storageKey: "my-app-colorway"});
export function useColorway() {
    return store;
}
```

它接受自定义的 `colorways`、`meta` 表与 `aliases`（把存过的旧 id 映射到新 id，缺省的 `retiredColorwayAliases` 把已退役的 id 都映射到 `dark`）。它还会在 `<html>` 上写 `data-nb-appearance="light" | "dark"` 与 `color-scheme`，主题可以在纯 CSS 里按明暗分支（`color-scheme` 本身选不中）。

## 设计 token

颜色之外，nb-ui 有五组与配色无关的 token（排版、间距、圆角、投影、动效）。取值在 `src/tokens.css`，名单可以导入：

```ts
import {nbDesignTokens, nbTypographyTokens, nbRadiusTokens} from "@notnotype/nb-ui/theme";
```

`--elevation-popover`、`--elevation-dialog` 由配色的 `--shadow-color` 推出，不要写死 rgba 投影。

## 主题

主题是与配色正交的第二条轴：形状、密度、装饰与角色映射。配色决定颜色；主题决定控件多高、多圆、面带不带渐变、每个表面角色取哪个配色变量。任意主题配任意配色都应当能用。

主题是一个包：清单、变量取值，可选自带配色与静态 SVG 资源。不能替换组件的实现，也不能带 JS。

```ts
import {installTheme, createThemeStore} from "@notnotype/nb-ui/theme";
import nbook from "@notnotype/nb-ui/themes/nbook";
import macos from "@notnotype/nb-ui/themes/macos";

installTheme(nbook);   // 安装不等于激活：可以装多套，激活一套
installTheme(macos);

const store = createThemeStore({storageKey: "my-app-theme", defaultId: "nbook"});
```

库里带四套主题：`nbook`（默认）、`macos`、`editorial`、`aurora`，都走和第三方主题相同的装载路径。

- `nbook` 是长篇写作的产品主题：玻璃属于导航与控件，正文是纸，是屏幕上唯一温暖、带衬线、有投影的面；暗色下稿面是最亮的面，不是最暗的。排版按中文定：不收字距，比 Apple 的刻度大一档，行距更松。
- `macos` 是格式的参考实现，用到了所有扩展点，主题作者读这一个包就够了。

**不装主题是受支持的状态**：`src/tokens.css` 的裸 `:root` 缺省值生效，界面能用，只是没有设计特点。

装载器的每项检查不通过都给出能读懂的原因，不静默降级；清单是纯数据，市场不执行它也能建索引。写主题见 [主题作者规范](docs/authoring-themes.md)。

## 文档

- [开发规范](docs/ui-development-spec.md)：工程合同、token 消费、浮层与滚动条、自检清单。
- [设计语言](docs/design-language.md)：材质、层级、中文排版与动效的判据和取舍。
- [高分视觉配方本](docs/visual-recipes.md)：经开发者点头通过、跨页面复用的 L1+L2+L3 组合配方。
- [主题作者规范](docs/authoring-themes.md)：主题包的结构、合同与装载。
- [从 0.3 升级到 0.4](docs/migration-0.4.md)：公开 API 收成一套写法后的逐项对照。
- [从 0.4 升级到 0.5](docs/migration-0.5.md)：弹窗分成挡页面的 `ModalDialog` 与不挡页面的 `FloatingWindow` 后的改法。
