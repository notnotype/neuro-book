---
标签: [state:inject]
别名: ["工具详情", "Tool Detail"]
---

# AgentToolDetail

思维链里一次工具调用展开后的内容。它按工具名向注册表查渲染器：渲染器登记了 `detail` 组件（常用工具的适配）时用它；没有组件而给了 `diff` 时画成一段 diff，标题是渲染器的单行摘要；都没有、或 `diff` 这次给不出（返回 null）时显示底层原始数据，开发者据此对照调用：

- “参数 · 工具名”：参数的 JSON，两空格缩进。
- “结果”：结果正文；只公开了预览时末尾提示（结果带图片且正文为空时不画空结果块）。
- “结构化结果”：结果带 `details` 时显示它的 JSON。
- 还没有结果时一行淡色“还没有结果”。

结果带 `images`（例如外部对话经 MCP `read` 读取了作品图片）时，在正文下方排一行固定尺寸（88×88）的图片缩略图，经 `services.resolveAttachmentUrl` 取地址（返回 `null` 时显示不可用占位），点击发出 `image.preview` 打开原图预览，按下缩放过渡取 `--motion-fast` 与 `--ease-layout`。

调用出错时，最上方以危险色显示错误信息。宿主按失败码写了给用户的一句（`failure`）时，第一行是这一句，工具交回的原文（多半是写给模型看的）在它下面、用次要文字色；没有时第一行就是原文。下面照常显示适配内容或原始数据；有适配但出错且没有结果时（适配内容无东西可画），改为附上原始参数，方便看是什么参数导致的。

调用带 `approvedBy`（宿主写好的放行来源，例如“放行：会话自己的目录”）时，不论上面走哪一支，最后一行是它，淡色小字，长了折行；没有就不画。详情开着时才到的，这一行连高度一起过渡（见下面“状态”），首次挂载不做动画。按什么写见 docs/specs/agent/conversation.md 输出 64。

内置适配：`read` 用 `AgentFileContentDetail`（带行号的文件内容），`bash`、`execute_sql` 用 `AgentCommandDetail`（命令与输出）；`edit`、`write`、`apply_patch` 由登记项给出 `diff`。

## 数据

```ts
type AgentToolDetailProps = {
    /** 要展开的调用，必填。 */
    call: ToolCallView;
    /** 对话视图的 ctx，必填；原样传给适配组件。 */
    ctx: AgentConversationContext;
    /** 必填；原样传给适配组件。 */
    services: AgentConversationServices;
    /** 必填；按工具名查适配组件。 */
    registry: AgentViewRegistry;
};

type AgentToolDetailEmits = {
    /** 适配组件发出的 action，原样往上交。 */
    (e: "action", action: ViewAction): void;
};
```

没有插槽和 expose。未声明的 attribute、`class` 与 `style` 落到根节点。根上带 `data-tool-call-id`（调用的唯一身份：取 `invocation`，没有时取调用 id；调用 id 只在同一条回复里不重复，按它找会在两条回复间撞上），放行来源一行带 `data-tool-approved-by`；有子调用时子调用的详情另起一个根，按各自的身份找（子调用的 id 就是它的 `invocation`）。适配组件是宿主组件，接收 `ToolComponentProps`（这次调用、ctx、服务与界面语言），只发 `action`。

## 状态

- 放行来源一行：有无随 `approvedBy` 变。到达时用 nb-ui 的 `Collapsible`（不给触发器、只用受控的 `open`）出现，属性是 `height` 与 `opacity`，时长 `--motion-move`，缓动 `--ease-layout`（关键帧与裁切规则在 nb-ui 的 `Collapsible.md`）；下面的内容滑开，不跳一行。减弱动效时 `--motion-move` 为 0，直接出现。首次挂载时已有这一行的不播放。这一行的上间距在行自己里（`padding-top`），根上抵掉它前面的 6px 间距，没有放行来源时底下不多出空白。
- 其余各块没有出现与消失：详情本身是否展开由上一层（`AgentToolStepRow`）管。
