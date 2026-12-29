---
标签: [state:inject]
别名: ["场景顶栏", "Scene Bar"]
---

# WorkbenchSceneBar

场景模式的顶栏内容（[`ui/workbench-shell.md`](../../../../../../../docs/specs/ui/workbench-shell.md) 输出 46 的“顶栏”与“顶栏让位”）：三段并排的单行，直接放进 [`WorkbenchTitleBar`](WorkbenchTitleBar.md) 的三栏网格里，没有自己的根元素。只画收到的场景、动作与条目，只发事件；命令、场景 store 与菜单会话都在外面。

## 布局

- 左段：28px 的折展按钮，作品按钮（18px 的浅强调色线框书标、作品名、小箭头），再是 `leading` 条目画成的胶囊（6px 圆点加文字，`state` 为 `warning` 时换成提醒色）。没有左岛的场景里折展按钮留在原位、不可用，作品名不左右跳。
- 中段：nb-ui `SegmentedControl` 的浅槽加滑块，各段等宽、高 26px，图标 13px。选中的那一段用描边加重，不改字重：改字重会让段宽变化，换场景时整条左右抖。
- 右段：其它 Bot 等你处理的状态点（`botWaiting` 为真时亮一枚 8px `--status-warning` 静态圆点，不写 Bot 名，点它发 `focus-waiting-bot`）、场景动作（计数是数字徽标，提醒是 6px 圆点，两样都有时只画计数）、明暗按钮、设置按钮（给了 `settings` 时；设置窗口开着时画成按下）、小一号的“场景 | IDE”。最窄一档放不下设置按钮，由作品菜单里的“设置”代替，那一项任何宽度都有。
- 分档写在 `titlebar/scene-bar.ts` 的 `sceneBarTier`，左段根上带 `data-scene-tier`。传给它的宽先扣掉桌面窗口按钮的宽：中段居中，一边被占，两边都少这么多。分档用固定界线，不像 IDE 标题栏那样按实测宽度让位：三段的内容由场景声明，每个场景至多两枚动作，最长的一组在每档的下限都放得下。
- 过渡只列颜色、阴影与箭头的旋转，减弱动效时都不过渡。滑块的动效归 `SegmentedControl`。

## 交互

- 选当前场景、选“场景”都不发事件。
- 作品菜单由外面给（`menuItems`）；收进去的胶囊与动作排在最前，id 带 `ITEM_PREFIX`、`SCENE_ACTION_PREFIX`，外面按前缀分派。
- 作品按钮带 `data-titlebar-menu-entry`：Alt、F10 聚焦它。

## 数据

```ts
type Props = {
    /** 标题栏此刻的宽；0 是还没量到，按宽屏画。 */
    width: number;
    project: string | null;
    scenes: ReadonlyArray<{id: string; title: string; icon: string; description?: string}>;
    activeSceneId: string | undefined;
    /** 左岛的显隐；这个场景没有左岛时为 null。 */
    sidebar: {open: boolean; disabled: boolean} | null;
    actions: ReadonlyArray<ShownSceneAction>;
    /** `workbench.titlebar-items` 里 `alignment: "left"` 的。 */
    leading: ReadonlyArray<StripEntry>;
    appearance: "light" | "dark";
    /** 设置窗口此刻开着没有；没有打开它的命令时为 null，不画。 */
    settings: {open: boolean} | null;
    /** 是否有其它 Bot 正在等你处理：为真时在右段最前亮一枚安静的状态点。 */
    botWaiting?: boolean;
    menuItems: DropdownMenuItemData[];
};
type Emits = {
    "select-menu": [id: string];
    "menu-open": [open: boolean];
    "select-scene": [sceneId: string];
    "set-mode": [mode: "scene" | "ide"];
    "toggle-sidebar": [];
    "run-action": [actionId: string];
    "run-item": [itemId: string];
    "toggle-appearance": [];
    "toggle-settings": [];
    "focus-waiting-bot": [];
};
```

## 隐藏通道理由

- `state:inject`：经 `useWorkbenchText()` 取宿主注入的翻译端口，与 `WorkbenchTitleBar` 相同。
