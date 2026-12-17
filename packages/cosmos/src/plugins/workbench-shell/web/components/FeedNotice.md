---
标签: []
---

# FeedNotice

首页没有内容可排时的整块提示：空态或加载失败。一个图标、一句标题、可选一句说明和插槽里的按钮。

## 数据

```ts
interface Props {
    kind: "empty" | "failed";
    title: string;
    detail?: string;
}
type Slots = {
    /** 能做的下一步。 */
    default?: () => unknown;
};
```

根元素带 `data-cosmos-notice="<kind>"`；失败时 `role="alert"`。
