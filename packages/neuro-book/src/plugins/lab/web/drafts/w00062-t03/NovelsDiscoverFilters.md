---
标签: []
验证入口: NovelsDiscover
---

# NovelsDiscoverFilters

发现页统一的“筛选”入口，将排序、连载状态与创作标注三组互斥单营收进单个触发按钮；桌面（`compact = false`）以非模态 `Popover` 锚定在按钮右下方，窄屏（`compact = true`，`<= 720px`）以带拖动手柄的底部 `Drawer` 呈现，展开与收起均浮于文档流之上，不推动下方书目列表。

## 布局

- 触发按钮为 nb-ui `Button size="sm"`，含前置筛选图标、“筛选”标签、可选已选计数 `Badge`（仅当 `activeCount > 0` 时显示）与随开合旋转的 chevron 图标。
- 桌面 `Popover` 宽 `336px`（最大不超过视口可用宽），纵向排列三组 `SegmentedControl`（`variant="raised"`、`size="sm"`、`fullWidth`），组标题与控件间距 `6px`，组间距 `16px`；底部以 `Separator` 分隔右对齐的“重置”按钮。
- 窄屏底部 `Drawer` 使用相同三组 `SegmentedControl`，页脚并排“重置”与“查看 N 部作品”确认关闭按钮。

## 交互

- 点击触发按钮切换 `open`；点外部区域或按 `Escape` 关闭并按 nb-ui 浮层合同归还焦点。
- 切换排序、连载状态或创作标注时立即发出 `update:sort` / `update:serialStatus` / `update:aiDisclosure`，实时刷新书目与总数，无需为连续多选反复开合面板。
- 点击“重置”发出 `reset`，仅重置收进面板的三项（排序恢复“最近更新”，状态与标注恢复“全部”）；当前已为默认态时禁用，并通过外层 `Tooltip` 与 `aria-describedby` 说明原因。

## 数据

```ts
type NovelsDiscoverFiltersProps = {
    /** 当前排序方式；受控。 */
    readonly sort: DiscoverSort;
    /** 当前连载状态过滤；null 表示全部；受控。 */
    readonly serialStatus: SerialStatus | null;
    /** 当前创作标注过滤；null 表示全部；受控。 */
    readonly aiDisclosure: AiDisclosure | null;
    /** 面板内已偏离默认值的项数（0–3）；受控。 */
    readonly activeCount: number;
    /** 当前匹配作品总数；用于窄屏抽屉底部按钮文案。 */
    readonly total: number;
    /** 展开状态；受控。 */
    readonly open: boolean;
    /** 是否处于窄屏容器（<= 720px），决定使用 Drawer 还是 Popover；默认 false。 */
    readonly compact?: boolean;
};

type NovelsDiscoverFiltersEmits = {
    (event: "update:open", value: boolean): void;
    (event: "update:sort", value: DiscoverSort): void;
    (event: "update:serialStatus", value: SerialStatus | null): void;
    (event: "update:aiDisclosure", value: AiDisclosure | null): void;
    (event: "reset"): void;
};
```

无 slots、无 expose；根节点依 `compact` 切为 `Popover` 或 `Drawer`，不承诺透传 attrs。

## 状态

- 未选（`activeCount === 0`）：触发按钮用 `variant="subtle"`，不渲染计数徽标，“重置”按钮禁用。
- 已选（`activeCount > 0`）：触发按钮用 `variant="secondary"` 并显示柔光强调色计数 `Badge`，“重置”按钮可用。
- 展开 / 收起过渡：桌面 `Popover` 复用 nb-ui 原生 `.nb-ui-popover-motion`（`opacity` + `scale(0.96 → 1)`，`--motion-fast`）；窄屏 `Drawer` 复用 nb-ui 底部滑入滑出；触发按钮 chevron 通过 `transform: rotate(180deg)` 过渡（`--motion-move` / `--ease-layout`），`prefers-reduced-motion: reduce` 下取消旋转过渡。

## 不支持

不承载关键词搜索框与分类列表，也不直接管理标签筛选（`?tag=` 由书目卡与摘要行芯片直接操控）。
