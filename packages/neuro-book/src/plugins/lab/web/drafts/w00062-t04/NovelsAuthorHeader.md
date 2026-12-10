---
标签: []
验证入口: NovelsAuthorPage
---

# NovelsAuthorHeader

作者公开主页的出版扉首式页头。不设头像、背景横幅、关注按钮或外框白盒，直接落在桌面底色 `--bg-main` 上，以大字宋体笔名 `<h1>` 作为全页唯一视觉重心，辅以作者简介与三项静默出版著录（公开作品数、总字数、最近更新时间）。

## 布局

- 宽屏（`@container ns-shell` `> 720px`）：采用左文右录双栏网格（`minmax(0, 1fr) 220px`，列距 `48px`，行距 `12px`，`min-height: 126px`），显式划分 `name / action / bio / meta` 四个网格区域。
  - 左上 `name`：`<h1>` 笔名（`--font-display`，`32px / 40px`，字重 `--weight-medium`，字距归零，`select-text`）。
  - 右上 `action`：定高 `40px`、右对齐的“编辑主页”操作槽，始终保留占位尺寸。
  - 左下 `bio`：作者简介（`--font-display`，`--text-sm` / `24px`，行宽上限 `34em`，`select-text`）。为空时不渲染占位文字；由于右列 `meta`（三行 `22px` + 两道 `4px` 行距，共 `74px`）与 `action` 共同锁定最小高度 `126px`，0 至 3 行简介的页头高度恒等（差值 `0px`），且右列著录纵坐标不变；接近 160 字上限超过 3 行时自然向下延展，完整呈现简介。
  - 右下 `meta`：`<dl>` 定义列表，左标签（`--text-xs`、`--text-muted`）、右数值（`--text-sm`、`--weight-medium`、`--page-ink`、`tabular-nums`），无竖线框与中点拼接。
- 窄屏（`@container ns-shell (max-width: 720px)`）：收拢为单列语义流，`name`（`26px / 34px`）与 `action`（定高 `34px`）同行，随后为 `bio`（`--text-sm` / `22px`），底部为三列等宽 `meta`（`repeat(3, minmax(0, 1fr))`）。无简介时为避免在 390px 首屏夹出空白断层，自然收起 `bio` 轨。
- 骨架态复用完全相同的网格轨道与高度（窄屏骨架对应最常见的两行简介高度），输出 `aria-hidden="true"`。

## 交互

- 仅当 `canEdit` 为 `true`（作者本人查看）时显现“编辑主页”按钮（nb-ui `Button variant="secondary" size="sm" icon-class="i-lucide-pen-line"`），点击触发 `edit` 事件。
- 访客态下按钮所在容器保持原几何占位，但挂 `inert` 与 `aria-hidden="true"`，不可点击、不进入 Tab 序列，也不会向读屏器暴露停用或隐藏控件。

## 数据

```ts
type NovelsAuthorHeaderProps = {
    /** 已聚合的作者公开主页信息；`skeleton` 为 false 时必填。 */
    readonly author?: AuthorPage;
    /** 是否显示“编辑主页”入口（仅作者本人查看时为 true）；默认 false。 */
    readonly canEdit?: boolean;
    /** 是否渲染与真实扉首等高的骨架占位；默认 false。 */
    readonly skeleton?: boolean;
    /** 是否播放入场动画；默认 false。 */
    readonly animateEnter?: boolean;
};

type NovelsAuthorHeaderEmits = {
    /** 点击“编辑主页”时触发，由宿主跳转到 `/me/settings`。 */
    (event: "edit"): void;
};
```

无 slots、无 expose；未声明 attrs 透传至根节点 `<header>`。

## 状态

- 访客态 ↔ 作者本人态：`.na-header__action-slot` 仅过渡 `opacity`（`--motion-fast` / `--ease-layout`）与延迟切换的 `visibility`，可随时折返，桌面与手机均不推动周围文字与下方列表。
- 有简介 ↔ 无简介：`<Transition name="na-bio-fade">` 对简介文本做纯 `opacity` 淡入淡出（入场 `--motion-base` / `--ease-layout`，退场 `--motion-fast` / `--ease-dialog-leave`）；桌面 0–3 行内页头高度保持不变，窄屏在无简介时收起该轨以避免空洞。
- 扉首进入：`animateEnter` 为 `true` 时播放 `opacity: 0 → 1` 与 `transform: translateY(6px) → 0`（`--motion-move` / `--ease-layout`）。
- 减弱动效（`prefers-reduced-motion: reduce`）：入场切换为纯 `opacity` 关键帧（`--motion-base`，`transform: none`），操作槽与简介淡入淡出保留。

## 不支持

不渲染头像、背景封面图、`@username` 徽标、关注按钮、粉丝数或行内资料编辑表单。
