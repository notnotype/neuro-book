---
标签: [state:local, state:inject, env:portal]
别名: ["正文引处", "Field Citations"]
---

# FieldCitations

一个字段的正文引处（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 49）：这个值是照正文的哪几句写下的。一处一枚小签，写“注 1 · 第 2 章”，点了在小签下面浮出那一句原文（楷体）与它的位置。

- 引处经 `CITATIONS_KEY` 从条目页宿主取（`citations.ts`：初值与这个位置以前的剧情变更里，依据是原文引用的那些）；没有引处时什么也不画，不占地方。
- 多于三处时排两枚，其余收进“另 N 处”，点开一起列。
- 同一枚再点一次、点外面、Escape 收起，焦点回到小签。

## 数据

```ts
interface FieldCitationsProps {
    /** 字段的完整路径（`look.外貌`）。 */
    path: string;
    /** 只占一个图标的位置，点开一起列（短资料的一行里用）；默认 false。 */
    compact?: boolean;
}
```

## 隐藏通道理由

- `state:inject`：引处与翻译端口都由条目页宿主给：卡片隔着版式与视图标签两层，逐层传属性要改视图标签的合同。
- `state:local`：开着哪一枚。
- `env:portal`：原文在传送到 `body` 的 `Popover` 里。
