---
标签: [state:inject]
别名: ["场景顶栏", "Scene Bar"]
---

# WorkbenchSceneBar

场景模式的顶栏内容（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46 的“顶栏”与“顶栏让位”）：三段并排的单行，直接放进 [`WorkbenchTitleBar`](WorkbenchTitleBar.md) 的三栏网格里，没有自己的根元素。只画收到的场景与前置条目，只发事件；命令、场景 store 与菜单会话都在外面。各场景原本摆在顶栏右上角的场景动作已迁至各自主画布头栏最右端（[`SceneActionStrip`](../../../../ui/menus/SceneActionStrip.md)）。

## 布局

- 左段：最前是 ☰（28px 图标按钮，应用菜单），接着是书名按钮（[`TitlebarBookButton`](TitlebarBookButton.md)，没有打开作品时换成“打开项目…”），再是 `leading` 条目（如固定看着的故事线“在看「回溯以后」”：图标、文字，声明了 `dismisses` 时末尾一个 ×；`state` 为 `warning` 时是淡淡一层提醒色）。侧栏开关不在这里，在左岛头右端与收起后的主区左上角。
- 中段：使用无底槽浮纸 [`ViewSwitch`](../../../../../../../packages/nb-ui/src/components/controls/ViewSwitch.md)（`size="sm"`，单格高 `28px`、圆角 `--radius-button-md` 即 `8px`，图标 `13px`，粗体预留宽 `.nb-ui-bold-stable`，切换零挪位）。宽够（`≥ 1020px` 时 6 景含扮演及放得下的插件自定义场景）全部平铺展开，绝不再只藏 1 个场景进“更多”；宽度不足以全部放下时，整排场景收敛为单个「当前场景 ▾」下拉选择器（最小宽 `96px`，防切换场景名时居中跳动）。
- 右段：与 IDE 模式顶栏右端完全统一，依次为无底槽浮纸 `ViewSwitch`「场景 / IDE」（`28px` 高、`8px` 圆角；窄屏 `< 720px` 收为单枚 `IDE` 按钮）、轻分隔（`narrow` 档省略）、明暗按钮（28×28）、设置齿轮（28×28，带 `aria-pressed` 与 `nbTarget('workbench.titlebar', 'settings')`）与账号头像（`placement="titlebar"`，28×28 圆形，向下右对齐展开）；有其它 Bot 等你处理时于模式切换左侧亮一枚 8px `--status-warning` 静态圆点加细分隔线（不写 Bot 名，点它发 `focus-waiting-bot`）。场景动作不再出现在顶栏；全场景来回切换时，顶栏左/中/右三段保持 `0px` 位移，场景模式与 IDE 模式切换时右段稳固对齐。
- 分档与平铺判定写在 `titlebar/scene-bar.ts` 的 `sceneBarTier` 与 `scenesFitInline`，左段根上带 `data-scene-tier`。传给它的宽先扣掉桌面窗口按钮的宽：中段居中，一边被占，两边都少这么多。`wide`（≥ 1240）与 `medium`（1020–1239）6 景全展；`compact`（720–1019）场景条整收为「当前场景 ▾」下拉、作品名与前置条目保留；`narrow`（< 720）书名只留小书、前置条目收进 ☰、模式切换收为单枚 `IDE` 按钮，右端仍保留明暗、设置与头像。
- 过渡只列颜色、阴影与箭头的旋转，减弱动效时都不过渡。浮纸切换的动效归 `ViewSwitch`。

## 交互

- 选当前场景、选“场景”都不发事件。
- 应用菜单由外面给（`menuItems`，四组菜单加软件设置）；最窄档收进去的前置条目排在最前，id 带 `ITEM_PREFIX`，外面按前缀分派。
- 点书名发 `open-book`，不出菜单；没有打开作品时发 `open-project`。
- ☰ 带 `data-titlebar-menu-entry`：Alt、F10 聚焦它。

## 数据

```ts
type Props = {
    /** 标题栏此刻的宽；0 是还没量到，按宽屏画。 */
    width: number;
    project: string | null;
    /** 书的颜色与书籍信息窗口的状态；没有贡献或还没读到时不给。 */
    book?: TitlebarBook | null;
    scenes: ReadonlyArray<{id: string; title: string; icon: string; description?: string}>;
    activeSceneId: string | undefined;
    /** `workbench.titlebar-items` 里 `alignment: "left"` 的。 */
    leading: ReadonlyArray<StripEntry>;
    /** 是否有其它 Bot 正在等你处理：为真时在右段亮一枚安静的状态点。 */
    botWaiting?: boolean;
    /** 此刻生效的明暗：明暗按钮画相反的那一个；不给时不画。 */
    appearance?: "light" | "dark";
    /** 设置窗口此刻开着没有；开关它的命令不在目录里时为 null 或不给，不画齿轮。 */
    settings?: {open: boolean; shortcut?: string | null} | null;
    /** 账号头像组件（`workbench.account`）；账户插件未启用或加载失败时为 null，不画头像。 */
    account?: Component | null;
    menuItems: DropdownMenuItemData[];
};
type Emits = {
    "select-menu": [id: string];
    "menu-open": [open: boolean];
    "open-book": [];
    "open-project": [];
    "select-scene": [sceneId: string];
    "set-mode": [mode: "scene" | "ide"];
    "set-appearance": [appearance: "light" | "dark"];
    "toggle-settings": [];
    "run-item": [itemId: string];
    "focus-waiting-bot": [];
};
```

## 隐藏通道理由

- `state:inject`：经 `useWorkbenchText()` 取宿主注入的翻译端口，与 `WorkbenchTitleBar` 相同。
