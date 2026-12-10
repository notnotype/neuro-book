---
标签: []
验证入口: NovelsAuthorPage
---

# NovelsAuthorWorkCard

作者公开主页复用的书目条目（复制自 `w00062-t03/NovelsDiscoverCard.vue`，新增 `showAuthor` 与 `enterDirection` 属性）。保持发丝线分隔的开放式出版社书目版式，封面直接复用 `w00062-t03/NovelsDiscoverCover.vue`。

> 真实实现说明：落地到 `packages/nb-site-novels-web` 时不复制第二套卡片，直接为 `src/components/discover/DiscoverCard.vue` 增加同名 `showAuthor?: boolean`（默认 `true`）与方向控制即可。

## 布局

- 外框与 `NovelsDiscoverCard` 保持完全一致的定高尺寸：桌面护封 `100×150px`（含上下 `20px` 内边距与 `1px` 底线，总高 `191px`），`@container ns-shell (max-width: 720px)` 护封 `88×132px`（含上下 `16px` 内边距与 `1px` 底线，总高 `165px`）。
- `showAuthor` 为 `true` 时，渲染原五轨著录（书名/状态、作者/创作标注、两行简介、指标、标签）。
- `showAuthor` 为 `false`（作者公开主页用法）时，移除重复的作者名行，避免左空右悬；将创作标注（含对应 `i-lucide-*` 图标）归位到指标行固定最小宽列中，把释放的一行交给作品简介（固定三行：桌面 `60px` / `line-height: 20px`，窄屏 `54px` / `line-height: 18px`），卡片总高与护封依然严格齐平。
- 骨架分支按同样的 `showAuthor` 分支渲染四轨或五轨占位，与真实条目高度差为 `0px`。
- 桌面最多显示 3 个标签，窄屏最多显示 2 个，超出部分以静默 `+N` 文本收起；无标签作品仍保留 `24px` 底部轨道高度。

## 交互

- 整条通过绝对定位覆层 `<a>` 触发 `open-work(workId)`；标签按钮使用 nb-ui `Button size="xs"` 置于 `z-index: 2` 兄弟层触发 `select-tag(tag)`，不存在按钮或链接嵌套。
- 搜索词高亮使用纯文本分段 `<mark>`，不使用 `v-html`。

## 数据

```ts
type NovelsAuthorWorkCardProps = {
    /** 作品摘要；`skeleton` 为 false 时必填。 */
    readonly work?: DiscoverWork;
    /** 是否渲染与真实条目等高的骨架占位；默认 false。 */
    readonly skeleton?: boolean;
    /** 是否显示作者名行；作者公开主页传 false，默认 true。 */
    readonly showAuthor?: boolean;
    /** 当前搜索词；默认空串。 */
    readonly highlightQuery?: string;
    /** 当前激活标签；默认空串。 */
    readonly activeTag?: string;
    /** 是否按窄屏上限（最多 2 个）显示标签；默认 false。 */
    readonly compact?: boolean;
    /** 是否播放入场动画；默认 false。 */
    readonly animateEnter?: boolean;
    /** 本批次入场方向："up" 用于初始进入与加载更多追加，"left" / "right" 用于排序切换同向滑移；默认 "up"。 */
    readonly enterDirection?: "up" | "left" | "right";
    /** 批次内序号，派生轻阶梯延迟（封顶 5 步）；默认 0。 */
    readonly enterIndex?: number;
};

type NovelsAuthorWorkCardEmits = {
    (event: "open-work", workId: string): void;
    (event: "select-tag", tag: string): void;
};
```

无 slots、无 expose；未声明 attrs 透传至根节点 `<article>`。

## 状态

- 默认 → 悬停：伪元素 `::before` 仅过渡 `opacity`（`0 → 1`，`--motion-fast` / `--ease-layout`），铺一层半透明 `--page-surface`，不位移、不变高。
- 骨架态：输出 `aria-hidden="true"`，与真实卡片同高；阶段切换由外层 `<Transition>` 以 `opacity` 淡出淡入完成。
- 进入 / 排序重排 / 追加入场：`animateEnter` 为 `true` 时仅过渡 `opacity` 与 `transform`（`up` 为 `translateY(8px) → 0`，`left` 为 `translateX(6px) → 0`，`right` 为 `translateX(-6px) → 0`），时长 `--motion-move`、缓动 `--ease-layout`；排序切换不重播未变化外框，加载更多仅对新追加条目开启 `animateEnter`。
- 减弱动效（`prefers-reduced-motion: reduce`）：切换为纯 `opacity` 关键帧（`0 → 1`，`transform: none`），时长 `--motion-base`，保留入场反馈且零位移。

## 不支持

不提供卡片内作者链接、内联收藏、移除或展开全文。
