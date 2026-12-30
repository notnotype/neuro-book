---
标签: [state:local, state:inject]
---

# ResearchPanel

独立研究 Bot：顶部以无底槽浮纸视图切换（`ViewSwitch`，带图标与等宽排布）在对话追问（回答附带检索过程）和 `memory/` 三个记忆文件的在线编辑之间切换。首页的侧栏和精读弹层里的研究栏用同一个组件、同一段对话。

记忆文件的草稿在 `state/memory-editor.ts`：关面板、收起研究栏、切页签和换文件都不丢。保存带读到时的内容哈希；别处改过时不覆盖、保留草稿并提示，再保存一次才覆盖。没读到过的文件不能保存。有改动时“重新载入”按钮写作“放弃改动”。

## 数据

```ts
interface Props {
    session: ResearchSession;
    /** 两处研究栏共用的草稿。 */
    editor: MemoryEditor;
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

根元素带 `data-cosmos-research`；每条消息带 `data-cosmos-chat="<user|bot>"`，检索过程带 `data-cosmos-tool`。记忆页签里编辑框带 `data-cosmos-memory-editor`，文件按钮带 `data-cosmos-memory-file` 与 `data-changed`，冲突与读取失败的提示带 `data-cosmos-memory-conflict`、`data-cosmos-memory-failed`。

## 隐藏通道理由

`state:local`：当前标签页只属于本面板。`state:inject`：读翻译端口。
