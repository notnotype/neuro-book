---
标签: [state:local, state:inject, env:global, env:timer]
验证入口: BookInfoDialog
---

# BookInfoPanel

书籍信息窗口的里面：左栏 224px 是书、目录与两个出口，右边是 52px 的标题区、眼前这一页、56px 的操作栏与护栏。窗口自己只画“书籍信息”“作品文件”两页，其余的由各插件经 `projects.book-pages` 交进来（`../../shared/book-pages.ts`），组件只收一个 `host`。窄于 520px（手机）时左栏改成顶上一条横着滚的目录。

## 状态

- 目录：选中块滑到新的一项（`useActiveSlide`），悬停块跟着指针（`useHoverSlide`）；换页时内容从选中块去的那一侧挪进来，进出二级页左右挪（`playContentEnter`）。
- 还做不了的“用模板开新书”照样列出，点不动，悬停与读屏给出原因。
- 分区第一次显示时才加载；加载失败写在原处，能重试。
- 操作栏由页面用 `<Teleport>` 画进去，空着时不占高。
- 护栏从底下滑出，盖在操作栏上：继续编辑、放弃、保存；存不了的改动只有前两个。护栏在时，页面里标了 `data-book-page-actions` 的操作行变淡。

## 隐藏通道理由

- `state:inject`：经 `useProjectsText()` 取宿主注入的翻译端口，文字在 `nbook.projects` 的 `bookInfo.*`。
- `state:local`：加载好的分区组件、“已保存”此刻显示着没有。
- `env:timer`：“已保存”1.6 秒后收起。
- `env:global`：打开动画按选择器找标题栏的书名，读 `prefers-reduced-motion`。
