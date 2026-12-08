# t03 实施计划：关闭后重新打开回到原来的地方（#149）

## Context

切标签能恢复（`docs/specs/workbench/editor.md` 输出 10），刷新页面后恢复的标签滚到记下的光标（输出 30）；缺的是标签关掉之后。开发者 2026-12-07 同意的做法：关闭标签时记下光标和滚动位置，按文件存在本机、按作品分开，最多 50 个；富文本与源码两种编辑器都接；滚动位置按“视野顶端是哪一段或哪一行”记，不记像素；文件改名后不跟着走；刷新后恢复的标签这次不改。

“关闭”包括单击浏览时 preview 标签被替换：这是“离开再打开”最常走的路。

## 技术选型

不加依赖。记录照 `editor.recent`（`web/recent-record.ts`）的写法。

## 关键设计

### 位置怎么从控件交到编辑器区

控件滚动时就交出“视野顶端”，编辑器区按标签放在内存里；关闭时才写记录。不在关闭时向控件现取：关闭时后台标签的控件可能已经回收，preview 替换时也不经过关闭流程。

- `TextEditorBinding` 加两项：`top: number | null`（第一次为这份文档建视图状态时按它定位）、`rememberTop(top: number)`。
- `top` 的写法：源码编辑器是视野顶端那一行的行号（从 1 起）；富文本是视野顶端那个顶层块的序号（从 1 起），0 表示在最顶端。
- 光标沿用 `remember`；关闭与替换之前经句柄的 `rememberCursor?.()` 取一次最新的（Ctrl+W 不会先失焦，记下的光标最多落后 1 秒）。

### 记录（`web/positions-record.ts`，新增）

`editor.positions`：project/local，版本 1，`{entries: [{address, editor, cursor?, top?}]}`，按地址不重复、最近在前、至多 50 条，`maxBytes` 256 KiB（默认 64 KiB 装不下 50 条很长的地址）。未绑定项目的窗口不建，也就不记。

### 编辑器区（`web/area.ts`）

- 记：`closeOne` 关掉标签前、`open` 里 preview 标签被替换时。标签既没有光标也没有顶端位置（从没显示过）时不写。换编辑器并到同组已有标签（文件还开着）、文件被删除或移走（`closeWithin`）时不记。
- 取：`open` 新建了标签（本组原来没有它）、记录里的 `editor` 与新标签相同、`reveal` 不是 `"end"` 时，用 `groups.setCursor` 放光标，顶端位置放进内存表，随绑定交给控件。
- 内存表 `tabId → {editor, top}` 随标签状态一起释放。取用时种进去的值留在表里：重新打开后没滚动就关掉，记录里还是原来的位置。

### 富文本控件（`markdown/web/components/MarkdownControl.vue`）

- 滚动容器的 `scroll` 事件里算视野顶端的块：按文档的顶层节点二分查 `view.nodeDOM` 的位置。容器没有高度（隐藏着）时不报。
- 第一次建视图且 `binding.top` 不为空：定位到那个块（超出时取最后一块），不再滚到光标。绑定可能在外层还没显示出来时到达，量位置要放到下一轮 DOM 更新之后。
- 句柄的 `focus()` 改为不滚动（Tiptap 缺省 `scrollIntoView: true`，会把刚恢复的视野拉回光标；切标签、关标签后交还焦点同样受它影响，与输出 10 不符）。

### 源码控件（`editor/web/components/MonacoControl.vue`）

- `onDidScrollChange` 里报 `getVisibleRanges()[0].startLineNumber`；换模型途中与隐藏时不报。
- 第一次建模型且 `binding.top` 不为空：`setScrollTop(getTopForLineNumber(min(top, 行数)))`，不再居中到光标。

### 接线

`session.ts` 加 `createPositionsStore`（同 `createRecentStore`），`plugin.ts` 建 store。`html-preview` 的 fixture 与 dom 测试里手搭的绑定补两项。

## Spec 与文档改动

`docs/specs/workbench/editor.md`：控件合同的绑定类型加两项；新增输出 74（重新打开回到原处）；输出 30 末尾指向 74；“副作用与数据”加 `editor.positions`；“不承诺”写改名不跟着走、刷新后恢复的标签仍只滚到光标；新增验收 54、55；实现合同与证据。代码合入后再提交（证据链接）。CHANGELOG 一行。

## 切片

1. 记录与编辑器区（含单测）。
2. 两个控件。
3. e2e、Spec、CHANGELOG。

## 验收映射

| 行为 | 测试 |
|---|---|
| 关闭与 preview 替换都记；重新打开放回光标与顶端位置 | `area.test.ts` |
| 本组已有标签、编辑器不同、`reveal: "end"`、删除文件时不取不记 | `area.test.ts`（否定断言先做变异检查） |
| 至多 50 条、按地址去重 | `positions-record` 的单测 |
| 验收 54：富文本里光标在开头、滚到后面，单击别的文件再点回来，视野回到原处且没有跳回光标 | `e2e/editor-positions.e2e.ts` |
| 验收 55：源码编辑器同样的事，经关闭按钮与刷新页面后重新打开；文件变短时停在末尾 | 同上 |

## 验证

开工前基线：`editor-area`、`markdown-editing`、`editor-types`、`editor-font-size` 四个 e2e。收尾：三套类型检查，编辑器区与 markdown 的单测和 dom 测试，上述 e2e 加新文件。交付前在开发服务的真实页面点一遍。审查：`reviewer`（Sonnet）。

## 不做与风险

- 不记像素，所以很长的一段停在中间时，重新打开回到这一段开头。
- 图片等晚到的内容撑高页面后位置可能偏，不重试。
- 拆分出的新标签不带顶端位置（现状只带光标）。
