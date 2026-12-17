---
标签: [state:local, state:inject]
---

# ResearchPanel

独立研究 Bot：对话追问（回答附带检索过程）和 `memory/` 三个记忆文件的在线编辑。首页的侧栏和精读弹层里的研究栏用同一个组件、同一段对话。

保存记忆文件带读到时的内容哈希；文件被别处改过时不覆盖，重新载入最新内容。

## 数据

```ts
interface Props {
    session: ResearchSession;
    memory: MemoryPort;
    /** 正在读的标题；有它时输入框上方显示、并随问题一起发出。 */
    context?: string;
}
type Emits = {
    close: [];
    saved: [];
    conflict: [];
    failed: [reason: string];
};
```

根元素带 `data-cosmos-research`；每条消息带 `data-cosmos-chat="<user|bot>"`，检索过程带 `data-cosmos-tool`。

## 隐藏通道理由

`state:local`：当前标签页和正在编辑的记忆文件只属于本面板。`state:inject`：读翻译端口。
