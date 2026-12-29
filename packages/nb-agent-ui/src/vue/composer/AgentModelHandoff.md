---
标签: [state:inject]
别名: ["换模型接着聊", "换模型浮签", "Model handoff"]
---

# AgentModelHandoff

聊到一半换到另一条来路的模型时，输入框正上方的一张浮签：写换用谁、什么留在原地、什么带过去，再让用户点。外观全部来自 [`AgentSlipCard`](AgentSlipCard.md)，与模型故障的 [`AgentNoticeCard`](AgentNoticeCard.md) 同一套、同一个位置。它占布局里的位置，不盖住消息流，等批准的卡片始终完整。受控：现在到了哪一步全由 `handoff` 给，点了只发 `choose`。

## 每一步

| `step.kind` | 徽章 | 标题 | 说明 | 按钮（最后一个是主按钮，交接中的“取消”除外） |
|---|---|---|---|---|
| `confirm` | 目标模型的图标 | 换用谁接着聊 · `tag` | `note` | 重选、换过去接着聊 |
| `running` | 提醒色 | `step.text` · 换用谁 | `note` | 先不换、停下马上换、等说完再换 |
| `approval` | 提醒色 | `step.text` · 换用谁 | `note` | 先不换、撤下并换、先去处理 |
| `settling` | 目标模型的图标 | 正在换用谁 | `step.text` | 取消 |
| `moving` | 目标模型的图标 | 正在换用谁 | `step.text`；取消中写“正在取消…” | 取消；`cancelling` 为真时不可用 |
| `failed` | 出错色 | `step.title` | `step.reason` 加“原对话和草稿都没动” | 返回选单、（宿主给了 `fix` 时）修复动作、再试一次 |

`settling` 与 `moving` 的说明下面有一条 `2px` 的流动细线，不写百分比：宿主不知道还要多久。

## 数据

```ts
type AgentModelHandoffProps = {handoff: ComposerHandoffView};
type AgentModelHandoffEmits = {
    (e: "choose", choice: ComposerHandoffChoice): void;
    (e: "dismiss"): void;
};
```

- 焦点在签里时按 Esc 发 `dismiss`（不换，也不回选单）；`settling` 与 `moving` 时不发，只有“取消”能停。
- expose 有 `focusMain()`（把焦点放到这一步最稳妥的按钮上：确认与失败是主按钮，`running` 与 `approval` 是“先不换”，交接中是“取消”）与 `hasFocus()`。没有插槽，attrs 落在根元素上。

## 动效与读屏

- 换步骤时纸签不动，里面的字与按钮淡入；流动细线用 `transform` 循环，减弱动效时变成一条静止的线。
- 根元素是 `role="status"`，换了步骤或阶段会念。细线是没有数值的 `role="progressbar"`。

## 隐藏通道理由

`state:inject`：翻译端口与图标端口，同视图里的其它零件。
