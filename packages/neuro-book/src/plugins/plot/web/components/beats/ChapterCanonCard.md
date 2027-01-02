---
标签: [state:inject]
验证入口: ChapterCheatView
---

# ChapterCanonCard

`ChapterCanonPane` 内部复用的单条「词条博物签」卡片，统一渲染检索结果、本章正文命中、节拍关联、在场背景与全书其余设定五处词条，消除重复模板并确保键盘焦点环与展开字段一致。

## 输入与事件

- `entry`：归一后的 `CanonSpecimen`；
- `prose`：可选正文命中卡（存在时顶部渲染暖赭石「正文 ×N」定位按钮，展开底部渲染「在正文定位」按钮）；
- `sourceTag` / `reason`：非正文命中的来源微标与本章关联原因；
- `kindColor` / `kindShort`：种类色点变量与短名；
- `expanded` / `linked`：展开态与正文双向定位脉冲高亮态；
- 事件：`toggle`、`locate`、`open-entry`。
