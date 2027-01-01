---
标签: [state:local, state:inject]
别名: ["待发消息", "排队消息", "排队区", "Queued Messages"]
---

# AgentQueuedMessages

输入框上方的待发消息列表：还没交给 Agent 的话，补充说明与稍后发送两种都算。就绪的话（补充说明在这一步结束后插入，稍后发送在这一轮结束后发出）等运行来取；暂停的话（运行被停、出错或没能接着开时留下的）不会被取走，等人放行。每条一行，让用户知道刚才按下的回车没有丢，也知道哪几条停住了、为什么。行为合同见 [ui.agent-conversation-view](../../../../../docs/specs/ui/agent-conversation-view.md) 的“输入框与待处理区”（待发消息列表）。

## 布局与交互

- **头行**：有暂停的话时出现在列表上方：暂停图标（提醒色）、“已暂停 N 条待发消息”（英文按单复数分写）、原因（暂停的原因不止一种时取第一条的原因加“等”；先截断原因，“继续”完整保留）、“继续”按钮。另有一处读屏可见的状态播报区，没有待发消息时也在页面上（根元素这时不占位），头行出现与条数变化时改它的文字，读屏才会播报。
- **每条一行**：左侧小标签，后面是正文第一行（淡色，过长截断，悬停给全文），右端是“取出来改”与“删除”。
  - 标签：有 `author`（别的会话或插件发的）时是它的图标与名字（次要色），最长约 12 字宽，截断；否则补充说明用回车箭头图标，稍后发送用列表图标（强调色）。暂停的行标签变淡。
  - 暂停的行用虚线边框、透明底，读屏名称是“已暂停：<正文第一行>”。
  - `editable` 为 `false`（不是自己发的）时没有“取出来改”，“删除”照常。
- **收起**：就绪的行最多显示 3 条，更多的收成一行“还有 N 条”按钮，点开后全部列出（列表限高、内部滚动），再点收起；就绪的行降到 3 条以内时自动收起。留着的行不受这个上限：它们不会被运行取走，收起了就处理不到。
- **紧凑**（`compact`）：放在宿主自己的框里时用，例如稿纸上的行内编辑器。没有底色与边框，一行 26 像素；图标一列、标签一列，列宽由宿主的 `--acv-queued-icon`、`--acv-queued-label`、`--acv-queued-gap` 定，好与旁边的行对齐。叫法、图标与动作不变。
- 点“取出来改”发 `edit`，点“删除”发 `remove`，点“继续”发 `continue`。`continueDisabled` 有值时“继续”不可用（`aria-disabled`，仍可聚焦，点了不发），悬停给出原因。

## 数据

```ts
import type {Text} from "@notnotype/nb-ui/text";

interface AgentQueuedMessagesProps {
    /** 必填，按缓冲区的顺序；为空时只留不占位的播报区。 */
    queued: ReadonlyArray<{
        id: string;
        text: string;
        delivery: "steer" | "followup";
        /** 别人发的：标签换成它的图标与名字。 */
        author?: {label: Text; icon: string};
        /** false 时没有“取出来改”；缺省可改。 */
        editable?: boolean;
        /** 有值即暂停的话，`reason` 是头行的原因。 */
        held?: {reason: Text};
    }>;
    /** “继续”为什么不可用；null 或不写时可用。 */
    continueDisabled?: Text | null;
    /** 缺省 false。 */
    compact?: boolean;
}

type AgentQueuedMessagesEmits = {
    (e: "edit", id: string): void;
    (e: "remove", id: string): void;
    /** 放行暂停的话：与输入框空着回车继续是同一个动作，由输入框翻成 `run.continue`。 */
    (e: "continue"): void;
};
```

本地状态只有“还有 N 条”展开与否。“继续”发出后焦点交给谁由使用方定（待发消息列表随后可能整块收起，按钮接不住焦点）；输入框交给编辑器。没有插槽与 expose。未声明的 attribute 落到根元素上。
