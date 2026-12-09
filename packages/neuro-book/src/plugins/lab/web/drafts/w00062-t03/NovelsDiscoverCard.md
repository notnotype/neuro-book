---
标签: []
验证入口: NovelsDiscover
---

# NovelsDiscoverCard

发现页双列/单列书目条目（本轮视觉重心）。采用去四边白框的开放式出版社书目版式：仅保留底部发丝分隔线，2:3 护封立在桌面底色上，右侧为与护封精确等高的五轨著录区；状态与创作标注右对齐落在同一条固定纵线上，篇幅与更新时间按定宽列对齐。内建与实卡完全同构等高的 `skeleton` 分支。

## 布局

- 桌面：书封 `100×150px` + `18px` 间距 + 定高 `150px` 五轨正文（轨 1 书名 | `72px` 状态列 `24px`；轨 2 作者 | `72px` 创作标注列 `20px`；轨 3 两行简介 `40px`；轨 4 字数/章数/更新时间 `18px`；轨 5 标签行 `24px`）。
- `390×844`（`@container ns-shell (max-width: 720px)`）：书封 `88×132px` + `14px` 间距 + 定高 `132px` 五轨正文（`22 / 18 / 36 / 16 / 24px`）。
- 桌面最多显示 3 个标签，窄屏最多显示 2 个，超出部分以静态 `+N` 文本收起；无标签作品仍保留 `24px` 底部轨道高度，保证同网卡片严格等高。标签行不声明 `overflow: hidden`，避免裁切按钮外扩焦点光环。

## 交互

- 整条通过绝对定位的语义 `<a>` 覆层触发 `open-work(workId)`，标签按钮作为兄弟层（`z-index: 2`）复用 nb-ui `Button size="xs"` 触发 `select-tag(tag)`，不存在交互控件嵌套。
- 当前已激活的标签切换为 `variant="accent"` 并声明 `aria-pressed="true"`；再次点击由父组件取消该标签筛选。
- 搜索态通过纯函数将命中片段拆分为 `<mark>`，不使用 `v-html`。

## 数据

```ts
type NovelsDiscoverCardProps = {
    /** 作品摘要；`skeleton` 为 false 时必填。 */
    readonly work?: DiscoverWork;
    /** 是否渲染与真实条目等高的骨架占位；默认 false。 */
    readonly skeleton?: boolean;
    /** 当前搜索词；非空时温和标亮书名、作者与简介中的命中片段。 */
    readonly highlightQuery?: string;
    /** 当前选中的标签名；用于标出激活态标签按钮。 */
    readonly activeTag?: string;
    /** 是否按窄屏上限（最多 2 个）裁剪可见标签数量；默认 false。 */
    readonly compact?: boolean;
    /** 是否为本轮筛选刷新或“加载更多”追加条目播放入场过渡；首次静态挂载应为 false。 */
    readonly animateEnter?: boolean;
    /** 本批次内的序号，用于派生轻量级联入场延迟。 */
    readonly enterIndex?: number;
};

type NovelsDiscoverCardEmits = {
    (event: "open-work", workId: string): void;
    (event: "select-tag", tag: string): void;
};
```

无 slots、无 expose；未声明 attrs 透传至根节点 `<article>`。

## 状态

- 默认：透明落桌底，底部 1px `--page-rule` 发丝线；连载中以 `--text-muted` 纯文字呈现，已完结 / 暂停前置语义微圆点。
- 悬停：背景伪元素仅以 `opacity` 淡入半透明 `--page-surface`（`--motion-fast` / `--ease-layout`），不移动、不变高、不换粗边。
- 骨架态：复用完全相同的外框、护封占位与五轨定高容器，输出 `aria-hidden="true"`。
- 追加/刷新入场：`animateEnter` 为 true 时播放 `opacity` 与 `8px` 纵向 `transform` 入场（`--motion-move` / `--ease-layout`）；`prefers-reduced-motion: reduce` 下取消动画。

## 不支持

不提供卡片内联收藏、移除、展开全文或作者主页独立跳转。
