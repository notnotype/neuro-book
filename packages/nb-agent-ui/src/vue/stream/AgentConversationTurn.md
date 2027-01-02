---
标签: [state:local, state:inject]
别名: ["对话轮次", "Turn"]
---

# AgentConversationTurn

分轮视图里的一轮：一条用户消息，加上 Agent 一侧按时间顺序排列的内容，对话气泡版式：角色行在上，内容缩进到角色名下。它用 `buildTurn` 把消息分成三层：常显层（Agent 说出的 content、人机交互控件、信息条目）、默认折叠的思维链、轮末汇总（改动文件与用量）。已结束的轮次再整轮收起：翻看历史时只看到最终回复和改动文件，过程收成一行。

## 布局

两个说话者版式相同：上面一行角色行，下面缩进 24px 的内容。角色行依次是小头像、角色名、附加信息，右端是常显的消息操作条（有多个分支时分支切换在最前）；头像与名称取自注册表的“角色”扩展点。Agent 一侧：会话带归属身份（`ctx.session.identity`，bot 档）时写身份名，头像画同一身份的图（`ctx.session.avatar`）；否则写会话的 Profile 名（`ctx.session.profileName`，例如“写作助手”），为空才写角色表里的“助手”。用户一侧写“我”。角色名不做全大写，也不加宽字距：中文名字间不拉开，首字母大写的英文名照写。头部不够宽时先收缩模型标签（到它的最小宽度为止），名字几乎不让位，几个字的短名不被省略；标签收到最小宽度后还不够，很长的名字才单行省略、悬停给全名，模型标签与右端操作条不被挤出头部；Profile 目录没读到、`profileName` 为空时写“助手”，读到后换成显示名。

- 用户：与助手同列左齐，头像（人像图标）、“我”、时分时间与常驻的操作钮在上，浅灰蓝气泡在下；有附件、正文省略或就地编辑不变，纯表情仍走无气泡模式。来自别的会话或宿主的话（带 `author`）写它的图标与名字。
- Agent：
  - 消息头依次是 22px 圆角方头像（有 `ctx.session.avatar` 时画头像图、失败退回 Profile 图标）、名字（优先 `ctx.session.identity.name`，其次 `ctx.session.profileName`，都没有写“助手”；最多占四成宽）、[模型铭牌](AgentModelPlate.md)、时间（这一列窄于约 455px 时不画）、状态标签，右端是操作钮。全部常驻；放不下时操作钮整组换到下一行靠右，不截断铭牌。回复装在暖米气泡里（[`AgentTurnBlock`](AgentTurnBlock.md)），与用户气泡同一个形状。
  - 整轮展开时过程挂在从摘要行图标垂下的 1px 细竖线上：它表示归属，是“不画左边线”的例外。
  - 内容分“过程”和“结果”。批活折叠条（`nodeGroup`）在整轮收起时仍露在正文上方（`pinnedGroups`），不埋进“过程”里；只有批活没有其它过程时不再套一层整轮摘要。
  - 轮末汇总一行（[`AgentTurnFoot`](AgentTurnFoot.md)）在气泡外面：左边改动的文件，右边用时、tokens 与费用，常驻，都能点开明细。
- 最终回复之后的分隔线放在轮末汇总下方。一轮中途的分隔线（`processDividers`：压缩、重取开场、清空上下文等）在整轮收起时也显示，放在整轮摘要行与结果之间；展开时它们就在过程里，不重复。
- **插进来的消息**（`turn.inserted`，`source: "custom"`）：这一组就只有它，由 [`AgentInsertedEntry`](AgentInsertedEntry.md) 画一行信息条目、点开看全文的卡片；没有角色行，不在 `blocks` 里，所以不参与整轮收起。它是运行中最新的一组时，`status` 随运行状态，下面照常有带转圈的助手角色行，也就是“正在回复”的位置。它与前后的轮挨得近一些（下外边距 12px）。刚到的（消息时间比 `ctx.now` 早不超过 5 秒、晚不超过 1 秒，挂载时判一次）淡入，打开历史会话时挂上来的不播入场。
- **续接组**（`turn.continued`）：被插进来的消息拆开的同一轮的后一组。没有用户消息，有内容时重新出一次助手的角色行（头像、名字、模型、时间，与一轮开头那一行相同），没内容（只有分隔线、空回复）不画；整轮摘要与轮末汇总只算这一组自己。视图 key 取前一组的 key 加 `:after`，不看组首：流式时组首是 `live-N`，落盘后换成事件 id，按它取 key 会在回复落盘那一刻整组重挂、丢掉展开状态。
- **被拆开的前一组还有在跑的工具**：扩展可以在 assistant 事件之后、工具结果之前插入消息，这时前一组（后面只隔着插进来的消息）自己还有运行中的调用，状态照运行状态算：不收起、过程按运行中展开。
- 对话里还没有轮次时的分隔线（`leading`：空对话里先重取开场、清空上下文）单独成行，放在最前面，不画 Agent 的角色行与整轮摘要；只有这些线时这一轮没有 Agent 一侧。
- 开头不完整的轮次（用户消息在尚未加载的历史里）直接从 Agent 一侧开始；“更早的内容”由对话视图顶部的历史行表示。

