---
标签: [state:local]
别名: ["时间轴工具条", "Timeline toolbar"]
---

# TimelineToolbar

时间轴唯一的一条工具条：在看的线、刻度、日期写法、年龄、问题、历法、撤销与重做、右栏开合。

## 布局与交互

- 线：有子线时是下拉，列出每条线、“建分叉”与“改这条线”；只有主线时换成一颗“建分叉”按钮。建不出来的线列着、停用并写原因。
- 刻度：宽屏与窄屏统一使用带日历图标的轻量下拉（`Select`），历法没有纪年时不列“纪”，最小单位是日时不列“时段”。
- 日期写法：“按故事第 N 天”开关（`Switch`）；未设故事起始日时停用，悬停与 `aria-describedby` 均写明原因。
- 年龄：弹层里勾人，一次最多四个；满了以后没勾的停用。
- 问题：没有问题时不画；点它打开右栏的“对不上”。

## 数据

```ts
type TimelineToolbarProps = {desk: TimelineDesk; narrow: boolean; sideOpen: boolean};
```

事件 `update:sideOpen`。

## 隐藏通道理由

- `state:local`：年龄弹层开着没有、正在找谁，关掉就不要了。
