---
标签: [state:local, state:inject, env:portal]
标题: 外部 Agent 的审批卡
别名: ["外部审批", "External approvals"]
---

# ExternalApprovals

外部 Agent（Codex、Claude Code 等经 MCP 或 `nbook` 命令接进来的）要改作品、在等用户批准时，浮在书架页与工作台页底部的审批卡（[`agent/external.md`](../../../../../../../docs/specs/agent/external.md) 输出 20）。它们没有对话界面，用户只在这里看到并应答。卡里的内容就是对话停靠区的 [`AgentDock`](../../../../../../nb-agent-ui/src/vue/wizard/AgentDock.md)：标题写是哪个客户端、在哪本作品，有改前改后的预览、三个放行选项与拒绝附言；这里只管放在哪、怎么进出、读屏播报与焦点还给谁。

## 布局

- 固定在窗口底部居中、状态栏上方，宽 480px，窗口窄时两边各留 12px。不放右下角：那里是通知与收起的写作助手，卡会被它们盖住。
- 高度随内容，最高为窗口高度的 60%，卡里面滚动。收成一条时只有一行。
- 层级是页面浮层最低的一档（`sidePanel`）：压在页面内容上，页面里的下拉、浮动窗口、对话框与通知都在它上面。

## 交互

- 出现、换事项、消失都不抢焦点。焦点在卡里时答完一个：还有下一个，焦点落到卡的容器上（不落在某个按钮上，免得接着按回车替用户作答）；没有了，还给进卡之前有焦点的那个元素（用户多半正在写正文）。
- 几个事项时一次一个，能翻页，能收成一条，规则同 `AgentDock`。
- 卡上没有关闭按钮：事项只能答、等到期，或由调用方取消。

## 数据

```ts
type Props = {
    /** 等用户的事项，先来的在前；没有时卡淡出。 */
    items: readonly PendingApprovalView[];
};
type Emits = {
    /** 用户应答了一个事项。别的动作（翻页、收起）只在卡里。 */
    answer: [id: string, answer: {decision: "allow" | "allow-session" | "allow-always" | "deny"; note?: string}];
};
```

没有插槽，不外露方法，attrs 不透传。

## 状态

- 出现：淡入并上移 8px（`--motion-move`、`--ease-layout`）；消失：淡出（`--motion-base`），离开时画面停在最后一个事项上、不再接点击。减弱动效时没有位移。
- 读屏：常驻一块 `role="status"`，事项增减时播报第一个是谁的、一共几个。

## 隐藏通道理由

- `env:portal`：传送到 `body`（组件库里是画布）。页面根里有别的层叠上下文，留在里面压不住编辑区。目标不存在时落到 `body`。
- `state:inject`：翻译端口与传送目标。
