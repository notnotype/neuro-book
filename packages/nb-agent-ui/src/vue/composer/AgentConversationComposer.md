---
标签: [state:local, env:portal, state:inject]
别名: ["输入框", "对话输入框", "Composer"]
---

# AgentConversationComposer

对话视图底部的输入框：编辑器加一行工具栏。编辑器由宿主注入（形状见核心的 `ports.ts`，neuro-book 注入 `nbook.markdown` 的 `PromptEditor`，合同见 [`ui/prompt-editor.md`](../../../../../docs/specs/ui/prompt-editor.md)），引用、技能、命令、附件、粘贴块都按“文字写法”写进文字；没有注入时是包内的普通文本框 `PlainPromptEditor`，这时不显示“添加附件”、没有 `/` 命令菜单。本组件负责把编辑器的按键与事件翻译成对话视图的 action（发送、steer、followup、停止、命令、附件），并放上模式、模型与思考档位等运行设置。它不持有任何会话数据，草稿、附件状态、待发消息全部来自 `ctx`，用户意图全部以 `action` 交给宿主。

行为合同见 [ui.agent-conversation-view](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”。

## 布局

自上而下：待发消息、非模型类可用性说明、拒收提示、独立悬停的模型故障轻浮纸签（按需）、输入框外框。

- **待发消息列表**：`ctx.composer.queued` 不为空时由 [`AgentQueuedMessages`](AgentQueuedMessages.md) 显示在外框上方。它的“取出来改”“删除”“继续”依次发出 `queued.edit`、`queued.remove`、`run.continue`，点“继续”后焦点回编辑器；“继续”在停止中、宿主正在继续（`interaction.continuing`）、存在未解除的模型故障（`profile-unavailable` 或 `composer.fault`）、`availability` 不是 `ready` 或不允许发送时不可用，悬停写原因。
- **说完再换**：`ctx.composer.handoffQueued` 不为空时，外框上方一行“说完这一条后自动换用 某模型”，右端“不换了”发 `model.handoff {choice: "unqueue"}`。
- **非模型类可用性说明**：`availability` 不是 `profile-unavailable` 且有 `message` 时（已归档、打开失败，以及 `ready` 时的模型能力提示）在外框上方画一行淡色说明加恢复动作按钮，点按钮发 `availability.act`。
- **拒收提示**：添加的附件被拒收时，外框上方一行淡色说明，右端可关闭；发送或宿主换了草稿时也会消失。
- **独立模型故障纸签与输入框外框**：外框是一张微微抬起的纸卡：窗口圆角（`--radius-window`，对话视图里 14px）、淡描边、柔影与输入底色，焦点在框内时描边换成焦点色加一圈很淡的光环，只读时用只读底色；框内的控件用 `--radius-control`（8px）：模式与审批平时没有底色，悬停才浮出淡底；模型触发器是一枚浅底细边的铭牌，与消息头的模型铭牌同一种画法；发送键与它齐平，都是 28px；外框自身始终保持纯净完整。`availability` 为 `profile-unavailable`（模型解析失败）或宿主给出 `composer.fault`（发话后遇到密钥被拒、额度用完等模型故障）时，在外框正上方悬停独立的 [`AgentNoticeCard`](AgentNoticeCard.md) 极简单层轻浮暖纸签（两者之间留 `10px`、窄屏 `8px` 呼吸间隙，随 `nb-ui-expand` 展开或收起，恢复时输入框外框自身 `0px` 跳动），同时向工具栏右下角的模型选择器透传 `faultTone` 点亮克制语义小圆点与淡描边，引导就地切换可用模型。外框内是编辑器（不带自己的外框，附件条在正文上方）和工具栏。
- **工具栏**：左边是“这一轮能做什么”：前置的登记按钮（`placement: "leading"`）、`+` 菜单（添加附件与 `@`、`$`、`/` 触发符，按实际可用的列；单行版式没有）、放在 `+` 后面的登记按钮（`placement: "after-add"`，例如表情；单行版式里并入前置按钮）、Agent 模式按钮（图标加名称；不是第一种模式时用强调色）、审批模式下拉（模式不是第一种时变淡，全部放行保留红色）、其余登记按钮。右边是“谁来答、发出去”：模型与思考档位（有模型角色时是带面板的 [`AgentRoleModelPicker`](AgentRoleModelPicker.md)，没有时是下拉 [`AgentModelPicker`](AgentModelPicker.md)）、发送或停止。展开按钮在外框右上角，发送上方。窄于 460px 时两个模式只留图标（名称在悬停提示与读屏名里），窄于 360px 时再收掉按钮之间的空，把宽度让给模型名；左边的按钮不收缩，放不下时截断的是模型名。
- **单行版式**（`layout: "inline"`）：外框里只有一行，依次是前置的登记按钮、编辑器、控件（模式、其余登记按钮、模型与思考档位、上下文大小 [`AgentContextMeter`](AgentContextMeter.md)、展开、发送）。正文长高时只有编辑器长高，控件留在右下。输入框宽度小于 520px 时控件整排折到正文下面、靠右，前置按钮留在正文前。展开后编辑器撑满外框，控件仍在右下。上下文大小只在这个版式里画，`ctx.usage.contextLimit` 为空或 `contextTokens` 为 0 时不画。允许登记附件或出现模型故障眉区时（单行没有附件条与框顶眉区的位置）退回两层版式。
- **高度**：平时编辑器随内容长高，最多约 200px，超出后内部滚动。展开后输入框占父元素高度的 55%（最多 560px），编辑器撑满外框，消息流让出高度。
- **`390×844`**：结构不变，模式按钮只留图标；单行版式的控件折到正文下面。

## 交互

发送与按键（编辑器聚焦时）：

| 操作 | 空闲 | 运行中 |
|---|---|---|
| 回车（展开时换行） | `composer.submit`，`delivery: "prompt"` | 允许补充说明时 `delivery: "steer"`，否则允许稍后发送时 `"followup"`，否则不发 |
| Ctrl/⌘+回车 | `delivery: "prompt"` | 允许稍后发送时 `delivery: "followup"`；否则展开时按回车的规则发（展开时回车是换行），不展开时不发 |
| 发送按钮 | 同回车；可以继续（见“状态”）且正文为空时是继续按钮，发出 `run.continue` | 正文为空且允许停止时是停止按钮，发出 `composer.stop`；否则同运行中的回车 |
| 停止旁的下拉箭头 | 无 | 停止按钮出现且 `interaction.stopClearing` 不为空时接在它右边；菜单里只有“停止并清空待发消息（N 条）”，选中发出 `composer.stop {clearQueue: true}`，焦点回编辑器 |
| Shift+Tab | 切到下一种模式，发出 `mode.set` | 同左 |

- 正文去掉首尾空白后为空时不发送。有附件还在上传、上传失败，或宿主给出了 `composer.sendBlockedReason`（例如草稿含图片但当前引擎或模型不支持看图）时也不发送，发送按钮不可用并在悬停提示里说明，输入框与模型选择照常可用。正文以 `/名称` 开头、名称是登记的输入框命令或宿主给的插件命令（`interaction.slashCommands`，列在登记的命令之后，与登记的命令同名的不列）时，发出 `command.run {name, argsText}`（`argsText` 是名称之后的文字，去掉首尾空白），不发 `composer.submit`。
- 发送后不自行清空：宿主受理后给出新版本的空草稿，失败时文字不会丢。每次编辑发出 `composer.draftChanged`。
- 触发字符取自登记的输入框触发字符。`/` 位于正文开头时，菜单列出登记的命令与之后的插件命令（名称、说明与参数提示），按名称过滤；其余情况的菜单来自 `services.resolveTriggerMenu`；宿主没有提供它时只把 `/` 交给编辑器，别的触发字符不打开菜单；正文中间打 `/` 时菜单只说明命令要写在开头。菜单每次从关到开发出 `menu.opened`；确认宿主菜单里的一项、标签插入之后发出 `menu.selected {trigger, id}`。菜单项可以带行尾的状态图标（`status`）。
- 附件：编辑器的 `attachment-add`、`attachment-retry`、`attachment-remove` 依次发出 `composer.attachmentAdded`、`composer.attachmentRetry`、`composer.attachmentRemoved`。“添加附件”（仅允许图片时为“添加图片”）打开文件选择，选中的文件插在光标处，与粘贴相同。`interaction.canRegisterAttachments` 为真时接受文件与图片；只设 `interaction.canRegisterImages` 为真时只接受图片、拒绝非图片文件。被拒收时显示提示：会话不能添加图片、会话不能添加文件，分别说明。
- 点击正文里的标签或附件卡片：引用与选区发出 `reference.open`，技能发出 `skill.open`，文件发出 `attachment.open`，图片发出 `image.preview` 的 action，由对话视图打开原图预览；规则与已发送消息相同。
- 模式按钮点击与 Shift+Tab 相同；模型与思考档位在下拉或浮层里选，发出 `model.set`、`thinking.set`；浮层里标星发出 `model.star`。不允许修改运行设置时三者都禁用。`interaction.canManageModels` 为真时下拉末尾有“管理模型…”，发出 `model.manage`。既不允许登记附件也不允许添加图片时下拉不标“不支持图片”。
- 换模型接着聊：`ctx.composer.handoff` 不为空时，在模型故障纸签的那个位置画 [`AgentModelHandoff`](AgentModelHandoff.md)，每个按钮发 `model.handoff {choice}`；走到哪一步、写什么都由宿主给。它在时故障纸签让位，收走后回来；`handoffQueued` 是同一位置的一行，与故障纸签可以并存。几样之间换来换去时，高度从旧的接到新的。
  - 确认与失败时点返回，收起浮签并重新打开选模型浮层；回复中、等批准时的“先不换”与 Esc 只收起。浮签还在时点模型按钮，先发 `back` 再打开浮层；`settling` 与 `moving` 时模型按钮停用。点别处、在输入框里打字都不收起它。
  - 刚出现时焦点到浮签；换了一步，焦点还在签上才跟到新按钮。收走后焦点回到模型按钮；“先去处理”的焦点由对话视图带走。
- 登记的工具栏按钮点击后发出各自的 action；带 `trigger` 的按钮（例如 nb-story 的 `+`）不发 action，而是让编辑器聚焦到末尾、插入这个触发字符并打开它的菜单（编辑器的 `openTrigger`：前一个字不是空白或标点时先补空格）；带 `popover` 的按钮（例如表情）在按钮旁开 nb-ui 的 `AnchoredPopover`（下方放不下时翻到上方），里面是它交回的组件，交给组件 `insert(text)`（经编辑器的 `insertText` 插在光标处）与 `close(options?)`（关上；缺省焦点回编辑器且光标不动，编辑器的 `focus("keep")`，`restoreFocus: false` 时不抢焦点）；按钮带 `aria-expanded`，按下时不夺焦点（面板不会先失焦关上），再点一下关上；只读时关上；弹层的代码加载失败时不开。同时只开一个弹层。
- 展开/收起只改变高度与回车的含义，不改变正文；切换后焦点留在编辑器。
- 停止的下拉箭头与停止按钮同为危险色、拼成一个按钮，随停止按钮出现与消失；它是独立的按钮（读屏名“更多停止方式”，`aria-haspopup="menu"`、`aria-expanded`），用 nb-ui 的受控 `DropdownMenu` 打开。停止中用 `aria-disabled` 不可用、不打开菜单（保留焦点）；`stopClearing` 变空或停止按钮消失时菜单关上。菜单关上时焦点回编辑器（光标不动）：停止按钮随运行收口一起消失，焦点留在触发器上会掉到页面上；点菜单外面关上的不抢，焦点随用户点的位置。

## 数据

```ts
import type {AgentConversationContext, AgentConversationServices, AgentViewAction, AgentViewRegistry} from "@notnotype/nb-agent-ui";
import type {ViewAction} from "@notnotype/nb-agent-ui/vue";

type AgentConversationComposerProps = {
    /** 必填，只读。用到 composer、interaction、availability、run。 */
    ctx: AgentConversationContext;
    /** 必填（其中各项可选）。用到 resolveTriggerMenu 与 resolveAttachmentUrl（附件缩略图）。 */
    services: AgentConversationServices;
    /** 必填。用到 commands、triggers、toolbarButtons 三个扩展点。 */
    registry: AgentViewRegistry;
    /** 版式，默认 "stacked"；"inline" 见“单行版式”。 */
    layout?: "stacked" | "inline";
    /** 在追问一件派出去的活（标题）；见“追问一件活”。默认 null。 */
    followUp?: {readonly title: string} | null;
};

type AgentConversationComposerEmits = {
    (e: "action", action: ViewAction): void;
    /** 编辑器里按了 Esc（补全菜单开着、输入法组字时编辑器自己处理，不发）；视图往上转成自己的 `escape`。 */
    (e: "escape"): void;
};

type AgentConversationComposerExpose = {
    /** 打开选模型：有角色时开浮层，没有时把焦点放到下拉的按钮上（出错气泡的“换模型”）。 */
    openModelPicker(): void;
    /** 聚焦编辑器，光标在末尾。 */
    focus(): void;
    /** 插入一段文字：焦点在输入框里时插在光标处，不在时插在末尾，之后焦点在输入框。会话还在加载时先记下、可写后插在末尾（交回 true）；别的只读不插，交回 false。 */
    insert(text: string): boolean;
};
```

没有插槽。未声明的 attribute 落到根元素上。根元素带 `data-agent-composer`，只读时另带 `data-readonly`：宿主据此判断指针下是不是一个能写的输入框（例如接拖进来的引用）。有继续态（`composer.resume` 不为 null）时根元素另带 `data-resume`，值是 `composer.resume` 的字符串，没有时不带。宿主在根上设 `data-agent-reference-drop` 时，外框画成落点（有东西拖在上面、放下就插进来），颜色与工作台的落点相同，边框与底色随它过渡（`--motion-fast`）。

## 状态

- **正在继续**（`interaction.continuing`）：宿主执行一次继续的几步之间，发送键与待发消息列表的“继续”不可用，编辑器照常可写、不失焦。
- **可以继续**：空闲，且 `composer.resume` 不为 null（`"interrupted"` 上次运行被中断，`"error"`、`"error-fix"`、`"error-wait"` 上一轮出错，后两种是要先处理、要稍等的出错；缺字段按 null）或待发消息列表里有暂停的条目。这时正文为空的回车与发送按钮都发出 `run.continue`，写了字照常发送（宿主据此一起放行）。运行中有暂停的条目时按运行中的规则，只有待发消息列表头行的“继续”。
- **模型故障态**（`availability` 为 `profile-unavailable` 或 `composer.fault` 不为空）：输入框**不进只读**，已打好的草稿文字与附件照常可编辑、可增删，模型选择器与不依赖当前故障模型推理的斜杠命令（`/model`、`/new`、`/clear`、`/reload`、`/fork`、`/rename`、`/mode` 及不带正文的 `/plan`）照常可用；普通发话与依赖模型的命令停用发送键与继续键，并在悬停提示中写明故障标题（没有标题时写说明）。内嵌眉区随 `nb-ui-expand` 过渡展开或收起（高度消费 `--motion-move`、透明度消费 `--motion-fast`、缓动消费 `--ease-layout`）。
- **占位文字**按顺序取第一个：`availability` 为非可编辑的不可用状态（如 `archived`、`load-error`）且有说明时写原因（有 `title` 写 `title`，否则写 `message`）；可以继续时按中断、出错的三档（普通、“处理后”、“稍等片刻”）与暂停的待发消息各写一句，暂停的话与出错同时时三档出错共用合起来的一句；运行中按下一条；其余是“输入消息，回车发送”。
- **运行中**（含等待回答与停止中）：投递按 `interaction.canSteer`、`canQueue`：回车在允许补充说明时为 steer，否则在允许稍后发送时为 followup；Ctrl/⌘+回车只在允许稍后发送时为 followup。两者都不允许时能写不能发，发送键禁用、标题“运行结束后发送”；登记的 `/` 命令照常执行，这时标题是“发送”。占位文字按允许的组合四选一。正文为空时发送按钮变为停止。
- **只读**（`availability` 既不是 `ready` 也不是 `profile-unavailable`，或不允许发送）：编辑器只读，添加附件、发送不可用；运行中允许停止时停止按钮仍可用。原因写在外框上方（见布局）与占位文字里。
- **展开**：见布局。
- **追问一件活**（`followUp` 不为 null）：外框上方一行“追问‘标题’”（`data-composer-follow-up`），右端 ✕（`data-composer-follow-up-end`）发 `work.followUpEnd`。这时只发文字：不按主对话的运行状态换停止、继续与排队，没有 `/` 等触发菜单，不接附件；回车与发送按钮把去掉首尾空白的正文以 `work.followUp {text}` 发出，空的不发；占位文字换成“想让它改查什么，直接说”。发出后同样不自行清空，由宿主换草稿。
- 没有自己的加载中与出错状态：附件的上传状态由编辑器显示。

## 不支持

- 上传、登记附件、执行命令、保存草稿与输入历史：都由宿主根据 action 完成。
- 编辑或删除待发消息：没有对应的 action。

## 隐藏通道理由

- `state:local`：是否展开、拒收提示。都是纯界面状态，切换会话时不保留也不影响会话数据。
- `env:portal`：模型与思考档位的下拉与面板都渲染到 `body`。
