---
标签: [state:local, state:inject, env:timer]
别名: ["历法编辑", "Calendar editor"]
---

# CalendarEditor

历法、故事起始日与时间词，在一处改、一次存（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 21 到 30）。时间轴与设置窗口的“故事时间”用同一份。

## 布局

顶上是返回、月历／年历／原始 JSON 三种看法、撤销与重做、“历法模板”；底下一条写现在存了会怎样，右端按外壳的 `--workbench-corner-reserve` 让开收着的写作搭子。两条都不动，中间自己滚。

- 月历：上面是这一年与各月（`CalendarYearBar`），左边一页月历（`CalendarMonthSheet`），右边是故事起始日与三张收着的规则纸卡（`CalendarRules`）。容器不到 1020 像素时右边挪到下面。
- 年历：同一条年，下面一月一张小月历（`CalendarAlmanac`）。
- 原始 JSON：浮起纸卡里的三项合并 JSON。

整页铺在洁净纸面（`--panel-surface`）上，与编辑区活动标签页零断层衔接，各功能模块各自浮起为温润微底纸卡（`.cal-card`）。容器不到 560 像素时三种看法自己占第二行。模板那一架（`CalendarStarter`）在最上面展开，下面照样能改；面板与抽屉展开收起消费 `nb-ui-expand` 过渡，按钮悬停与展开图标旋转消费 `--motion-fast` 与 `--ease-layout`。

## 状态与交互

- 正看着哪一天是各处共用的：月历、年历、规则卡、第几天都读写同一个 `view`，年是绝对年份。打开时先看放不下的日子，再看故事起始日、最早写着的一天。
- 什么都没存过、书里也没写过日期时，模板那一架自己打开；其余时候由“历法模板”打开。存好以后收起。
- 每次改动都能撤销、重做（按钮或 `Ctrl/⌘+Z`、`Ctrl/⌘+Y`、`Ctrl/⌘+Shift+Z`；输入框里仍归浏览器。焦点丢到页面或装着它的窗口上时快捷键照样有用，开着几份时归最后碰过的那一份），连着打字算一步。所以删月、统一天数、换模板、“放弃修改”都不先问。
- 每改一格就算一遍合不合法，错写在那一格旁边；不合法时存不了。
- 有错时底下有“定位”，翻到出错的那一月或打开那张卡。哪一格都认领不了的错（例如一年太长）写在月历与年历的最上面。
- 合法时问世界会弄坏几处，写在底下，点开逐条列出是哪一拍、原话与原因，每条都能翻过去看。知道会弄坏也能存，按钮换成“仍然保存”。没算出来时写明、给“重试”，算出来才能存。
- 存着的历法不像样、一格一格放不下时，只给原始 JSON。原始 JSON 写得不对时换不回月历与年历；最外层只认 `calendar`、`dayOne`、`fuzzyWords`，写了别的键就报出来。去原始 JSON 看一眼没动就回来，草稿与重做的步子都不变。
- 别处先改了：没动过的草稿跟着换；动过的留着，让作者选用别处那份，还是照自己改的存。
- 三项一起写，冲突时一项都不写。存好以后交出“恢复上一版”。
- 有改动时返回会先问。

## 数据

```ts
type CalendarEditorProps = {settings: SettingsService; world: CalendarWorld | null; blocked?: string | null; back?: string | null; lead?: number; keep?: CalendarDraftSlot | null};
```

给了 `keep` 时没存的草稿放在那里：组件卸载再挂上接着改，存好或丢掉时清空；`keep.asking` 置真时弹出离开的那一问。不给就随组件丢掉。

事件：`close`；`saved(undo)`，`undo()` 把原来的三项存回去，没存成时交回原因；`update:dirty`。`expose` 的 `save()` 给外层替作者存：存好返回 true，此刻存不了返回 false、原因写在底下。草稿与换算在 `../../calendar-draft.ts`，看着哪一天与一页的格子在 `../../calendar-view.ts`，撤销在 `../../draft-history.ts`，合不合法问 nb-time。

别的插件经 `CanonReads.CalendarEditor` 拿它，`settings` 与 `world` 已经绑好。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `env:timer`：停手 220 毫秒后才去算影响。
- `state:local`：没存的草稿、撤销的步子、正看着哪一天。
