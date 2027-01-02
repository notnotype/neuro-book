---
标签: [state:inject, state:local, env:timer]
别名: ["行内思考块", "Inline AI Thinking"]
---

# MarkdownAiThinking

内嵌在行内轻舱每轮回答正上方的思考块（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md)）：发出第 0 秒即以轻量呼吸行反馈模型正在推理，首片思考到达后原地展开 3–4 行柔和淡墨实时滚动视口，首字到达时经 600ms 反闪退缓冲后平滑收折成单行「已思考 X.Xs ⌄」原地留在回答正上方，随时可点开查看完整思考且绝不隐藏下方回答。

## 布局与交互

- **零 `border-left` 铁律**：思考视口与完整展开区均以纯左缩进（`16px`）承接上方图标对齐线，不画任何左侧竖线或装饰色条。
- **第 0 秒即刻反馈**：`streaming && !outputReady` 期间即使尚未收到思考分片，仍展示青蓝呼吸点与实时读秒 `正在思考 0.3s…`（`tabular-nums`），消除静默黑盒感。
- **实时滚动视口**：`streaming` 期间收到非空思考后立即经 `Collapsible` 展开 3–4 行淡墨视口（顶部柔渐隐遮罩、直接绑定动态挂载节点的滚动监听自动跟底，用户上滚离开底部超过阈值即暂停自动跟底并钉住展开态，滚回底部恢复跟底）；点击视口任意处可原地展开完整思考。
- **600ms 反闪退、无跳闪收折与重试重置**：当正文/回复首字到达或本轮结束时，若思考视口尚未展示满 `600ms` 且未被用户手动钉住，维持视口可见满 `600ms` 后再由 `Collapsible` 平滑折成单行 `✦ 已思考 0.8s ⌄`（日志重放无真实耗时则显示 `✦ 思考过程 ⌄`）；收折动画期间锁住最后视图形态不抢先切换 `MarkdownDisplay`；同轮重试清空 `thinking` 时重置反闪退计时。
- **原地完整阅读**：手动展开后以 `MarkdownDisplay` 渲染完整思考过程（`--text-xs` 淡墨小字），与下方回答同屏共生，互不遮挡。

## 数据

```ts
interface MarkdownAiThinkingProps {
    /** 思考过程文本；尚未收到或本轮无思考时为 null。 */
    thinking: string | null;
    /** 真实思考耗时（毫秒）；日志重放无实时时间戳时为 null。 */
    thinkingMs: number | null;
    /** 当前轮次是否正在流式生成。 */
    streaming: boolean;
    /** 当前轮次是否已开始吐出回复或改稿正文（或已结束）。 */
    outputReady: boolean;
    /** 实时流开始时刻（`performance.now()`），用于首字前读秒。 */
    startedAt?: number | null;
}
```

## 隐藏通道理由

- `state:inject`：翻译端口（`usePluginText`）。
- `state:local`：实时读秒、用户手动展开/滚看钉住态与反闪退停留标记。
- `env:timer`：思考读秒 100ms 间隔计时器与 600ms 反闪退收折定时器；卸载时全部清理。
