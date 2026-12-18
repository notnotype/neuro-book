---
标签: [state:inject]
---

# BriefReader

安全 HTML 简报：标题与摘要、“已净化”标记、沙箱里的简报正文，下面是逐条脱敏的溯源证据，每条可以摘录进 `memory/notes.md`。

## 数据

```ts
interface Props {
    view: BriefView;
    appearance: "light" | "dark";
    themeId?: CosmosThemeId;
}
type Emits = {
    excerpt: [quote: string, source: string];
    /** 沙箱里按了 Escape。 */
    escape: [];
};
```

简报区带 `data-toc-section="brief"`，证据区是 `evidence`；每条证据带 `data-cosmos-evidence`。

## 隐藏通道理由

`state:inject`：读翻译端口。
