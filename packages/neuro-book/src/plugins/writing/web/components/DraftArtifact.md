---
标签: [state:local, state:inject]
别名: ["候选稿"]
---

# DraftArtifact

运行视图里的候选稿（[`writing/pipeline.md`](../../../../../../../docs/specs/writing/pipeline.md) 的“窗口里的写作”）：正在写时跟着模型出字；写好后看一稿，和它的上一稿比改了哪里。

## 数据

```ts
type Props = {
    session: WritingSession;
    handle: WorkflowRunHandle;
};
```

没有事件、插槽与 expose。看的是哪一稿记在 `session.draft(handle)` 里，与 [`DraftActions`](DraftActions.md) 共用。

## 布局

上面一行是版本选择下拉（多于一稿时用 `Select` 展示版本名与回退标记，只有一稿时直出名称）与一句数字（改了几处、留住几句；要了审修却没审完的稿子还写“没审完，要你过目”，只写一遍的不写），下面是一栏正文，用编辑器正文的字体。改动写在同一段里：删掉的字划掉、淡红底，补上的字淡绿底；改动上下各留一段、有留住的原句的段照写，其余没改的段折成一行，点了展开。没有可比的一稿整篇照写。

审校时留住的原句换成楷体，句尾一枚“留”字小印。中文不用斜体。

## 状态

正在读、没读到（给“重试”）、正在写。被回退的一稿仍可以看，版本名后写“已回退”。

## 隐藏通道理由

`state:inject`：读窗口的翻译端口。
