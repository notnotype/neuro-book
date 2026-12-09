---
标签: []
验证入口: NovelsDiscover
---

# NovelsDiscoverResume

首页顶部的“继续阅读”单行纸笺，只展示最近读过的一部作品（不含阅读百分比或进度条），其余本地记录折叠进同条内的 `DropdownMenu`。外框高度固定，以保证“标题水合完成”“多条时移除后下一条接棒”“最后一条移除后切换撤销回执”“撤销恢复”四种切换对下方书目列表零垂直位移。

## 布局

- 桌面高度固定 `100px`：`48×72px` 护封缩略 + 伸缩信息列（宋体书名、章节行、距今多久）+ 右侧动作列（可选“撤销”、多条时的“其余 N 部”下拉、“继续阅读”主按钮、竖向分隔线与“移除”图标按钮）。
- `390×844`（`@container ns-shell (max-width: 720px)`）高度固定 `136px`：上排为 `44×66px` 护封、书名与章节/时间、右上角“移除”图标按钮；下排为“继续阅读”主按钮与可选“其余 N 部”下拉（无多余记录时主按钮铺满整行）。
- 书名与章节行单行省略，不撑高容器；距今时间使用 `tabular-nums`。

## 交互

- 点击“继续阅读”发出 `open-record`，携带当前最近阅读记录。
- 点击“其余 N 部”展开 `DropdownMenu`，选择任一项直接发出 `open-record`。
- 点击右上/最右“移除”图标按钮发出 `remove-record`，携带当前 `workId`；该按钮与主按钮分离放置避免误触。
- 移除后展示“撤销”按钮，点击发出 `undo-remove`；最后一条被移除时，当前会话在原等高槽位内展示可撤销回执（离开首页或刷新后由宿主决定不再挂载整条）。

## 数据

```ts
type NovelsDiscoverResumeProps = {
    /** 当前最近读过的一部作品；最后一条已移除时为 null。受控。 */
    readonly primaryRecord: ReadingRecord | null;
    /** 除最近一部外的其余本地记录，按最近阅读时间倒序。受控。 */
    readonly otherRecords: readonly ReadingRecord[];
    /** 最近一次被移除的记录，用于提供即时撤销。受控。 */
    readonly lastRemoved: ReadingRecord | null;
    /** 本地已同步检测到记录、但作品与章节标题尚在拉取中。默认 false。 */
    readonly hydrating?: boolean;
    /** 计算相对时间的参考时间戳（毫秒）。 */
    readonly nowMs?: number;
};

type NovelsDiscoverResumeEmits = {
    (event: "open-record", record: ReadingRecord): void;
    (event: "remove-record", workId: string): void;
    (event: "undo-remove"): void;
};
```

无 slots、无 expose；未声明 attrs 透传至根节点 `<section>`。

## 状态

- `hydrating`：渲染与真实条同构、同高的 `Skeleton` 占位，根节点输出 `role="status"`、`aria-live="polite"` 与 `aria-busy="true"` 及读屏文字。
- `active`：显示最近一部在读信息与操作区；仅有一部记录时不渲染“其余 N 部”按钮。
- `undo`：无剩余记录但 `lastRemoved` 非空时，在原等高纸笺中居中展示“已移除《书名》的阅读记录”与“撤销”按钮，播报区使用 `role="status"`。
- 状态过渡：三态及书目接棒切换使用 `<Transition mode="out-in">`，仅过渡 `opacity` 与 `4px` 纵向 `transform`（入场 `--motion-move` / `--ease-layout`，退场 `--motion-fast` / `--ease-dialog-leave`）；`prefers-reduced-motion: reduce` 下取消位移，仅保留淡入淡出。

## 不支持

- 不展示阅读进度条或百分比（本地 `ReadingPosition` 不含比例字段）。
- 不自行读写 `localStorage` 或拉取作品/章节标题接口。
