---
标签: [state:local, state:inject, env:portal]
别名: ["名单的三层", "副聊天", "Chat tree"]
---

# AgentChatTree

名单里一个联系人下面的一层（docs/specs/bots/delegates.md“名单的三层”）：全部副聊天、每场派出去的活、人设与记忆。主聊天就是联系人那一行，这里不再列。画在 `AgentMessagesList` 联系人那一行下面的 `Collapsible` 里。纯受控：聊天、活、哪一层展开着都由宿主给，组件只画、只发 `MessagesTreeAction`。

## 布局与交互

- 主聊天派出去的活：在做、等你、没成的排在最前，一直列着；做完与停掉的收在副聊天下面一行“做完的 N 件”里（`data-chat-toggle`，发主聊天的 `chat.toggle`）。
- 一场副聊天一行（`data-chat`，画成 [`AgentSessionRow`](../AgentSessionRow.md)）：气泡、名字、由谁托管（`host`）、最近一条的时间与状态灯（等你处理的亮起、只给读屏写字；展开着、看得到在等的那一件活时由那一件亮；在回复是转圈、信息色；这一场不能用是感叹号、危险色，原因写在 `title` 与读屏名里）、未读只画一点（`data-chat-unread`）。开着的那一场（`selectedSession`）是一片柔底，同名单的当前行，`aria-current`。点了发 `chat.open`。全部列出，不收成“再显示 N 个”。
- 副聊天的行悬停或聚焦时露出“更多”（`data-chat-more`），在时间与灯的位置上淡入；没有悬停的设备上一直露着。菜单两项：
  - “改名”：这一行换成输入框（`data-chat-rename`），原名选中。`Enter` 或焦点离开存下（`chat.rename`），`Esc` 不存；空白或没改过不发。键盘结束的，焦点回到这一行。
  - “删除聊天…”：先开确认框（nb-ui `AlertDialog`，`data-chat-remove-points` 列出后果）。确认后发 `chat.remove`，宿主删完调 `settled`：交 null 关框，交原因就写在框里、框留着。
  - 不能用的一场只有“删除聊天…”。
- 有派出去的活的一场，行首多一个箭头（`data-chat-toggle`，`aria-expanded`），点了发 `chat.toggle`。展开后一件一行（`data-tree-work`）：图标、标题、时间与状态灯；点了发 `work.show`。在跑、等你的那几件悬停或聚焦时，时间的位置换成停掉（`data-tree-stop`，发 `work.stop`）。`highlightWork` 指的那一件标出来（`data-work-highlight`），它挂上、外面几层的展开动画停下之后滚进可见处；展开归宿主。
- 新建聊天按钮已收拢到联系人行右端（`AgentMessagesList` 的 `+` 图标按钮，`data-messages-contact-new-chat` / `data-chat-new`），不再在树底部独占一行；建不成或改名失败的原因（`problem`）仍写在列表下方（`data-chat-tree-problem`）。
- “人设与记忆”（`data-tree-files-toggle`）：点了发 `files.toggle`，展开是“人设”“记忆”两行（`data-tree-file`）。点“人设”发 `files.open`。点“记忆”就地展开（`memory.toggle`）：每份记忆一行（`data-tree-memory`，发 `memory.open`），一份都没有时写“还没有记忆”，读失败写原因与“重试”（`memory.retry`）；最下面一行“在资源管理器里看”（`data-tree-memory-reveal`）发 `files.open`（`memory`）。有要注意的事（`attention`）时行上一个警示色的点，内容在 `title` 与读屏文字里。`files` 为 null 时没有这一组。

## 数据

```ts
type AgentChatTreeProps = {
    /** 联系人的名字：读屏名与删除确认里写它。 */
    name: string;
    tree: MessagesChatTree;
    /** 聊天区开着的会话。 */
    selectedSession: string | null;
    /** 时间列按它算。 */
    now: number;
    locale?: AgentLocale;
    /** 要标出来的一件活。默认 null。 */
    highlightWork?: {readonly sessionId: string; readonly workId: string} | null;
};

type AgentChatTreeEmits = {
    (e: "action", action: MessagesTreeAction): void;
};
```

类型 `MessagesChatTree`、`MessagesChat`、`MessagesTreeAction` 见 `src/types.ts`。

## 状态

- 读到了、一场副聊天和一件活都没有、也没有 `files` 时写一句“还没有别的聊天”（`data-chat-tree-empty`）。
- 加载中写“正在加载…”；读失败写原因与“重试”（`tree.retry`），上次读到的聊天照列。
- 一场的活还没读到（`works` 为 null）或一件都没有：没有箭头。

过渡：两处展开与收起用 `Collapsible` 的高度过渡；箭头转向、行尾的“更多”与“停掉”露出藏起淡入淡出（`--motion-fast`）。减少动效时令牌为 0。

## 不支持

- 不排序、不筛选、不截断：按宿主给的顺序全部列出。
- 不画活的经过：点一件由宿主打开委托单（`AgentDelegates`）。

## 隐藏通道理由

`state:inject`：翻译端口（`provideAgentText`）。`state:local`：正在改名的那一行与写到一半的名字；确认框要删的那一场（退场过渡中标题还要用它）。`env:portal`：行的菜单（`DropdownMenu`）与确认框（`AlertDialog`）渲染到 `body`。
