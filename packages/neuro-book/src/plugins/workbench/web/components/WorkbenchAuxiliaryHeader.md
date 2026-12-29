---
标签: [state:local]
别名: ["右栏顶头", "右栏的顶头"]
---

# WorkbenchAuxiliaryHeader

IDE 布局右栏卡片顶上的一行（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 50 的“右栏的顶头”）：当前对话、本章剧情、钉着的视图、“更多”，右端是视图自己的动作。场景里的右栏不用它，Agent 景用右轨（[`WorkbenchToolStrip`](WorkbenchToolStrip.md)）。条目从哪来、点了切到哪、菜单里有什么都由宿主定；哪些露着、哪些收进“更多”由 [`auxiliary-header.ts`](../auxiliary-header.ts) 算。

## 布局

占满入口条叶（48px 高的一行），左右内边距 10px，底边一条两端缩进的分隔线。

- **各格**：高 32px，格与格隔 3px。选中的单独浮起（底色、1px 描边与浅投影），没有底槽。当前对话是 22px 的头像加名字，最宽 148px；“更多”只有图标与展开标记，写着当前视图的名字时最宽 126px，挤的时候只让它缩。
- **不挪位**：名字按加粗后的宽预先留好（`data-label` 的占位），件数挂在头像角上、提醒点挂在图标角上，都不占这一行的宽，所以切换与件数变化不推动旁边的格。
- **宽度**：量的是根的布局宽。窄于 336px 换短名（`shortLabel`）、收起钉着的（`data-narrow`）；窄于 288px 只画图标（`data-compact`），名字进悬停提示。右栏收起的过渡里宽是 0，照上一次的宽画。
- **钉着的放得下几个**：一行看不见的量尺量出各格的宽，扣掉只剩图标的“更多”与右端两枚按钮之后从前往后放。钉着的露出来之后剩不下“更多”最宽时的 126px 与右端 64px 时是紧凑画法：“更多”只画图标（当前视图在里面时画它的图标，名字在提示里），不另给“回到对话”。两个判断都只看宽度、不看此刻是哪个视图，切换时各格不动。

## 交互

- 点没选中的格发 `select`；点选中的当前对话开合名单浮层（`roster` 为真时，发 `update:roster-open`）；点“更多”开合 [`WorkbenchViewsMenu`](WorkbenchViewsMenu.md)。两个浮层同时只开一个，拿起拖动时都收。
- 当前视图收在“更多”里时，“更多”这一格写它的名字、带它的入口标记，拖动与右键就是那个视图的；右端多一枚“回到对话”。
- 右键与菜单键发 `context-menu`，坐标是视口坐标（菜单键时在这一格下面）。
- 左右方向键、Home、End 在各格之间走，每一格仍是一个 Tab 停靠；按下鼠标不抢焦点。读屏是一组带 `aria-pressed` 的按钮，件数进可访问名称。
- 拖动标记与 [`WorkbenchRegionStrip`](WorkbenchRegionStrip.md) 相同，落点由宿主的拖动会话判。

## 数据

```ts
interface AuxiliaryHeaderEntry extends RegionStripEntry {
    readonly role: "bot" | "plot" | "tool";
    /** 窄栏里的短名；没有就照旧写 `label`。 */
    readonly shortLabel?: string;
    /** 头像地址，代替图标；加载不出来时画图标。 */
    readonly avatar: string | null;
    /** “更多”里的第二行。 */
    readonly detail: string | null;
    /** 几件事等用户处理。 */
    readonly waiting: number;
    /** 第三方插件贡献的。 */
    readonly external: boolean;
    readonly pinned: boolean;
}

defineProps<{
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {…};
    /** 对话的名单能不能开；不能时点当前对话不做什么，也不画箭头。 */
    roster?: boolean;
    rosterOpen?: boolean;
    /** 一行的搬家菜单开着：点它不关“更多”。 */
    menuOpen?: boolean;
    dragHint?: string;
    placeholder?: string | null;
    highlighted?: string | null;
}>();

defineEmits<{
    (event: "select", id: string): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
    (event: "pin", id: string, on: boolean): void;
    (event: "update:roster-open", open: boolean): void;
    /** 名单浮层里给视图的几个位置，挂上时交出，淡出拆掉后是 null。 */
    (event: "roster-elements", elements: RosterElements | null): void;
}>();
```

默认插槽是并进这一行的头（[`WorkbenchPanelHead`](WorkbenchPanelHead.md) 的 `bar`）。

标记：根 `data-region-strip="auxiliarybar"`、`data-auxiliary-header`；各格 `data-auxiliary-tab`、`data-auxiliary-role`、`data-region-entry`、`data-tool-entry`、`data-tool-view`，外面一层 `data-entry-frame`；件数 `data-auxiliary-waiting`；“更多” `data-auxiliary-more`、提醒点 `data-auxiliary-more-waiting`；回到对话 `data-auxiliary-back`；名单浮层 `data-auxiliary-roster`。

## 状态

“更多”开没开、量出来的宽。选中的底色与投影用 `--motion-fast` 过渡，展开标记用 `--motion-move` 转半圈；位置与宽度没有过渡，拖动换位除外。

## 不支持

- 名单里画什么：消息视图自己画，经 `roster-elements` 送进来。
