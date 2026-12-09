---
标签: [state:local, env:timer]
标题: 小说站首页与搜索页原型（第 1 轮）
别名: ["小说站发现页", "公开书库", "NovelsDiscover"]
---

# NovelsDiscover

`w00062 t03` 第 1 轮可交互原型，承载 `novels.neurobook.net` 的首页（`/`）、搜索结果页（`/search?q=`）与标签筛选页（`/?tag=`）。页面复用 `w00062-t01` 站点外壳（去掉“分类”空入口，仅保留有效导航），由 `model.ts` 纯函数与 `samples.ts` 26 部对齐 `WorkSummary` 的样本驱动。

## 布局

- 外层声明 `container-name: ns-shell; container-type: inline-size;`，内层纵向承接粘性顶栏、单一滚动内容区（`scrollbar-gutter: stable`）、单行页脚与窄屏底部标签栏（`<= 720px`）。
- 内容列上限 `1160px` 居中，桌面左右留白 `24px`，窄屏 `16px`。
- 首页首屏顶部在存在本地阅读记录时渲染固定高度的 `NovelsDiscoverResume`（桌面 `100px`、窄屏 `136px`）；无记录访客进入首页时该槽位不挂载，顶部直接从“最近更新”开始。
- 区段标题行高 `34px`（左 `<h1>` 宋体标题，右统一 `NovelsDiscoverFilters` 触发按钮）；其下为定高 `36px` 的摘要与活跃条件行（已选标签、状态、标注与非默认排序芯片可逐个移除，最右提供“清除筛选”），条件增减不推高下方列表。
- 书目网格在宽屏为双列（列距 `44px`），`<= 720px` 收为单列；底部为定高 `64px` 分页行（“加载更多”或“已显示全部 N 部”尾注）。

## 交互

- 顶栏唯一搜索框提交后进入搜索上下文，同步显示 `找到 N 部作品 · 搜索“词”` 与温和 `<mark>` 命中高亮；页内不放第二个搜索框。
- 在空结果页点击“修改搜索词”聚焦并选中桌面顶栏搜索框，或唤起窄屏顶栏覆盖搜索条。
- 点击书目卡标签进入 `?tag=` 视图，再次点击同一激活标签取消；点击摘要行任意条件芯片单独移除该项；点击“清除筛选”清空全部搜索词、标签、状态、标注并恢复默认排序。
- 点击“继续阅读”或“其余 N 部”中的条目发出 `navigate`（`kind: "reader"`）；点击书目卡发出 `navigate`（`kind: "work"`）；点击移除清除该条记录并支持即时撤销，移除最后一条时在当前首页停留期保持原等高槽位显示撤销回执，离开首页或重新进入后槽位自动卸载。

## 数据

```ts
type NovelsDiscoverProps = {
    /** 初始搜索词；默认 ""。 */
    readonly initialQuery?: string;
    /** 初始标签；默认 ""。 */
    readonly initialTag?: string;
    /** 初始连载状态筛选；默认 null。 */
    readonly initialSerialStatus?: SerialStatus | null;
    /** 初始创作标注筛选；默认 null。 */
    readonly initialAiDisclosure?: AiDisclosure | null;
    /** 初始排序；默认 "updated"。 */
    readonly initialSort?: DiscoverSort;
    /** 初始筛选面板是否展开；默认 false。 */
    readonly initialFiltersOpen?: boolean;
    /** 初始继续阅读演示模式；默认 "multi"。 */
    readonly initialResumeMode?: ResumeViewMode;
    /** 初始页面状态；默认 "ready"。 */
    readonly initialViewState?: DiscoverViewState;
    /** 初始读者身份；默认 "user"。 */
    readonly initialRole?: DiscoverRole;
    /** 初始模拟请求延迟（毫秒）；默认 0。 */
    readonly initialLatencyMs?: DiscoverLatencyMs;
};

type NovelsDiscoverEmits = {
    (event: "navigate", target: DiscoverNavTarget): void;
};
```

无 slots；未声明 attrs 透传至根节点 `div`。`expose` 提供 `viewState`、`resumeMode`、`latencyMs`、`lastNavTarget`、`applyQuickSearch`、`setViewState`、`setResumeMode`、`clearAll`，供 `NovelsDiscoverFixture` 顶栏控制条驱动与读出最近跳转目标。

## 状态

- `ready`：展示双列/单列书目网格；若过滤结果为空则显示居中 `EmptyState`（无解释性长文，提供“清除筛选”与“修改搜索词”）。
- `loading`：标题行与摘要行保持原位，摘要文字播报 `正在加载…`，网格展示 6 张与实卡等高的骨架卡片（`aria-busy="true"`）。
- `error`：居中 `EmptyState`（`role="alert"`、危险色图标、标题“作品列表加载失败”与“重试”按钮）。
- `empty-catalog`：书库无公开作品时的居中 `EmptyState` 与“去写作”按钮。
- 过渡：四态切换使用 `<Transition mode="out-in">`（纯 `opacity`，入场 `--motion-base` / `--ease-layout`，退场 `--motion-fast` / `--ease-dialog-leave`）；筛选刷新与“加载更多”仅对刷新或新增批次的书目卡启用 `animateEnter`（首次静态挂载不播入场位移动画）。

## 不支持

不接入真实 `vue-router`、HTTP 接口或 `localStorage` 持久化；所有跳转经 `navigate` 事件与内部 `lastNavTarget` 记录模拟。

## 隐藏通道理由

- `env:timer`：仅在 Lab 控制条将模拟延迟切至 `400ms` 时用于延迟结算查询与“加载更多”，并在 `onBeforeUnmount` 与新请求发起时清理旧定时器。
