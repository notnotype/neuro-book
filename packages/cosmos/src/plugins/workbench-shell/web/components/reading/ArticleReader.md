---
标签: [state:local, state:inject]
---

# ArticleReader

深度长文：标题、来源信息、可收起的导读（摘要与要点），然后是纯原文。原文按小标题分节，每节用 `MarkdownDisplay` 渲染，代码块自带复制按钮。导读和原文之间只靠留白分隔。

## 数据

```ts
interface Props {
    view: DeepReadView;
    sections: ReadonlyArray<ArticleSection>;
    now: number;
}
```

导读带 `data-cosmos-guide` 与 `data-open`；章节带 `data-toc-section="<id>"`，导读是 `guide`。

## 隐藏通道理由

`state:local`：导读是否收起只属于这次阅读。`state:inject`：读翻译端口。
