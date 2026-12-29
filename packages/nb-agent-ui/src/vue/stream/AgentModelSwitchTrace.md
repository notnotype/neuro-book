---
标签: [state:inject]
别名: ["换模型轻痕", "Model switch trace"]
---

# AgentModelSwitchTrace

消息流里换过模型的一道轻痕：两边细线，中间是新模型的图标、“改用 某模型”，能换回去时后面跟着“换回”。换到要带前情的模型时，下面另有一行小字说明带了什么。画法同压缩分隔线，不占一条消息的份量。

点“换回”发 `model.set`（带原来那个模型的 key）：换回去走与换过来同一套交接，不是撤销。

## 数据

```ts
type AgentModelSwitchTraceProps = {
    trace: ModelSwitchView;
    /** 现在能不能换：正在交接时为假，“换回”不可用。 */
    enabled?: boolean;
};
type AgentModelSwitchTraceEmits = {(e: "back", modelKey: string): void};
```

没有插槽与 expose。根元素带 `data-model-switch`，按钮带 `data-model-switch-back`。最窄时模型名省略，悬停看全名。

## 隐藏通道理由

`state:inject`：翻译端口与图标端口，同视图里的其它零件。
