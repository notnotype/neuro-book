---
标签: [state:local]
---

# StoryBeatArrangePovEdit

停靠在章节编排画布右缘的新建与编辑视角窗口，与编辑一拍窗口共用 `.sba-edit-dock` 停靠容器且彼此互斥，不遮挡顶部章号条与底部因果浮条。

## 布局

- 使用 `nb-ui` `FloatingWindow`（`kind="视角"`、`flush`、`closable`、`show-cancel`），标题栏内嵌行内 `Input` 编辑视角名称。
- 主体字段沿用第 16 轮定稿：关联类型（人物 / 地点 / 主题）、关联对象、起始章、退役章、轨道色（8 色 `ColorSwatches`）。
- 编辑已有视角时底部带“删除视角”与“并进另一个视角…”操作区；删除被拒时展示红色提示条“第 N 章等 K 段用着这个视角”，并自动展开并入目标选择。

## 交互

- 新建模式下自动挑下一个尚未使用的默认轨道色；名称为空时禁用确认按钮。
- 确认发射 `create` 或 `save`；点“删除视角”发射 `delete`，点“合并并删除”发射 `merge`（由宿主一步提交进入共用撤销栈）。

## 数据

```ts
interface StoryBeatArrangePovEditProps {
    open: boolean;
    dock: string;
    width?: number;
    maxHeight?: number;
    idx: BeatIndex;
    povId: string | null;
    chapters: readonly BeatChapter[];
    deleteRefusal?: string | null;
    saveError?: string | null;
    peopleOptions?: readonly string[];
    placeOptions?: readonly string[];
    mergeOpen?: boolean;
}
```

## 状态与边界

- 书里只有一个视角时隐藏“并进另一个视角…”。
- 起始章与退役章均支持置空（“不限” / “未退役”）。

## 隐藏通道理由

`state:local`：持有当前未提交表单草稿与脏态比对快照。
