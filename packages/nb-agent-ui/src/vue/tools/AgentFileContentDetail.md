---
标签: [state:inject]
别名: ["文件内容详情", "File Content Detail"]
---

# AgentFileContentDetail

`read` 工具展开后的内容：一个带行号的代码块，标题是文件路径，正文是读到的内容。调用带 `offset` 参数时行号从该行开始。结果只公开了预览时末尾提示；结果带图片且文字正文为空时不画空代码块（图片缩略图由外层 `AgentToolDetail` 画）；还没有结果时显示“还没有结果”。

由 `AgentToolDetail` 按注册表挂载，接收 `ToolComponentProps`（这次调用、ctx、服务与界面语言），按 `HostComponentEmits` 声明 `action` 事件但不发。

## 数据

```ts
type AgentFileContentDetailProps = {
    /** read 调用，必填；读 args.path、args.offset 与 result。 */
    call: ToolCallView;
    /** 对话视图的 ctx，必填；本组件不使用。 */
    ctx: AgentConversationContext;
};
```

没有 emits、插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。
