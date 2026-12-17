---
标签: [state:inject]
---

# RecoveryBar

QQ 通道断开时在画布顶部展开的一条：立即重连或收起；重连中、恢复、失败各有自己的说法。展开与收起是高度过渡。

## 数据

```ts
interface Props {
    phase: RecoveryPhase;
    /** 重连失败的原因。 */
    reason: string;
}
type Emits = {
    reconnect: [];
    dismiss: [];
};
```

根元素带 `data-cosmos-recovery="<phase>"`；内容用 `role="status"` 播报。`hidden` 时内容不可聚焦。

## 隐藏通道理由

`state:inject`：读翻译端口。
