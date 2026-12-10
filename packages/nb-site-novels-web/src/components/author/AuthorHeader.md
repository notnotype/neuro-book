---
标签: [state:inject]
---

# AuthorHeader

作者公开主页 `/authors/<用户名>` 的页头：出版扉首式，不设头像、横幅、关注与粉丝数，直接落在页面底色上，以宋体大字笔名 `<h1>` 为全页重心，旁边是简介和三行著录（公开作品数、总字数、最近更新日期）。

## 布局

- 桌面：左文右录的四区网格（`minmax(0, 1fr) 220px`，列距 48），区名 `name / action / bio / meta`。左上笔名（32/40）；右上 40 高的“编辑主页”槽，右对齐；左下简介（`--text-sm`/24，行宽上限 34em）；右下 `<dl>` 著录，每行 22 高，左标签（`--text-xs`、`--text-muted`），右数值（`--text-sm`、`--weight-medium`、等宽数字）。页头至少 126 高：右列把它撑住，所以 0 到 3 行简介一样高，著录不上下挪；简介更长（至多 160 字）就向下延展。
- `≤ 720px`：单列。笔名（26/34）与编辑槽（34 高）同行，其后简介、三列并排的著录（每列标签叠在数值上方）。没有简介时简介轨是空的，笔名与著录之间不留白洞。
- 骨架：同一套网格轨道，`aria-hidden`，与真实页头同高（简介按两行算）。

## 交互

- `canEdit` 为真（作者本人在看）时右上显示“编辑主页”（`Button variant="secondary" size="sm"`，笔图标），点击发出 `edit`，由页面进 `/me/settings`。nb-ui 的 `Button` 不能渲染成链接，所以这里是按钮加路由跳转；它不是作者名链接那一类，不要求是真 `<a>`。
- `canEdit` 为假时槽位仍占着几何位置，但不可见、`inert`、`aria-hidden`：不可点、不进 Tab 序、读屏不读，身份变化不推动周围内容。

## 数据

```ts
type AuthorHeaderProps = {
    /** 作者公开主页的数据（`AuthorPageResponse`）；`skeleton` 为假时必给。 */
    author?: AuthorPageResponse;
    /** 作者本人在看；默认 false。 */
    canEdit?: boolean;
    /** 骨架；默认 false。 */
    skeleton?: boolean;
};

type AuthorHeaderEmits = {
    (event: "edit"): void;
};
```

无 slots、无 expose；未声明的 attrs 透传到根 `<header>`。根上带 `data-author-header`（骨架 `data-author-header-skeleton`）；笔名 `data-author-name`、简介 `data-author-bio`、著录 `data-author-stat="works|words|updated"`、编辑槽 `data-author-owner-slot`、编辑按钮 `data-author-edit`。`lastUpdatedAt` 为 null 时最近更新写“暂无”。

## 状态

- 访客态与本人态：编辑槽只过渡不透明度与延迟切换的 `visibility`（`--motion-fast`），可随时折返。
- 入场动画由页面给根加（`AuthorPage` 的 `.au__header`），本组件不自己播。

## 不支持

头像、背景封面、`@用户名` 徽标、关注按钮、粉丝数与行内资料编辑。

## 隐藏通道理由

`state:inject`：经 `useNovelsText()` 取界面文案。
