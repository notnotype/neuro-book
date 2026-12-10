---
标签: [state:inject]
---

# DiscoverCard

首页、搜索页与标签页里的一条书目：没有外框、只有底部发丝线的目录条目。封面与正文是定高轨道，同一个组件的骨架分支与真实条目等高，换内容、出标签都不推动下面的条目。

## 布局

- 桌面：封面 `100×150`，间距 18，右侧五条定高轨道。书名（24，右端是连载状态，状态为连载中时只有字、其余带语义圆点）、作者显示名（20，右端是创作标注，AI 参与的带图标）、两行简介（40）、字数与章数与更新日期（18）、标签行（24，最多三枚，多的写 `+N`）。`≤ 720px`：封面 `88×132`，轨道依次收为 22、18、36、16、24，标签最多两枚。
- 整条可点：书名里的链接用伪元素铺满条目，标签按钮叠在它上面，所以不会有按钮套链接；悬停时铺一层很轻的纸面，向外多出的部分落在版心边距里。
- 封面复用站点的 `WorkCover`（`size="card"`）。

## 交互

- 点书名或条目空白处进作品页（`RouterLink`）；Tab 先到这条链接，再到各标签。
- 点标签发出 `select-tag`；正在筛选的标签是按下状态（`aria-pressed`），它排在后面时也提到可见的几枚里。
- 搜索词在标题、作者显示名与简介里标亮（`<mark>`，由 `highlight.ts` 切段，不用 `v-html`）。副标题与用户名不在卡面上，也不在后端的搜索范围里，不标。

## 数据

```ts
type DiscoverCardProps = {
    /** 作品摘要；`skeleton` 为假时必给。 */
    work?: WorkSummary;
    /** 骨架：同一套定高轨道，`aria-hidden`；默认 false。 */
    skeleton?: boolean;
    /** 搜索词；默认空，不标亮。 */
    highlightQuery?: string;
    /** 当前的标签筛选；默认空。 */
    activeTag?: string;
    /** 窄屏：标签只留两枚；默认 false。 */
    compact?: boolean;
    /** 追加批次里的序号；有值才播入场，默认 null（不播）。 */
    enterIndex?: number | null;
};

type DiscoverCardEmits = {
    (event: "select-tag", tag: string): void;
};
```

无 slots、无 expose；未声明的 attrs 透传到根 `<article>`。根上带 `data-work-card="作品 id"`（骨架带 `data-discover-skeleton`）；标题、作者、简介三处带 `data-discover-field`。

## 状态

- 默认：透明落在页面底色上；悬停只改纸面的不透明度，不位移、不变高。
- 追加入场：`enterIndex` 有值时播不透明度与 8px 纵向位移（`--motion-move`、`--ease-layout`，按序号错开，最多错开五档）；减弱动效下只留淡入。首次出现与整批刷新不播：换页与阶段切换自己有淡入。
- 骨架：与真实条目同一套轨道，没有交互。

## 不支持

不提供收藏、移除、展开简介与作者主页入口。

## 隐藏通道理由

`state:inject`：经 `useNovelsText()` 取界面文案，经 `RouterLink` 读路由注入；链接目标由 `novelsPagePath.work` 生成，调用方不需要传。
