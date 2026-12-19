---
schema: nbook.task/v2
taskId: t14-t14-workbench-home-impl
status: active
updated: 2026-12-19
---

# 主工作台首页定稿上真机

## 目标与范围

把评审定稿落到 NeuroBook 主工作台：外壳、叠页标签、米黄与缃黄两套主题。

依据：

- 开发者在 t11 评审板 v7 到 v9 的答复（`artifacts/review/answers/`）。
- 定稿原型与交接说明：t11 第 10 轮的 `final.html` 与 `handoff.md`，收稿后放进 `t11…/artifacts/review/r10/`。
- 动画规范：t13。

做：

1. **外壳**：底色、三座浮岛、顶栏、状态栏、图标栏按定稿。中间编辑区也是浮岛，分屏后仍成立。
2. **编辑器标签**：叠页形态，单行，放不下时按交接说明收起，不再折成多行。
3. **主题**：默认主题的亮色改为米黄，深色用它对应的深色版；缃黄作为新增配色。其他已有主题保留，也要能正常显示新外壳。
4. **动画**：按 t13 的规范和交接说明接上。
5. 先改相关 Spec（`docs/specs/ui/workbench-shell.md`、`workbench-layout.md`、`docs/specs/theme/system.md` 及 nb-ui 设计语言）再改代码。

不做：

- 作品目录、对话栏、小抄、批注、菜单等内部组件的结构和尺寸不改，只跟着颜色变量变。
- 按钮变矮、标签单行只用在工作台，不改其他页面，也不改 nb-ui 的默认值（开发者 2026-12-19）。
- 评审原型里的切换条和连播按钮不带过来。
- 不动设置窗、书架和写作景的功能。

合同：要改 Spec，见上面第 5 条。

## 当前状态

2026-12-19 在 t13 的分支 `notnotype/w66-t13-workbench-motion` 上实装，未合入 master，未推送。与 t13 一起验收。

- Spec（planned）已进 master：`ae3ee3c2e`。
- 代码：`ec39e7c87`、`fd96319c7`、`88deb40b9`、`8cff2420a`。外壳、叠页标签、米黄与缃黄各自的深浅、换标签的动画、组件文档都写完了。
- 真实页面看过：米黄与缃黄的深浅、macOS、书房、护眼绿，1440 与 1280 宽、390 宽，分屏，写作景，减弱动效。看出并改掉的：单个标签在窄组里被压得太窄、摞的提示缺张数、换主题后活动栏选中底块错位、没有状态栏时岛底贴住窗口边。
- 黑盒 e2e：新增 `workbench-home.e2e.ts`，重写 `workbench-motion.e2e.ts` 的标签部分，改了 `editor-area` 等 9 个文件里旧尺寸与多行标签的断言。
- e2e 第一轮：外壳、首页、动画、主题等 8 个文件 87 过 19 败，`editor-area` 跑到第 31 条时 12 败（其余没跑，停掉先修）。多数是用例还按旧尺寸、旧动画、多行标签写；`editor-area` 里查出两处产品问题，已修，重新构建后重跑：
  - 1280 宽、两侧栏都开时，标题动作的按钮平时透明却占着约 170px，两个短名字的标签也有一个收进摞里。先试过固定给标签栏留 376px，1440 宽两个章名仍有一个被截断；现在按标签全名实际要的宽度让，余下的才给按钮（输出 34、76，`daa0bf386`）。
  - 磁盘已变化之后保存得到冲突，两条状态条会上下叠着一会儿（t13 加的展开、收起）。现在直接替换。

和定稿不一样的地方：

- 编辑组的个数、嵌套、同一文件开在几组里，沿用产品原来的能力。方向键只在本组的标签里走。
- 写作景仍显示标签栏和原有功能，没有照原型收成只剩一张稿纸（本 Task 不动写作景）。
- 切换主题与明暗仍走原来的命令和设置，标题栏没有加月亮按钮。
- 换标签时只有新的稿纸升上来，旧的那张不做下沉的影子：旧编辑器实例要留着，叠两份长文会慢。
- 文件图标是产品原来的彩色图标，选中时不变强调色；预览标签的名字淡一档，不用斜体。
- 对话栏标题居中等内部组件的排法没动。
- 标签栏右侧的按钮：定稿固定占 92px，产品还有批注和插件贡献的按钮。标签少、摆得下时按钮照常露着（最多四个）；标签按全名摆不下时才一个个收进“⋯”，最后只剩“Aa”和“⋯”约 66px。
- 固定标签原来单独占一行、总看得见；现在排在最前，标签多时也会收进左边那一摞。

