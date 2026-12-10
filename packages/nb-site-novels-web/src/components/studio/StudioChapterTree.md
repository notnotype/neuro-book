---
标签: [state:local, state:inject, env:responsive]
---

# StudioChapterTree

作者工作台的章节目录：桌面常驻在左侧（`mode="sidebar"`），窄窗与手机放进抽屉（`mode="drawer"`，行高 44 像素）。只画状态、发事件。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26e 与 26f。

## 布局

- 按卷折叠（`Collapsible`），卷标题带章数；无卷的章节归在“未分卷”。
- 当前章是一张浮在页面底色上的纸卡；可见的状态标记只有两种：未发布过（空心圈）与发布后有未发布改动（琥珀点），已发布且无改动的留白。三种状态都写在章行的 `data-chapter-mark`（`draft`、`modified`、`published`）与读屏文字里。
- 章字数在侧栏只对悬停、聚焦或当前章显示；抽屉里常显（淡色）。
- 侧栏顶部是“新建章节”“导入”，抽屉的这两个按钮在抽屉底部（页面给）；侧栏底部是“目录管理”。

## 交互

- 点章节发出 `select`；点当前章不重载（页面判断）。卷的开合发出 `toggle-volume`，展开状态由页面持有，`expandedVolumes`（卷键到是否展开）传入；没有记录的卷视为展开，只有值为 `false` 才收起。

## 数据

```ts
type StudioChapterTreeProps = {
    volumes: readonly StudioTreeVolume[]; activeChapterId: string | null; activeWordCount: number | null;
    activeModified: boolean; totalChapters: number; readonly: boolean; mode: "sidebar" | "drawer";
    expandedVolumes: Readonly<Record<string, boolean>>;
};
```

挂的 `data-*`：`data-studio-tree`、`data-studio-tree-scroll`、`data-studio-volume`（值是卷键，带 `aria-expanded`）、`data-studio-chapter`（值是章 id，当前章 `aria-current="true"`，类名 `tree-chapter--active`，`data-chapter-mark`）、`data-studio-new-chapter`、`data-studio-import-chapter`、`data-studio-manage-toc`。

## 隐藏通道理由

- `state:local`：悬停与聚焦的显示由样式承担，没有自己的状态；列表滚动位置由浏览器保留。
- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:responsive`：两种宿主（侧栏、抽屉）由 `mode` 决定，行高与字数的显隐随之变。
