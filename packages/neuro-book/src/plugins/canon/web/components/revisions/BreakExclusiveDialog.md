---
标签: [state:inject]
别名: ["强行解除", "Force Release"]
---

# BreakExclusiveDialog

待处理视图里“强行解除”的二次确认（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 22、23、29）：别的调用方持有独占写入、作者要强行解除时，写明是谁在写、解除以后它的下一次写入会失败。受控：开着没有由宿主给（`PendingViewHost`）；点“强行解除”后在框里等结果用 nb-ui `AlertDialog` 的 `run`：进行中按钮不可用、Esc 不关，宿主 resolve `null` 关闭，resolve 一句原因就写在框里、可以再试。

## 布局与交互

- nb-ui `AlertDialog`：标题“强行解除“谁”的独占写入？”，正文一句后果；失败时下面一行原因（`role="alert"`，`AlertDialog` 自己写）。
- 底部“取消”与“强行解除”；点“强行解除”调 `run`。进行中两个按钮都不可用，按 Esc 不关；点遮罩从来不关。

## 数据

```ts
type BreakExclusiveDialogProps = {
    open: boolean;
    /** 持有者申请独占时给的那句（“第 3 章记账”）。 */
    holder: string;
    /** 点“强行解除”后调用：resolve `null` 关闭，resolve 字符串留着并写在框里。 */
    run: () => Promise<string | null>;
};
type BreakExclusiveDialogEmits = {
    (event: "update:open", value: boolean): void;
    (event: "closed"): void;
};
```

没有插槽、没有 expose。

## 隐藏通道理由

`state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
