---
标签: [state:inject, state:local, env:clipboard, env:timer]
别名: ["行内轻对话流", "Inline AI Thread"]
---

# MarkdownAiThread

行内写作轻舱与单处选区浮条共用的统一多轮轻对话流（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）：透明承接轻舱暖陶宣纸面（无通栏灰条、无嵌套盒中盒、无重复标题栏），按全站双消息同在左侧铁律排布多轮「用户消息泡 → 内联思考块 → 宣纸面 Markdown 回答 / 改稿回执」。

## 布局与交互

- **透明同纸面**：容器背景透明，与顶栏、输入区严丝合缝共享 `14px` 左齐线、`10px` 右齐线；高度上限 `clamp(180px, 42vh, 340px)`（`compact` 模式 `200px`），超出内部平滑滚动，滚离顶部时开启 `18px` 顶部柔渐隐遮罩。
- **全站左齐用户泡**：`align-self: flex-start; width: fit-content; max-width: 92%`，复用 `PromptTextView` 渲染 `@` 引用与 `$` 技能标签；带选区改稿轮在其下方轻附无框淡楷体摘录。
- **内联思考块**：每轮紧贴用户泡下方渲染 `MarkdownAiThinking`，思考过程与下方回答同屏共生，互不互斥。
- **宣纸面助手回答**：直接复用 `MarkdownDisplay`（含 `:streaming` 流式光标与完整 Markdown 排版），零外盒、零重复「写作助手回复 · 模型名」头栏；末尾附悬停/聚焦显现、触屏常显的静默复制图标按钮。
- **改稿轮回执**：正文改稿轮在同对话流中呈现极轻一行改稿回执（处数、任务标签与首处摘录 + 复制图标钮），与问答轮自然衔接。
- **智能跟底**：通过 `useStreamScroll` 自动跟随最新一轮与流式输出，用户向上滚动回看历史时立即暂停自动跟底，滚回底部自动恢复。

## 数据

```ts
interface MarkdownAiThreadProps {
    /** 本会话可见轮次（按先后，含已完成、异常结束与正在生成的轮次）。 */
    items: readonly InlineSaid[];
    /** 当前正在运行请求的开始时刻（`performance.now()`），传给当前轮思考块读秒。 */
    runStartedAt?: number | null;
    /** 单处浮条紧凑高度模式；默认 false。 */
    compact?: boolean;
}
```

## 隐藏通道理由

- `state:inject`：翻译端口（`usePluginText`）。
- `state:local`：最近复制成功的条目 id 与顶部渐隐遮罩判定。
- `env:clipboard`：将选定轮次的回答或改稿全文写入系统剪贴板。
- `env:timer`：复制回执 1.2 秒后自动复原；卸载时清理。
