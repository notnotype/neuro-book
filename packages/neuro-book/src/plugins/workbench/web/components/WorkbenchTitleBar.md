---
标签: [state:inject, env:global, env:portal]
别名: ["标题栏", "Title Bar"]
---

# WorkbenchTitleBar

工作台顶部 44px 的标题栏（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 外壳四输出 28–31，w00066/t05 双维外壳）：支持**场景模式**（`mode="scene"`）与 **IDE 全功能模式**（`mode="ide"`）。场景模式的三段内容画在 [`WorkbenchSceneBar`](WorkbenchSceneBar.md) 里，这里交给它数据、把它的事件转成命令，并共用 Alt、F10 的菜单会话；IDE 模式下呈现完整品牌、书名、应用菜单、居中的命令搜索、三个布局按钮、条目区与右侧 `场景 | IDE` 切换开关。未传入 `mode` 时按传统 IDE 标题栏渲染，不显示双维开关。组件只呈现给定的菜单、场景与条目、发出动作；执行由外壳经命令服务完成。

## 布局

- 一行 44px，左右留 8px，文字 14px；面取 `--shell-chrome-surface`（缺省 `--bg-panel`），底部分隔线取 `--shell-chrome-line`（缺省 `--divider`）：卡片外壳的主题把两者设成透明，标题栏落在窗体底上（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 38）。左组依次是横排标志（`NeuroBookLockup`，高 17px，墨色跟随文字色，图形比悬停面的中线提高 1px，让字标的基线贴近菜单文字）、书名按钮（[`TitlebarBookButton`](TitlebarBookButton.md)；没有打开作品时是“打开项目…”）、一道 16px 高的短分隔与菜单入口；中间是搜索按钮（高 28px，最宽 360px，只有一层浅底、没有边框）；右组是布局按钮、条目区、细分隔与「场景 / IDE」切换、细分隔、明暗按钮、设置的齿轮与账号头像（传入 `account` 时显示在最右端：场景模式与 IDE 模式隐藏活动栏时由宿主传入，活动栏可见时宿主传 null，同一屏不重复）。左右两栏等分时搜索在正中；左组放不进一半时左栏按内容撑开、搜索往右让。
- 逐级让位按根元素的实测宽度与各部件的实测宽度（`titlebar/yield.ts`，[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 外壳四输出 30），放不下就收下一项、往回展开多留 40px：横排标志换成图形标志（`NeuroBookMark`，18px）；完整菜单栏（nb-ui `Menubar`，`variant="flat"`）收成 ≡ 图标按钮，点开一组一行、悬停或方向键展开子菜单；收起搜索里的快捷键提示；布局按钮与明暗不画（视图菜单里有布局与明暗项，≡ 里仍保留“软件设置”，设置齿轮始终留着）；书名只留小书。各部件的宽度从一层不可见、不占位、`inert` 的测量层量（复本：两种标志、两种书名按钮、菜单栏、≡、快捷键提示、布局按钮、明暗、设置、双维开关），语言、项目名与快捷键变了随之重算。根上带 `data-titlebar-level`（0 到 5）与 `data-workbench-mode`（`scene` / `ide`）。搜索取中间剩下的宽度，最宽 360px、最窄 120px。
- 下面的分组与逐级让位都说 IDE 模式。`alignment: "left"` 的条目只在场景模式里画，IDE 模式由状态栏说同样的事；根的上内边距是一道线宽，抵掉底部分隔线，里面的控件落在整像素上。
- 桌面窗口里（没有系统标题栏）它就是窗口的拖动区域（[`runtime.browser-host`](../../../../../../../docs/specs/runtime/browser-host.md) 的“窗口外框”）：根带 `data-desktop-titlebar`，向宿主声明“页面自己画了标题栏”，宿主据此不画后备标题栏；这是宿主的合同，`data-workbench-titlebar` 是工作台自己的钩子，两者并存。空白处 `app-region: drag`，左右两栏的控件各装在一个 `data-desktop-nodrag` 容器里、搜索那一栏自己带这个属性，三组整组 `no-drag`（场景模式的左、中、右同样）；没进组的按钮、链接、输入框、菜单触发器、可聚焦元素与条目由兜底规则 `no-drag`。其余后代写 `initial`，每个盒子才只报一个拖动区域矩形（issue #291，原因见 `styles.css`）。这组规则写在 `src/web/styles.css`（不在组件里：书架首页没有加载工作台的样式；也不是 scoped，才命中得了 nb-ui `Menubar` 内部渲染的触发器）。右栏末尾留出窗口按钮的宽度（`--nb-window-controls-width`，普通浏览器里是 0），逐级让位把它算进 `chrome`；三栏仍左右等分，两侧够宽时搜索在窗口正中。双击空白处最大化由系统做，组件不处理。
- 菜单项禁用时以原因作提示（`title` 与 `aria-description`）；勾选项显示勾。
- 标志：给了 `shelf`（“回到书架”命令的标题）时是一个按钮，名字与悬停提示是它，带焦点环、是普通的 Tab 停靠点（在书名之前）；悬停与按下是标题栏按钮同样的底色，标志墨色不变。没给时只是图案。两种都包在同一个盒子（`.workbench-titlebar__brand-box`）里，盒子的左右内边距之和等于测量层复本的左右外边距之和，让位的切换点不受影响。桌面窗口里它是按钮、不是拖动区域：标志这一块不能拖窗口（开发者要标志可点，接受这个代价）。

## 交互

- 菜单会话：Alt（单独按下再松开）或 F10 聚焦菜单入口（完整时是第一组，否则是“菜单”按钮），或任一菜单打开，都开始一次会话，记下标题栏之外的上一个焦点。菜单关闭后焦点落回入口（Escape、选中一项）时，焦点回到那个位置；焦点在菜单入口上、菜单都关着时按 Escape 也是。用户点了别处、或把焦点挪到搜索与布局按钮再按 Escape，不还焦点。选中菜单项后，`run` 等菜单收完、焦点交还（还到打开前的位置）之后才发出，命令里把焦点放进新窗口时不会被这一步抢走；等不到焦点交还时 1 秒后照样发出。
- 会话开始时焦点在原生输入框里（`input`、`textarea`；编辑器区里的除外）：菜单里的撤销、重做禁用并说明原因，根上带 `data-titlebar-native-editing`。
- 菜单里的键盘由 nb-ui `Menubar`、`DropdownMenu` 负责（上下键、Home、End、Enter、Escape）。
- 搜索按钮发 `search`；布局按钮发 `toggle-part`；点书名发 `open-book`（两种模式一样），没有打开作品时发 `open-project`。“打开项目…”“回到书架”在“文件”菜单与书籍信息窗口里。
- 双维切换器发 `set-mode`（IDE 与场景模式均采用无底槽浮纸 `ViewSwitch`，`28px` 高、`8px` 圆角）。场景模式里换场景发 `select-scene`，场景动作发 `run-scene-action`，明暗按钮发 `set-appearance`（换成哪一态），齿轮与 ☰ 里的“软件设置”发 `toggle-settings`；菜单里的这一项与应用菜单项仍等菜单收完、焦点交还以后才发出。场景模式左岛收起/展开下沉至左岛头与主区左上角，不再经顶栏。
- 标志按钮发 `back-to-shelf`；按下后指针移动超过 4px 再松开不算点击（想拖窗口却按在了标志上），键盘触发的照常。

## 数据

```ts
type LayoutButton = {pressed: boolean; disabled: boolean};
type TitleBarSceneItem = {id: string; title: string; icon: string; description?: string};
type Props = {
    /** 当前项目的显示名；没有绑定项目为 null。 */
    project: string | null;
    /** 左上角那本书：此刻的书名、颜色与书籍信息窗口的状态；没有贡献或还没读到时为 null 或不给，书名用 `project`。 */
    book?: TitlebarBook | null;
    menus: MenuGroup[];
    /** 命令面板的快捷键，按平台写好；没有为 null。 */
    searchShortcut: string | null;
    layout: {sidebar: LayoutButton; panel: LayoutButton; auxiliarybar: LayoutButton};
    items: StripEntry[];
    /** “回到书架”命令的标题；命令不在目录里（没装书架插件）时为 null 或不给：标志不可点。 */
    shelf?: string | null;
    /** 工作台维度（`"scene"` / `"ide"`）；未给时按传统 IDE 标题栏渲染，不显示双维开关。 */
    mode?: "scene" | "ide";
    /** `workbench.scenes` 排序后的场景列表；宽够全部平铺，不够整收下拉。 */
    scenes?: ReadonlyArray<TitleBarSceneItem>;
    /** 当前激活的场景 id。 */
    activeSceneId?: string;
    /** 当前场景在右侧的动作（`titlebarActions`），外壳算好按下态、计数与可用性。 */
    sceneActions?: ReadonlyArray<ShownSceneAction>;
    /** 此刻生效的明暗：明暗按钮画相反的那一个；不给时 IDE 模式不画它。 */
    appearance?: "light" | "dark";
    /** 设置窗口此刻开着没有；开关它的命令不在目录里时为 null 或不给，不画齿轮，应用菜单里也没有“软件设置”。 */
    settings?: {open: boolean; shortcut?: string | null} | null;
    /** 账号头像组件（`workbench.account`）；传入时画在标题栏最右端（场景模式与 IDE 活动栏隐藏时由宿主传入，活动栏可见时不传）。 */
    account?: Component | null;
    /** 是否有其它 Bot 正在等你处理：顶栏右端亮一枚安静的状态点，不写 Bot 名，点它发 `focus-waiting-bot`。 */
    botWaiting?: boolean;
};
type Emits = {
    run: [command: string, args: Readonly<Record<string, unknown>>];
    search: [];
    "toggle-part": [part: "sidebar" | "panel" | "auxiliarybar"];
    "open-book": [];
    "open-project": [];
    "run-item": [itemId: string];
    "back-to-shelf": [];
    "select-scene": [sceneId: string];
    "set-mode": [mode: "scene" | "ide"];
    "run-scene-action": [actionId: string];
    "set-appearance": [appearance: "light" | "dark"];
    "toggle-settings": [];
    "focus-waiting-bot": [];
};
```

## 隐藏通道理由

- `env:global`：Alt 与 F10 在窗口上监听：快捷键要在焦点在编辑器、侧栏等任何地方时都生效；`focusin` 在文档上监听：菜单用指针点开时，打开前的焦点已经不在 `activeElement` 上，只能事先记下。组件卸载时都摘下。
- `env:portal`：菜单与下拉经 nb-ui 的 Portal 渲染。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，搜索、布局按钮、菜单入口、书名等界面文字都在本插件的目录（命名空间 `nbook.workbench`，`../../locales/`）；语言随端口响应式切换，组件没有语言属性。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件目录的宿主引擎端口。
