---
标签: [state:local, state:inject, env:timer]
别名: ["写作胶囊"]
---

# DraftCapsule

稿面上缘的写作胶囊（[`writing/pipeline.md`](../../../../../../../docs/specs/writing/pipeline.md) 的“窗口里的写作”）：这一章在写、停下了或写好还没采用时浮出来，别的时候什么都不画。外形是 nb-workflow-ui 的 `WorkflowRunCapsule`。

## 数据

```ts
type Props = {
    session: WritingSession;
    /** 正在编辑的文件；没有为 null。 */
    address: string | null;
};
```

没有事件、插槽与 expose。

## 布局

绝对定位在挂它的那条零高度的边里，离上缘 8px、居中，不推正文；胶囊以外的地方不接指针。进出时淡入并从上方落下 8px，减弱动效时只淡入。稿面窄于 520 像素时不画进度链与档位，状态与按钮一直在。

## 交互

- 在跑时：迷你链、已用时、“停在这一稿”、打开运行视图。
- 写好或停下、手里有稿子时：“看稿”打开运行视图，叉收起这一次的提醒；收起只在本窗口有效，稿子仍在运行视图里。
- 换到别的章跟着换；同一章只看最近一次写作。

## 隐藏通道理由

- `state:inject`：读窗口的翻译端口。
- `env:timer`：还在写时每秒更新一次已用时。
