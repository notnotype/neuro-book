---
标签: [state:local, state:inject]
别名: ["历法编辑", "Calendar editor"]
---

# CalendarEditor

历法、第 1 天与模糊的词，在一处改、一次存（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 21 到 30）。时间轴与设置窗口的“故事时间”用同一份。

## 布局

顶上是返回、套用一份历法、表单与源文字切换；中间左边是月格（`CalendarMonths`），右边是第 1 天、纪年、闰年、一天怎么分与词（`CalendarRules`）；底下一条写现在存了会怎样，右端按外壳的 `--workbench-corner-reserve` 让开收着的写作搭子。窄的时候右边挪到下面。

## 状态与交互

- 每改一格就算一遍合不合法，错写在那一格旁边；不合法时存不了。
- 合法时问世界会弄坏几处，写在底下，点开逐条列出是哪一拍、原话与原因。知道会弄坏也能存，按钮换成“照样保存”。没算出来时写明、给“重试”，算出来才能存。
- 存着的历法不像样、一格一格放不下时，只给源文字。源文字是三项合在一起的 JSON；写得不对时换不回表单。
- 别处先改了：没动过的草稿跟着换；动过的留着，让作者选用别处那份，还是照自己改的存。
- 三项一起写，冲突时一项都不写。存好以后交出“改回上一份”。
- 有改动时返回会先问。

## 数据

```ts
type CalendarEditorProps = {settings: SettingsService; world: CalendarWorld | null; blocked?: string | null; back?: string | null; lead?: number; keep?: CalendarDraftSlot};
```

给了 `keep` 时没存的草稿放在那里：组件卸载再挂上接着改，存好或丢掉时清空；`keep.asking` 置真时弹出离开的那一问。不给就随组件丢掉。

事件：`close`；`saved(undo)`，`undo()` 把原来的三项存回去，没存成时交回原因；`update:dirty`。草稿与换算在 `../../calendar-draft.ts`，合不合法问 nb-time。

别的插件经 `CanonReads.CalendarEditor` 拿它，`settings` 与 `world` 已经绑好。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `state:local`：没存的草稿。
