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

### 进度（2026-12-19 18:40 起续跑）

分支停在 `c698cdeb0`，工作树干净。

**上次没查清的两处，都查清并改了**：

1. 拖标签到另一组后弹回（`4ba3c6e6a`，本分支带来的）：新加的“摞”标了 `data-no-drag`，按规则它上面不接收放下。窄组里标签一并进来，摞就出现在静止的指针下面，松手被当成取消。现在摞只是不能从它起拖，能放下；补了一条“拖到摞上松手”的 e2e。
2. “向右拆分”后两组 2 比 1（`c698cdeb0`，master 原有，协调者同意在本分支修，单独一个提交）：拆分接连写两次布局，第二次用了拆分前的呈现尺寸，把原来那一组恢复成整宽。现在同一份呈现尺寸只写回一次。补了四条单测：对半分（向右、向下）、拖过分隔线再拆、窗口变了之后接连写、重新打开；首页 e2e 加了等宽断言。

小测试：布局状态、编辑面板与编辑组 271 条，`TabStack` 5 条，都过。

**在本机排队或运行的**（都在 `/tmp/claude-t13/`，测的是 `c698cdeb0`）：构建 `build.log`，类型检查 `typecheck.log`（末行 `layout=… app=…`），e2e 五批。构建成功才跑，前一批写出 `sN.done` 后下一批开跑，每批失败满 12 条就停，现场存到 `sN-traces/`：

| 日志 | 文件 |
|---|---|
| `s1.log` | editor-area、workbench-home、workbench-motion、workbench-shell |
| `s2.log` | workbench-containers、workbench-scenes、workbench-dnd、workbench-live-drag、workbench-views、workbench-float、theme-editor、editor-positions |
| `s3.log` | files-explorer、markdown-editing、canon-author、welcome、editor-types、plot-ide-carriers、workbench-drag-cost、editor-autosave |
| `s4.log` | lab-nested-grid、lab-workbench-surface、lab-tab-strip、lab-editor、lab-grid-panels、lab-item-strip、workbench-side-rail、workbench-side-rail-segment（Lab 的几个直接读源码，跑着时不要改源码） |
| `s5.log` | markdown-comments、desktop-first-run |

**e2e 第二轮**（`r1.log`，跑的是 376px 那一版）：117 过 7 败。`workbench-titlebar`、`desktop-frame`、`bots-chat` 全过，和后来的改动无关，没有再排。章名被截断两条、没算 1px 软边两条、上面两处各一条，都已改，待这一轮验证；`workbench-shell` 845（Lab 页 15 秒内没画出来，前两轮同一处都失败）疑似冷启动超时，`s1.log` 再失败就单独查。

## 下一步

1. 看 `build.log`、`typecheck.log`，再依次看 `s1.log` 到 `s5.log`，按“产品缺陷、用例错、负载”归类。改了产品源码要重新构建，只重跑覆盖改动的文件和失败项。
2. 机器空闲时单独量长文的帧率：`node /tmp/claude-t13/frames.mjs`，量的时候不跑别的。
3. 起预览（`nbdev dev start --sample`，默认亮色），重拍关键截图和定稿对照，给开发者看。合入 master 前先请示。
