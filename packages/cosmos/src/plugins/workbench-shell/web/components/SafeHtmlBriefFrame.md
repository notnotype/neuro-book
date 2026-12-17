---
标签: ["state:local", "env:global"]
---

# SafeHtmlBriefFrame

隔离渲染经服务端 `parse5` AST 校验的安全 HTML 简报。组件将简报外框（标记、导语与溯源证据）留在 Vue 宿主侧，把不可信交互内容严格隔离在无 `allow-same-origin` 的不透明源 `<iframe>` 中，并通过随机 `mountToken` 校验高度自适应消息。

## 布局

- 顶部宿主外框固定高度，展示「简报」徽章、标题与摘要；
- 中部 `<iframe>` 宽度 100%，高度随校验后的 `postMessage` 在 `240px–4000px` 之间自适应；
- 底部可选溯源证据列表，390×844 窄屏下自动纵向堆叠，无横向溢出。

## 交互

- 沙箱内部可响应本地脚本交互（如 Tab 切换）；沙箱内按 Escape 经带 token 的消息转成 `escape` 事件；
- 沙箱脚本把 iframe 导航走（srcdoc 首次加载之后又出现 `load`）时撤掉 iframe，改显示“这份简报已离开原页面，已停止显示”；换外观重写 srcdoc 不算导航；
- `iframe` 无法访问宿主 DOM、Cookie、localStorage 或同源 API；
- 挂载时注册 `window.message` 监听，卸载时必然解除。

## 数据

```ts
export interface Props {
    /** 简报标题（同时作为 iframe title 无障碍名称）。 */
    headline: string;
    /** 宿主侧展示的一句话摘要。 */
    summary: string;
    /** 经 cosmos.safe-html 校验通过的自包含 HTML 片段。 */
    html: string;
    /** 宿主侧渲染的溯源证据列表。 */
    evidence: ReadonlyArray<{readonly itemId: string; readonly sourceName: string; readonly quote: string}>;
    /** 昼/夜外观主题，默认 "light"。 */
    appearance?: "light" | "dark";
}
```

- **emits**：`heightChange(height: number)`（采信并钳制新高度时发出）、`escape()`（沙箱内按了 Escape）。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- 初始高度 480px；收到合法高度消息后过渡更新；外观切换时重新生成 `srcdoc`。

## 不支持

- 不支持 `allow-same-origin`、`allow-popups`、`allow-top-navigation` 或外链网络请求。

## 隐藏通道理由

- `env:global`：需要监听 `window.message` 接收不透明源 iframe 上报的 `cosmos:custom-height` 高度消息，并在 `onUnmounted` 中解除监听。
