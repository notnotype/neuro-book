---
标签: [state:local, state:inject, env:portal]
---

# DiscoverFilters

首页与搜索页的“筛选”入口：排序、连载状态与创作标注收在一个按钮后面，按钮上带非默认项的个数。桌面是锚在按钮下方的浮层，手机是底部抽屉，两个容器装同一份内容。

## 布局

- 入口按钮：筛选图标、“筛选”、个数徽标（非默认项为 0 时不出）与随开合翻转的箭头。有非默认项或展开时是 `secondary`，否则 `subtle`。
- 内容：排序为轻量下拉 `Select`（`sm`、占满宽度，三项）；连载状态（全部加四项）与创作标注（全部加三项）为无底槽等宽独立选块 `ChoiceGroup`（`sm`、占满宽度），组名在控件上方。连载状态五项等宽排开，“暂停更新”在 390 窄屏抽屉里放不下，选块里写短名“暂停”，摘要行的条件芯片仍写全名。
- 桌面浮层底部：分隔线与右对齐的“重置”（已是默认时停用，悬停说明“当前为默认筛选”）。手机抽屉：带拖动手柄，页脚并排“重置”与“查看 N 部”（收起抽屉）。

## 交互

- 点按钮开合；点外面或 Escape 收起并按 nb-ui 的浮层合同归还焦点。
- 切换任一项立即发出对应的 `update:*`，页面随即重取，不必为连选几项反复开合。
- “重置”只复位这三项，不碰地址里的搜索词与标签。

## 数据

```ts
type DiscoverFiltersProps = {
    sort: DiscoverSort;
    /** null 是“全部”。 */
    serialStatus: SerialStatus | null;
    aiDisclosure: AiDisclosure | null;
    /** 三项里偏离默认的个数，写在按钮上。 */
    activeCount: number;
    /** 当前匹配的作品总数，抽屉页脚用。 */
    total: number;
    /** 窄屏用抽屉，否则用浮层。 */
    compact: boolean;
};

type DiscoverFiltersEmits = {
    (event: "update:sort", value: DiscoverSort): void;
    (event: "update:serialStatus", value: SerialStatus | null): void;
    (event: "update:aiDisclosure", value: AiDisclosure | null): void;
    (event: "reset"): void;
};
```

无 slots、无 expose、不透传 attrs（根随 `compact` 是浮层或抽屉）。开合状态自己持有。钩子：按钮 `data-discover-filter-trigger`、个数 `data-discover-filter-count`、内容根 `data-discover-filter-panel`、排序下拉触发器 `data-discover-sort`（选项带 `data-value`）、筛选选块 `data-testid="discover-{serial|ai}-值"`（“全部”的值是 `__all__`）、重置 `data-discover-filter-reset`、抽屉的收起按钮 `data-discover-filter-done`。

## 状态

- 展开、收起：浮层与抽屉用 nb-ui 自己的进出场；箭头只动 `transform`（`--motion-move`、`--ease-layout`），减弱动效下不过渡。
- 容器在窄屏断点上切换（浮层与抽屉互换）时，已打开的那个随组件替换而关闭。

## 不支持

不放关键词输入（顶栏是唯一的搜索框），也不管标签（标签筛选由书目里的标签与条件芯片操作）。

## 隐藏通道理由

- `state:inject`：经 `useNovelsText()` 取界面文案；`Popover`、`Drawer` 与 `Tooltip` 自己读 nb-ui 的翻译端口。
- `env:portal`：浮层与抽屉内容由 nb-ui 渲染到 `body`（或宿主给的目标）下；目标不存在时按 nb-ui 的回退。
