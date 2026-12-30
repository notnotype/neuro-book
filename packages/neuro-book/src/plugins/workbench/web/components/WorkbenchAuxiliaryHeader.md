---
标签: [state:local]
别名: ["右栏顶头", "右栏区域切换栏", "右栏的顶头"]
---

# WorkbenchAuxiliaryHeader

IDE 布局右栏在存在 **≥2 个有成员的容器** 时浮现的第一层区域切换栏（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 50 的“右栏的顶头”）：36px 紧凑轻薄工具面切换条，只显示容器/工具名称（如 `对话`、第二个视图名与超出的 `⋯`），**绝不把具体 Bot 人名或头像放进区域层混排**；当前活动视图自己的内容头（如 Bot 的 `星璃 ▾`、分区切换与动作）始终独立渲染在下方第二层 [`WorkbenchPanelHead`](WorkbenchPanelHead.md) 中。右栏只有 1 个容器时宿主自动隐藏本组件，将顶部空间 100% 交给该视图自己的单行顶头。场景模式不使用本组件。

## 布局

占满 36px 高的入口条叶，左右内边距 10px，消费工具面底色，底部不画硬分割线，与下方第二层视图头靠表面色阶自然过渡。

- **各格**：高 26px，圆角消费 `--radius-control`，格与格隔 3px。选中项只垫一层 `--text-main` 混出的淡底、字重加粗，不描边不投影，无灰底槽。行左右内边距 8px、格内 6px，第一格图标左缘与下一行 Bot 头像左缘对齐（14px）。右栏只有 2 个容器时直接排开两格、不画多余的 `⋯`；有 ≥3 个容器时前两席与钉选容器露在前面，其余收进末端 `⋯`。
- **零布局位移**：标签文字通过 `data-label` 伪元素按加粗字重（600）预留宽度，待处理提醒圆点绝对定位挂在 14px 图标右上角、不占流内宽度，切换容器或待处理数变化时相邻项严格 `0px` 挪位。
- **宽度自适应**：量根容器布局宽度。窄于 336px 时换短名（`shortLabel`）并收起额外钉选项（`data-narrow`）；窄于 264px 时只画图标（`data-compact`），全名进悬停提示与可访问名称。右栏收起过渡中宽度为 0 时保持收起前宽度判定。

## 交互

- 点未选中的格发 `select` 切换到对应容器；点 `⋯` 开合 [`WorkbenchViewsMenu`](WorkbenchViewsMenu.md)（支持搜索、钉到顶头、行尾菜单搬家）。拿起拖动时自动收起浮层。
- 当前激活的容器收在 `⋯` 里时，`⋯` 这一格显示该容器的图标与名称并携带其入口拖动标记，可直接拖拽或右键打开“移动到”菜单。
- 右键或菜单键发 `context-menu`，传递视口坐标（键盘触发时定位在该格左下方）。
- 左右方向键、`Home`、`End` 在各格之间移动焦点；按下鼠标不抢走输入焦点。读屏暴露带 `aria-pressed` 的按钮组，待处理件数写入 `aria-label`。
- 拖动标记与 [`WorkbenchRegionStrip`](WorkbenchRegionStrip.md) 一致，落点由宿主拖动会话统一判定。

## 数据

```ts
interface AuxiliaryHeaderEntry extends RegionStripEntry {
    readonly role: "chat" | "plot" | "tool";
    /** 窄栏里的短名；没有就写 `label`。 */
    readonly shortLabel?: string;
    /** “更多”菜单里的第二行状况摘要或插件 id。 */
    readonly detail: string | null;
    /** 几件事等用户处理。 */
    readonly waiting: number;
    /** 第三方插件贡献的容器。 */
    readonly external: boolean;
    readonly pinned: boolean;
}

defineProps<{
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {
        readonly group: string;
        readonly more: string;
        readonly moreCurrent: (name: string) => string;
        readonly moreWaiting: string;
        readonly waiting: (name: string, count: number) => string;
    } & InstanceType<typeof WorkbenchViewsMenu>["$props"]["labels"];
    /** 一行的搬家右键菜单开着：点它不关闭“更多”浮层。 */
    menuOpen?: boolean;
    dragHint?: string;
    placeholder?: string | null;
    highlighted?: string | null;
}>();

defineEmits<{
    (event: "select", id: string): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
    (event: "pin", id: string, on: boolean): void;
}>();
```

无插槽、无 expose；attrs 落在根 `div`。

标记：根 `data-region-strip="auxiliarybar"`、`data-auxiliary-header`；各格 `data-auxiliary-tab`、`data-auxiliary-role`、`data-region-entry`、`data-tool-entry`、`data-tool-view`，外框 `data-entry-frame`；提醒点 `data-auxiliary-waiting`；“更多”按钮 `data-auxiliary-more`、提醒点 `data-auxiliary-more-waiting`。

## 状态

持有“更多”浮层开合态与测得的容器宽度。选中态背景色、文字色与轻阴影使用 `--motion-fast` 与 `--ease-layout` 过渡，展开箭头旋转使用 `--motion-move` 与 `--ease-layout`；各格几何位置与宽度在状态切换时保持 `0px` 位移（仅拖动换位时经 FLIP 变换）。

## 不支持

- 不渲染具体 Bot 人名、头像或联系人名单浮层（Bot 头部与名单浮层归第二层对话视图自身的面板头承载）。
