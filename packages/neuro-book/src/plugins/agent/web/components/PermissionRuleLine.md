---
标签: [state:local, state:inject]
别名: ["规则行", "Permission Rule Line"]
---

# PermissionRuleLine

“动手前先问”页里的一条规则。跑某条命令、动某处的稿子这两种能在行里直接改：种类、内容、怎么做三格；别的条件只写出来，从“更多”菜单打开编辑窗口改。

## 交互

- 内容离开输入框或按回车时写下，下拉改了就写。内容清空后离开，回到原来的内容。
- 换种类时内容清空、焦点进内容框，填了才写。
- 刚加的一条（`fresh`）出现时焦点在内容框，填了内容才发 `change`；没有“更多”，关闭按钮就是不加了。
- “更多”里上移、下移、编辑：第一条命中的规则算数，所以先后有意义。
- 只读的一行是作品自己的规则；放行不生效，写明原因。

## 数据

```ts
type Props = {
    rule: Rule;
    readonly?: boolean;
    disabled?: boolean;
    /** 在列表里是不是第一条、最后一条：上移、下移按它停用。 */
    first?: boolean;
    last?: boolean;
    /** 刚加的一条，还没写下。 */
    fresh?: boolean;
};
type Emits = {change: [rule: Rule]; remove: []; move: [delta: -1 | 1]; edit: []};
```

根带 `data-permission-rule`；内容框 `data-permission-line-value`，“更多”`data-permission-more`，删除 `data-permission-remove`。

文字选择：工具名、条件与理由可选。

## 隐藏通道理由

- `state:local`：行里填着、还没写下的内容；`rule` 换了就丢掉。
- `state:inject`：经 `useAgentPageText()` 取宿主注入的翻译端口，文字在 `nbook.agent` 的 `permissions.*`。
