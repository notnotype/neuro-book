---
标签: [state:inject]
别名: ["提问向导"]
---

# AgentQuestionWizard

一次 1 到 4 题，一步一题。选项画成正文字体的大块可点卡片并带编号方块，焦点不在输入框时按数字键 `1–9` 可快速点选。单题单选（无表单）点了即选定并留 3 秒缓冲可改选、撤销或点“立即提交”，在“其它”框里打字时自动撤销倒计时；多题、多选、带表单的题仍统一按“提交”一起送出。代码里调的工具问的（事项带 `within`），标题前写明是哪个工具里的调用。“停止这一轮”随时可点（`stoppable` 为 false 时没有：停靠区里的异步提问与子代理的提问不是这一轮在等的）。

## 数据

属性 `item`（`PendingQuestionsView`）、`state`（`WizardState`）、`stoppable?`（缺省 true）；事件 `update:state`、`submit`、`stop`、`collapse`。表单组件收 `schema`、`modelValue`，发 `update:modelValue`、`update:valid`。

## 隐藏通道理由

文字经翻译端口取，表单组件经 `useAgentRenderers` 注入，同视图里的其它零件。
