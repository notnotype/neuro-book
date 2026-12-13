---
标签: [state:inject]
别名: ["写设定的结果行", "Canon write line"]
---

# CanonWriteLine

对话里 `nbook.canon.write`（写设定）调用展开后的内容（[`agent.contributions`](../../../../../../../docs/specs/agent/contributions.md) 输出 28、[`agent.conversation`](../../../../../../../docs/specs/agent/conversation.md) 输出 71）。行本身（图标、标题、状态、展开）由 `agent.toolCards` 的接收者画：标题按调用的状态与结果写（`../card-titles.ts`：正在改设定、改了设定、没改设定、改设定没成功、还原了设定），静态的 `title` 只在算不出时用；失败的原因由对话视图的详情容器画，这里不画。

## 布局与交互

一列弱色小字，自上而下：

1. 这一次写了什么的一句话，与审批卡上的同一句（`../approval.ts` 的 `canonWriteApproval`）：只新建一个条目时写种类与名字，其余按动作计数，写了 `project` 的前面带书名。读不懂参数时整块不画。
2. 成功的调用新建了条目时，列出每个新条目的名字与种类（名字与种类取自参数，条目 id 取自结果的 `details.ids`，对不上的不列；`../written-entries.ts`）。
   - 结果的 `details.project`（被写的那本书的项目 id）与窗口绑定的书相同：名字是幽灵按钮，点了打开条目页（命令 `nbook.canon.open-entry`）。
   - 不同、窗口没绑书、或旧记录里没有 `details.project`：名字只是文字，不可点（别的书的条目在这个窗口的世界里找不到）。
3. 成功、没有新建条目、有修订 id、同一本书：一个“看这次修改”的幽灵按钮，打开修订回执页（`nbook.canon.open-receipt`）。

被拒、出错、运行中的调用只有第一句，没有条目与回执入口。窗口绑定的书与打开页面的方式由入口登记在 `../write-line-env.ts`，没登记时一律不可点。

## 数据

```ts
defineProps<{
    /** 这次调用的视图；读 `args` 与 `result.details`。 */
    call: ToolCallView;
    /** 包装组件传来的会话编号；这里不用，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>();
```

## 隐藏通道理由

`state:inject`：文字经翻译端口（`useText`）取，同窗口里的其它组件；窗口绑定的书与打开页面经 `write-line-env` 取（入口激活时登记，原因同 `feedback/web/draft-index.ts`：接收者在对话里挂载组件，拿不到入口的服务）。
