---
标签: []
别名: ["思考星标", "Thinking Mark"]
---

# AgentThinkingMark

思考档的小标记：[`AgentThinkingSky`](AgentThinkingSky.md) 滑杆上那颗四芒主星缩成一枚图标。选模型浮层里调的、输入框触发器上写的、消息头铭牌里记的，是同一颗星。只画图，不可点；旁边的档名由用它的地方写，读屏读档名，图标 `aria-hidden`。

## 样子

形状、级别表与颜色都照滑杆（`sky/armillary.ts`），14px 里靠形状就分得出高低：

| 档 | 画什么 |
|---|---|
| 关 | 一圈细环，中间一个点 |
| 极低 | 细环里一颗小星 |
| 低 | 一颗四芒星，没有环（这个尺寸里套着环会看成加号） |
| 中 | 大一点的四芒星，右上一点微光 |
| 高 | 再大一档，星心一点亮，右上的微光换成一颗伴星 |
| 极高 | 左下再添一颗伴星 |
| Max | 再添四道斜芒 |

- 颜色取 `--sky-*`：自己选的是金，跟随来的（`inherited`）是墨；高档起是 `--sky-armillary-core`（亮色赤、暗色白热），伴星与斜芒是 `--sky-armillary-hot`。`skyStyle` 为 `eclipse` 时换成日冕那一组。
- 认不出的档名按中档画。
- 是静物，没有动画：消息流里会同时出现几十枚。

## 数据

```ts
type AgentThinkingMarkProps = {
    /** 内核的档名：off、minimal、low、medium、high、xhigh、max。必填。 */
    level: string;
    /** 跟随来的档；默认 false。 */
    inherited?: boolean;
    /** 用户选的星空样式；默认 "armillary"。 */
    skyStyle?: "armillary" | "star-river" | "eclipse";
    /** 边长（px）；默认 14。 */
    size?: number;
};
```

没有事件、插槽与 expose；attrs 落在 `<svg>` 上。可观察属性 `data-thinking-mark="<档名>"`。
