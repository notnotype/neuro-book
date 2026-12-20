---
标签: [state:inject]
别名: ["工具步骤行"]
---

# AgentToolStepRow

思维链里一次以“一行”呈现的工具调用：图标、动作名（`rendererLabel(renderer, call)`：渲染器给了 `labelOf` 就按这次调用的状态与结果写，例如“正在改设定”“改了设定”，不给用固定的 `label`）、摘要与状态，改文件的单文件调用带增删行数（多文件的补丁不在行内统计）。点开是 `AgentToolDetail`。工具组里的一项、组收起时单独露出的出错项、思维链顶层的一行共用它，三处的样子因此一致。经包的 `lab` 入口导出，应用 Lab 里有单独一行的场景（反馈插件的 `report_issue`），夹在思维链里的样子看 `AgentTurnBlock`。

## 数据

```ts
type AgentToolStepRowProps = {
    step: ToolStep;
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
    /** 是否展开，必填；由使用方按步骤 id 记（思维链重新分组时这一行会换实例）。 */
    expanded: boolean;
};

type AgentToolStepRowEmits = {
    /** 详情里宿主组件发出的 action，原样往上交。 */
    (e: "action", action: ViewAction): void;
    /** 点了这一行，携带期望的新状态。 */
    (e: "update:expanded", expanded: boolean): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。

## 隐藏通道理由

- `state:inject`：经 `useAgentText()` 取语言与界面文字。
