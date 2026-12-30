---
标签: [state:inject]
别名: ["模型铭牌", "Model Plate"]
---

# AgentModelPlate

消息头里的模型铭牌：`[服务商图标 模型名 | 星标 思考档]`。写的是这条回复当时用的模型与档，不随输入框里此刻的选择变。

## 规则

- 常驻显示，任何宽度都不藏、不限死宽度；消息头放不下时别的东西换行（`AgentConversationTurn`），只有名字本身比整行还长才省略。
- 模型名经 `modelFaceOf`（`model-face.ts`）对上 `composer.models` 取显示名与服务商图标；表里没有了就去掉服务商前缀写原名、不画图标。悬停写完整引用与档名。
- 思考档的星标是 [`AgentThinkingMark`](../composer/AgentThinkingMark.md)，和选模型浮层的滑杆、输入框的触发器同一颗星；没有记档时没有右格与分隔线。

## 数据

```ts
type AgentModelPlateProps = {
    /** 回复记下的模型引用，必填。 */
    model: string;
    /** 实际用的思考档（内核档名）；默认 null。 */
    effort?: string | null;
    /** 取模型表、服务商图标与星空样式，必填。 */
    composer: ComposerView;
};
```

没有事件、插槽与 expose。可观察属性：`data-model-plate`、`data-model-plate-name`、`data-model-plate-level`。

## 隐藏通道理由

`state:inject`：翻译端口与图标端口，同视图里的其它零件。
