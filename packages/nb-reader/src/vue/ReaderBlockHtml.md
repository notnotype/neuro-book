---
标签: []
别名: ["块 HTML", "方言块渲染", "Reader Block Html"]
---

# ReaderBlockHtml

把一个块的已净化 HTML 画成阅读器里的正文：段落、标题、引用、标注、双语对照、居中题记、分隔线、列表、脚注、注音、批注高亮。阅读器舞台为每个块挂一个它；也可以单独用来显示一段章节 HTML。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14 的方言块一条。

## 前提：传入的 HTML 已净化

这是包里**唯一**用 `v-html` 的组件（`src/v-html.test.ts` 守卫）。传入的 HTML 必须已由宿主按服务端净化合同净化（小说站是 `nb-site-novels` 的净化器输出，合同类型 `RenderedBlock.renderedHtml`）；本组件不再净化，也不放宽方言块的样式假设：样式只认净化器已有的输出形状。块 HTML 在发布时存库，改净化器只影响之后发布的章，旧章保持旧形状，所以样式写得容忍缺项。

## 数据

```ts
props: {
    html: string;   // 已净化的块 HTML
}
```

没有事件、插槽与暴露的方法。

## 排版参数

由放它的元素经 CSS 变量给，都可缺省：

| 变量 | 缺省 | 含义 |
|---|---|---|
| `--nb-reader-font-size` | `17px` | 正文字号，同时是段距、块间距的基准 |
| `--nb-reader-line-height` | `1.85` | 行距（倍数） |
| `--nb-reader-para-spacing` | `0.92` | 段距，字号的倍数 |
| `--nb-reader-font-family` | `var(--font-display)` | 正文字体 |
| `--nb-reader-strong-weight` | `var(--weight-medium)` | `strong`、`b` 的字重；楷体只有常规字重，舞台给 400 |
| `--nb-reader-text-align` | `justify` | 正文对齐 |

纸面与墨色取主题的 `--page-surface`、`--page-ink`、`--page-rule`。

## 客户端后处理

挂载与每次更新后做两件事，净化器做不到：

- **文字颜色**：`[data-color]` 是服务端校验过的文字色。作者按自己的纸面选色，读者的纸面可浅可深（深纸面上 sienna 对比度只有 2.57），所以按浅、深两张标称纸面（nbook 主题的稿面）各算一个对比度不低于 4.5 的值，分别写进行内变量 `--nb-reader-color-light`、`--nb-reader-color-dark`，样式用 `light-dark()` 选。**放纸面的元素必须带与纸面明暗一致的 `color-scheme`。** 写法不合法的颜色（`var()`、`url()`、`transparent`、写法不对）不上色，文字用正文色。别的配色的纸面与标称纸面有出入时，对比度在 4.5 上下浮动。
- **引文落款**：引文（至少两段）的最后一段以“——”或“──”开头时，给它加 `data-quote-attribution="true"`，右对齐小字排版。

## 呈现

画法是“素笺版刻”：引用块左上直角书钩加一缕渐隐淡线，不用底色与整圈边框；标注块通栏题眉线，note 细单线、tip 虚线、warning 双线、danger 粗细双线加危险色，按 `data-kind` 匹配且大小写不敏感（净化器不归一化大小写）；无标题的标注靠 `:has()` 在顶部画一条眉线。双语对照的 DOM 里译文在前，用 `order` 让原文显示在上，选区与读屏顺序仍是译文在前。装饰全部画在块自己的边框盒内，不向外溢出，分页测高与页内滚动不会被它撑出或裁切。

## 不支持

- 不净化、不渲染 Markdown：给它的必须是 HTML。
- 待办列表只画勾选框的形状（净化器输出的 `disabled` 勾选框），不可点。
