---
标签: [state:local, state:inject, env:timer]
别名: ["设定", "词条博物签", "Chapter Canon"]
验证入口: ChapterCheatView
---

# ChapterCanonPane

“本章剧情”的独立「设定」页签（词条博物签）：把这一章正文、节拍与在场背景涉及的非人物世界观设定按三层归拢，提供即时全书检索、无底槽分类筛选与正文双向定位。人物与伏笔各有专页，这里不重复列出。

## 布局与交互

- **顶栏工具区**：紧凑单行搜索框（`Input`，带清除按钮）实时筛选全书非人物设定；下方是无灰底槽单行分类芯片条（`全部` + 动态存在的种类色点芯片 + `更多` `DropdownMenu`），切换筛选零水平挪位；窄栏（240px）自动隐藏次要芯片并收进 `更多` 菜单。
- **默认三层结构**：
  1. **本章出场**：正文设定词命中（带暖赭「正文 ×N」定位按钮，点击在左侧正文循环跳到各处命中并柔光高亮）与节拍/粗纲关联。空章或无命中时给出清晰引导与「去设定场景新建设定 ↗」。
  2. **在场背景与常驻规则**：在场人物当前所在地/关联组织与全书常驻「世界规则」。
  3. **全书其余设定（N 条）**：默认折成一行速查条（附前四条词名预览），点击展开；本章出场为 0 时自动展开。
- **博物纸签卡片**：素净纸面（无左竖色条），常态显示种类色点、衬线词名、别名、来源/命中次数与一句话简介；点击平滑展开结构化字段、世界规则代价与底部操作（「在正文定位」与「去设定场景编辑 ↗」）。
- **正文双向联动**：通过 `expose` 暴露 `focusEntry(ids)`，当作者点击左侧正文里的设定高亮词且本页签可见时，自动展开并柔光脉冲高亮对应词条卡并滚入视野。

## 数据

```ts
type Props = {
    data: ChapterCanonData | null;
    phase: ReadPhase;
};
type Emits = {
    (event: "locate-prose", payload: {entryId: string; hit: ProseTermHit; index: number; total: number}): void;
    (event: "open-entry", entryId: string): void;
    (event: "new-entry"): void;
    (event: "retry"): void;
};
type Expose = {
    focusEntry: (ids: readonly string[]) => boolean;
};
```

无插槽。

## 状态

- 读取中显示占位条；读取失败显示提示与重试按钮；空章展示常驻规则、全书设定速查与新建入口；搜索无结果提示清空或新建。

## 隐藏通道理由

- `state:local`：搜索词、分类筛选、各词条展开状态、全书其余设定折叠状态、正文定位游标与双向联动脉冲高亮 id。
- `state:inject`：经 `usePlotText()` 取翻译端口。
- `env:timer`：正文点击联动右侧词条卡后 2 秒自动收起高亮脉冲，卸载时清除定时器。
