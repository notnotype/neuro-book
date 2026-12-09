---
标签: [state:local]
---
# InsertedEntryDraft（w00032 t49 第 1 轮静态稿）

插进对话的一条消息的两种画法，由 `InsertedConversationDraft` 摆进对话；布局、交互与状态见那份 `.md`。

## 数据

```ts
type Props = {entry: {id: string; icon: string; label: string; text: string; modelVisible: boolean}; variant: "line" | "card"; services: AgentConversationServices; english?: boolean; initiallyOpen?: boolean};
```
