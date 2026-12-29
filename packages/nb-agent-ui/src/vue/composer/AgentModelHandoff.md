---
标签: [state:inject, state:local]
别名: ["换模型接着聊", "换模型折页", "Model handoff"]
---

# AgentModelHandoff

聊到一半换到另一条来路的模型时，选模型浮层翻过来的那一页：说清谁交给谁、什么留在原地、什么带过去，再让用户点。它画在 [`AgentRoleModelPicker`](AgentRoleModelPicker.md) 的浮层里，不是对话框。受控：现在到了哪一步全由 `handoff` 给，点了只发 `choose`。

## 布局

- 头 40px：返回箭头、“换模型接着聊”、右边一句来路（`tag`）。
- 接力桥：左边现在的模型，中间守在原地的搭档（头像或图标，加一句“还是星璃”），右边要换到的模型。两端各是图标、名字、来路，名字放不下就省略、悬停看全名。
- 两句说明：`stays` 前面写“留在原地”，`carries` 前面写“带给新模型”。
- 按步骤多一块：回复中与等批准是提醒色的一句，交接中是阶段文字加流动的细条，失败是出错色的原因。阶段到哪一步由宿主给，这里不写百分比：宿主不知道还要多久。
- 按钮在最下面一行，主按钮在右。最窄 300 像素时按钮可以折行，文字不截断。

高度贴着内容，底边随浮层贴住输入框。

## 每一步的按钮

| `step.kind` | 按钮 |
|---|---|
| `confirm` | 返回选单、换过去接着聊 |
| `running` | 先不换、等说完再换、停下马上换 |
| `approval` | 先不换、先去处理、撤下并换 |
| `settling` | 取消 |
| `moving` | 取消；`cancelling` 为真时按钮不可用 |
| `failed` | 返回选单、（宿主给了 `fix` 时）修复动作、再试一次 |

`settling` 与 `moving` 时返回箭头不可用：要退出先取消。

## 数据

```ts
type AgentModelHandoffProps = {handoff: ComposerHandoffView};
type AgentModelHandoffEmits = {(e: "choose", choice: ComposerHandoffChoice): void};
```

expose 有 `focusMain()`：把焦点放到这一步最稳妥的按钮上（确认与失败是主按钮，另外两步是“先不换”，交接中是“取消”）。没有插槽，attrs 落在根元素上。

## 动效与读屏

- 步骤之间只换那一块，透明度用 `--motion-fast`；流动条用 `transform` 循环，减弱动效时停在原处、变成一条静止的细条。
- 阶段与失败写在 `role="status"` 里，换了会念。进度条是没有数值的 `role="progressbar"`。

## 隐藏通道理由

`state:inject`：翻译端口与图标端口，同视图里的其它零件。`state:local`：头像读不出来时记下，退回图标。