## 交互

- 点击整轮摘要展开或收起过程；手动操作过的轮次不再跟随自动规则。
- 运行结束、整轮自动收起时，键盘焦点若在被收起的过程里，移到整轮摘要行。
- 投递状态未知的用户消息与 steer：“重新发送”发出 `message.resend`，“移除”发出 `message.dismiss`。

## 状态与过渡

- 整轮收起与展开、块内展开：见上文与 `AgentTurnBlock`、`AgentChainSummary`。
- 重发行：出现与消失的淡入淡出见 `AgentRetryNotice` 的“状态”。
- 插进来的那一组：收起与展开、悬停、淡入见 `AgentInsertedEntry` 的“状态”。续接组的角色行随组一起挂上来，不单独过渡。
- 插进来的消息在运行中到达：新一组挂上、前面的组按“已结束”重算整轮摘要，这些都是一次性的内容出现，沿用各块自己的过渡，不另加。

## 样式变量

- `--nb-agent-block-indent`：内容相对角色行的缩进，在根上声明为 33px（24px 头像加 9px 间距）；整轮展开时过程容器里改成 0px（由过程容器自带左缩进）。`AgentTurnBlock`、`AgentChainBlock` 读它。
- `--nb-agent-markdown-color`、`--nb-agent-markdown-size`：见 `AgentMarkdown`。

## 数据

```ts
type AgentConversationTurnProps = {
    /** 这一轮的消息，必填；由 splitIntoTurnGroups 切出，第一条是普通用户消息或开场内容。 */
    messages: readonly MessageView[];
    /** 对话视图的 ctx，必填；读取运行状态、历史、Workflow、分支、会话与交互许可，node 组件也会拿到它。 */
    ctx: AgentConversationContext;
    /** 必填；回复里 Markdown 的图片经 resolveMarkdownAsset 换算，附件经 resolveAttachmentUrl 显示。 */
    services: AgentConversationServices;
    /** 必填；角色、工具渲染器与消息操作从这里取。 */
    registry: AgentViewRegistry;
    /** 是否最新一组，必填；最新一组跟随运行状态。 */
    latest: boolean;
    /** 它后面的组是否都是插进来的消息（最新一组自己也算）；“最新一轮出错或停止时默认展开”与前一组还有在跑的工具按它判断。缺省同 `latest`，没有插进来的消息的宿主可以不传。 */
    latestSpoken?: boolean;
    /** 是否第一轮，必填；历史未加载完时第一轮可能开头不完整，此时不计算用时。 */
    first: boolean;
    /** 对话视图的 processDisclosure；"live" 时运行中与等待回答的这一轮里思维链与工具组默认展开。默认 "collapsed"。 */
    processDisclosure?: "collapsed" | "live";
};

type AgentConversationTurnEmits = {
    /** 用户意图，原样转交宿主。 */
    (e: "action", action: ViewAction): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。

## 隐藏通道理由

`state:local`：整轮是否被手动展开或收起（未操作时跟随默认规则，所以运行结束时自动收起）。块内的展开状态由 `AgentTurnBlock` 自持。父组件用含会话 id 的 key 挂载每一轮，切换会话时这些状态随组件一起重建；开头不完整的轮次补上用户消息后沿用原来的 key，状态不丢。