### 暂停点（2026-12-19 18:25，额度 77%，等协调者 20:52 之后的消息）

分支停在 `daa0bf386`，工作树干净。小测试都过：`nb-workbench-layout` 的 Vue 测试 62 条、摆法 16 条，编辑器组件 37 条，标题动作 12 条。规范检查没有失败，有一条警告：`TabStack.dom.test.ts` 替换了全局 `ResizeObserver`（happy-dom 不排版）。

**在本机继续跑的**（都在 `/tmp/claude-t13/`，跑完先不处理）：

- 构建 `build.log`，类型检查 `typecheck.log`（末行 `layout=… app=…`）。
- e2e 四批，前一批写出 `exit=` 后下一批才开跑，每批失败满 12 条就停。现场各存一份在 `sN-traces/`：

| 日志 | 文件 |
|---|---|
| `s1.log` | editor-area、workbench-home、workbench-motion、workbench-shell |
| `s2.log` | workbench-containers、workbench-dnd、workbench-live-drag、workbench-views、workbench-float、theme-editor、editor-autosave、editor-positions |
| `s3.log` | files-explorer、markdown-editing、canon-author、welcome、editor-types、plot-ide-carriers、workbench-drag-cost、markdown-comments |
| `s4.log` | lab-workbench-surface、lab-tab-strip、lab-editor、lab-grid-panels、lab-item-strip、workbench-side-rail、workbench-side-rail-segment、desktop-first-run（直接读源码，跑着时不要改源码） |

**e2e 第二轮**（`r1.log`，现场 `r1-traces/`，跑的是 376px 那一版）：117 过 7 败。`workbench-titlebar`、`desktop-frame`、`bots-chat` 全过，和后来的改动无关，没有再排。7 条归类：

- 产品问题，已改：`workbench-home` 的 2 个、7 个标签两条，章名被截断。
- 用例错，已改：`workbench-home` 的 1440、1280 对齐两条。岛有 1px 软边画在卡片外面，用例量的是卡片，没算这 1px。
- 疑似冷启动超时：`workbench-shell` 845（Lab 页打开用了 12 秒，15 秒内没画出来；第一轮同一处也失败），等 `s1.log`，再失败就单独查。
- 没查清，见下面两条：`editor-area` 2037（源码编辑器）、1241。

**没查清的两处**（只记了线索，没有动手）：

1. 把标签拖到另一组的标签栏，松手后弹回原处（`editor-area` 2037 的“源码编辑器”一例；同一用例的 Markdown 那例过了）。现象：指针停在右组标签栏里 (937.5, 62)，松手前 `move-a.json` 已经并进右组、右组多出写着“1”的一摞；松手后约 0.2 秒卡片又浮出来，右组短暂变空，最后两组都回到拖之前的样子。松手前判定是对的，所以先看松手之后：编辑器那边的放下有没有被拒，或被当成取消（`layout-drag.ts` 的 `commit` 与拒绝后走的 `editorTabs()?.drop`）。再看松手那一刻右组变成活动组、标题动作出现使标签栏变窄有没有影响。只失败过这一次，先单独重跑几遍看是不是必现。看帧：`python3 -I trace-time.py r1-traces 每个标签一个控 188`，松手在第 212、213 张之间。
2. “向右拆分”后两组不一样宽：1920 宽时约 703 与 345，1440 宽时约 354 与 212。Spec 写新组占一半。`layout-doc.ts` 里记下的尺寸是对半分的，所以推测是画的时候多出来的宽度全给了左组，没有核实。master 上是不是也这样还没比过，先比再定是不是这次带来的。1241 失败就是因为右组只有 345px，放不下两个标签。

## 下一步

1. 看 `build.log`、`typecheck.log`，再依次看 `s1.log` 到 `s4.log`，按“产品缺陷、用例错、负载”归类。
2. 查上面两处；改了产品源码要重新构建（`bash /tmp/claude-t13/build.sh`），只重跑覆盖改动的文件和失败项。
3. 机器空闲时单独量长文的帧率：`node /tmp/claude-t13/frames.mjs`，量的时候不跑别的。
4. 起预览（`nbdev dev start --sample`，默认亮色），重拍关键截图和定稿对照，给开发者看。合入 master 前先请示。
