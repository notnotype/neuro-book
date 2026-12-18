---
标签: [state:local, state:inject]
---

# MemoryRichEditor

基于 `@notnotype/nb-markdown` 公开导出（`./language`、`./editor`、`./host`、`./chip`、`./markdown.css`）构建的纸墨风格 Markdown 编辑器，供设置中心按需异步加载，用于在线编辑本机 `memory/` 文档（`PROFILE.md`、`notes.md`、`vocab.md`）。

## 布局与交互

- 顶部提供极简纸墨格式工具栏（H1–H3、加粗、斜体、行内代码、无序/有序列表、引用、代码块、链接内联编辑条、撤销/重做）与右侧「所见即所得 / 源码」双模切换。
- 主体在所见即所得模式挂载 Tiptap / ProseMirror 纸墨编辑区，在源码模式切换为等宽 `<Textarea>`；双模式切换前自动刷写当前文档，不丢失编辑内容。
- 按 `Ctrl+S` / `Cmd+S` 拦截默认保存并立即刷写后发出 `save` 事件。

## 数据

```ts
interface Props {
    modelValue: string;
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
}
type Emits = {
    "update:modelValue": [value: string];
    save: [];
};
```

slots：无；expose：`flush()`、`setMode(mode)`；attrs：透传至根 `<div>`。

## 状态与动效

- 按钮激活态与边框聚焦态采用 `--motion-fast` 与 `--ease-layout` 过渡；引用块遵循 Cosmos 纸墨美学（零左装饰色条，柔和底色圆角块）。
- 无法安全序列化回 Markdown 时展示内联提示，不覆盖父组件草稿。

## 上游边界

- 富文本解析、输入规则与 Markdown 编解码行为由 `@notnotype/nb-markdown` 与 `@tiptap/core` 承接；本组件承诺安全链接协议白名单（`http`/`https`/`mailto`）、不自动上传图片与双模切换前刷写。

## 隐藏通道理由

- `state:local`：持有编辑器实例、双模视图切换、链接编辑条与序列化错误提示等局部 UI 状态。
- `state:inject`：通过 `useCosmosText` 与 `markdownViewContext` 读取宿主翻译端口。
