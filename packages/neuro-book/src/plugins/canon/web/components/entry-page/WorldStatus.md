---
标签: [state:inject]
别名: ["世界状态槽", "World Status"]
---

# WorldStatus

条目页、回执页、变更详情页、待处理与改动记录视图、别的浏览器入口的页头（[`PageHead`](PageHead.md)）顶上的世界状态槽（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 27、28）。受控：断开与只读的原因由宿主按读取层算好（`writable.ts` 的 `readOnlyNotice`）。

## 布局与交互

- 固定 28 像素高、整宽，一直挂着：没有要说的时候是空的，所以断开与只读出现、消失时下面的内容不移动。
- 断开：警告色底，图标、“世界已断开”，右边“重试”，点了发 `retry`。
- 只读：警告色底，图标、宿主给的原因（“世界只读：……”“不确定世界里写进去了什么，先不能写”）。
- 两样可以同时出现（断开在前），写在同一行；原因放不下时省略，全文在悬停提示里。
- 文字在一直挂着的 `role="status"` 区里。

## 数据

```ts
type WorldStatusProps = {
    disconnected?: boolean;
    /** 世界只读的原因；默认空（可以写）。 */
    readOnly?: string;
};
type WorldStatusEmits = {(event: "retry"): void};
```

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
