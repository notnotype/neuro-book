---
标签: [state:local, state:inject, env:global]
---

# SafeHtmlBriefFrame

隔离渲染经服务端 `parse5` AST 校验的安全 HTML 简报：不可信的交互内容放在没有 `allow-same-origin` 的不透明源 `<iframe>` 里，高度消息用随机 `mountToken` 校验。标题、摘要与溯源证据由调用方（`BriefReader`）在沙箱外画。

## 布局

`<iframe>` 宽度 100%，高度随校验后的 `postMessage` 在 `240px–4000px` 之间自适应；390×844 窄屏下无横向溢出。

## 交互

- 沙箱内部可响应本地脚本交互（如 Tab 切换）；沙箱内按 Escape 经带 token 的消息转成 `escape` 事件；
- 沙箱脚本把 iframe 导航走（srcdoc 首次加载之后又出现 `load`）时撤掉 iframe，改显示“这份简报已离开原页面，已停止显示”；换外观重写 srcdoc 不算导航；
- `iframe` 无法访问宿主 DOM、Cookie、localStorage 或同源 API；
- 挂载时注册 `window.message` 监听，卸载时必然解除。

## 数据

```ts
export interface Props {
    /** 简报标题（iframe 的无障碍名称）。 */
    headline: string;
    /** 经 cosmos.safe-html 校验通过的自包含 HTML 片段。 */
    html: string;
    /** 昼/夜外观主题，默认 "light"。 */
    appearance?: "light" | "dark";
    /** 可选五套精选主题 id，同步映射至沙箱配色变量。 */
    themeId?: CosmosThemeId;
}
```

- **emits**：`heightChange(height: number)`（采信并钳制新高度时发出）、`escape()`（沙箱内按了 Escape）。
- **slots / expose / attrs**：无 slots，无 expose，不透传额外 attrs。

## 状态

- 初始高度 480px；收到合法高度消息后过渡更新；外观切换时重新生成 `srcdoc`。

## 不支持

- 不支持 `allow-same-origin`、`allow-popups`、`allow-top-navigation` 或外链网络请求。

## 隐藏通道理由

- `state:inject`：读翻译端口。
- `env:global`：需要监听 `window.message` 接收不透明源 iframe 上报的 `cosmos:custom-height` 高度消息，并在 `onUnmounted` 中解除监听。
