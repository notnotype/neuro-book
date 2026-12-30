---
标签: [state:local, state:inject, env:portal]
别名: ["标题行里的搜索", "List tools"]
---

# AgentListTools

名单放在宿主标题行里的操作：几枚小按钮加一枚放大镜，搜索框点开才有，不另占一行。只给 [`AgentSessionPanel`](AgentSessionPanel.md) 与 [`AgentMessagesList`](messages/AgentMessagesList.md) 用（[`conversation.md`](../../../../docs/specs/agent/conversation.md) 输出 82）。

## 布局与交互

全部内容送进 `target`：先是默认插槽里的按钮，最右是 24px 的放大镜（`data-list-search-open`，`aria-expanded`）。点它，[`AgentListSearch`](AgentListSearch.md)（外框 `data-list-search`）从放大镜那里往左展开、盖住标题，不把标题挤走，焦点进输入框。右端的 ×（`data-list-search-close`）清掉词并收起。

- `Esc`：有字先清空，已空时收起，焦点回到放大镜。输入法组字时不管。
- 没写字就把焦点移到别处时自己收起；有词时一直开着，看得出名单为什么少了几行。

## 数据

```ts
type AgentListToolsProps = {
    /** 送到哪里：要是定位元素，外面有一层 `container-type: inline-size`。 */
    target: HTMLElement;
    /** 搜索词，`v-model:query`。 */
    query: string;
    placeholder: string;
    label: string;
};
type AgentListToolsEmits = {(e: "update:query", query: string): void};
type AgentListToolsSlots = {default?(): unknown};
```

expose `focus()`：打开并聚焦搜索框。

搜索框的宽缺省是外面那一层容器的宽（`100cqi`）；标题行右端还有宿主自己的按钮时，宿主在 `target` 上写 `--acv-list-search-width` 把它减下来。

## 状态

展开与收起按 `--motion-move`、`--motion-base` 从右往左裁切并淡入淡出；减少动效时令牌为 0，直接换。

## 隐藏通道理由

`state:local`：搜索框开着没有。`state:inject`：翻译端口，由名单提供。`env:portal`：内容送进宿主给的元素。
