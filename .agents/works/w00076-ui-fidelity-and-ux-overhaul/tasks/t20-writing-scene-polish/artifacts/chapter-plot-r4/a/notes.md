# 右侧「本章剧情」第四轮设计说明（席位 A：清单就是工作台）

## 实际读到的必读与参照文件
- `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t20-writing-scene-polish/chapter-plot-analysis.md`
- `/home/notnotype/.agents/skills/ui-design-workflow/SKILL.md`
- `/home/notnotype/.agents/skills/ui-design-workflow/checklist.md`
- `/home/notnotype/.agents/skills/frontend-design/SKILL.md`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/.agents/skills/design-review/house-style.md`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/nb-ui/themes/nbook/vars.css`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.md` & `.vue`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterLoop.md` & `.vue`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterLoopRow.md` & `.vue`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterBrief.md` & `.vue`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheck.md` & `.vue`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/ChapterVellum.md` & `.vue`
- 参照稿（已截图实看）：
  - `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t05-workbench-shell-slot-slimming/artifacts/left-sidebar-craft-r3/r3/index.html`
  - `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t20-writing-scene-polish/artifacts/book-info-r1/v3/index.html`
- 底稿：`/tmp/w76-writing-scene/round2/base.html`

---

## 对需求的判断

前几轮反复打回的根源在于把「克制」误解成「减法」：第二轮功能齐全但 6–7 块异构内容同屏摊开，写作时扫一眼找不到落点；第三轮分了页，却把拍清单删掉、把高频动作藏进悬停菜单，只剩一张空洞的大字卡。

作者在不同阶段看右栏的诉求是分开的，但**每个主题页内部必须完整可执行**：
- **正在写**（占时最长）：盯住**这一场**的稳定底子（场名、地点、时间、在场的人）和拍清单；正在写的那一拍在清单原位浮起展开，带描述、起因和常驻操作，别的场收成一行不抢戏。
- **拿不准人物知情时**：切到**人物**页，按人看清楚谁知道、不知道、误以为（楷体原句）、忘了什么，一步开设定页。
- **处理伏笔与断链提醒时**：切到**伏笔**页，把未对应到正文的提醒置顶处理，按该回收/埋下/提到/久未提起分组核对。
- **刚开章或写完收尾时**：切到**本章**页，看卷章位置、故事线、字数进度、上一章停在哪、写前简报、章节体检和要留意的事。

---

## 主张一句话

**以「这一场的拍清单」作为工作台主线，靠四页分流与当前拍原位展开聚焦，让勾选、修改、续写、插入都在行里一步完成，功能一个不少、第一眼只看该看的。**

---

## 现有功能逐项对账（动笔前梳理，交稿前逐条实测）

覆盖 `ChapterCheatView`、`ChapterLoop`、`ChapterLoopRow`、`ChapterBrief`、`ChapterCheck`、`ChapterVellum` 及底稿中的全部可见、可点、可输入能力。

| 来源组件 | 现有功能 / 数据 / 交互 | 在本稿中的位置 | 几步到 | 是否常驻可见 |
|---|---|---|---|---|
| `ChapterCheatView` | 面板头：章号（换章高亮提示）与章名 | 右栏顶部标题栏（所有页共用） | 0 步 | 是 |
| `ChapterCheatView` | 上一章 / 下一章切换（边界禁用） | 右栏顶部标题栏右侧 | 1 步 | 是 |
| `ChapterCheatView` | 改成浮窗 / 停靠回右侧（浮窗支持拖动） | 右栏顶部标题栏右侧按钮 | 1 步 | 是 |
| `ChapterCheatView` | 关闭右栏 | 右栏顶部标题栏 `×` | 1 步 | 是 |
| `ChapterCheatView` | 四个主题页切换（记住上次页、换拍不自动跳页、他页有待处理项给轻圆点） | 标题栏下无底槽四等分页签（剧情/人物/伏笔/本章） | 1 步 | 是 |
| `ChapterCheatView` | 并排打开编排（去编排） | 右栏固定底栏（任何一页一步到） | 1 步 | 是 |
| `ChapterCheatView` | 打开伏笔账本 | 右栏固定底栏（任何一页一步到） | 1 步 | 是 |
| `ChapterCheatView` | 打开「谁知道什么」全书表 | 右栏固定底栏（任何一页一步到） | 1 步 | 是 |
| `ChapterCheatView` | 故事线切换（跟着当前章 / 固定某条线，错线时提示并可一键跟回） | 「本章」页概况卡内（及错线时顶栏/面板提示） | 1–2 步 | 本章页常驻 |
| `ChapterCheatView` | 大纲定位（卷名、卷内第几章、共几章） | 「本章」页概况卡首行 + 「剧情」页细纲展开头 | 1 步 | 本章页常驻 |
| `ChapterCheatView` | 本章细纲全文（各拍去重归纳，收起/展开阅读） | 「剧情」页顶部「本章细纲」折叠行 | 1 步 | 标题行常驻，正文 1 步展开 |
| `ChapterCheatView` / 规格 | 当前场的场名、地点、时间、在场的人 | 「剧情」页当前场头部（不套框，稳作底子） | 0 步 | 剧情页常驻 |
| `ChapterCheatView` | 在场的人一步打开设定页 | 「剧情」页当前场人名标签 + 「人物」页每人行尾「设定页」 | 1 步 | 剧情/人物页常驻 |
| `ChapterCheatView` | 别的场收成一行、点击展开查看其拍 | 「剧情」页当前场上下方的折叠场行 | 1 步 | 折叠行常驻 |
| `ChapterCheatView` | 本章拍列表与已写/总拍数进度 | 「剧情」页清单与当前场计数 + 「本章」页进度 | 0 步 | 剧情页常驻 |
| `ChapterCheatView` | 拍状态（已写/未写/正文找不到）+ 序号 + 一句话 + 补叙标注 | 「剧情」页每一拍行内（不出现「视角」二字；换叙事人时写「从某人眼里写」） | 0 步 | 剧情页常驻 |
| `ChapterCheatView` | 单击拍选中、跳转正文高亮并原位展开（展示描述与起因） | 「剧情」页单击任意拍行 | 1 步 | 当前拍常驻展开 |
| `ChapterCheatView` | 悬停拍行高亮正文对应句子 | 「剧情」页悬停拍行 | 0 步（悬停） | 剧情页常驻 |
| `ChapterCheatView` | 编辑这一拍（改拍文、描述、场、地点时间、叙事人、在场人、起因） | 当前拍常驻「改」按钮，或双击任意拍行原位展开编辑 | 1 步 | 当前拍常驻 |
| `ChapterCheatView` | 在因果网中查看 / 在编排中查看 / 跳到正文 / 移走该拍 | 当前拍右上 `···` 菜单（及右键拍行） | 2 步 | 入口常驻 |
| `ChapterCheatView` | 记一拍 / 插一拍（200 字上限与计数、选场/位置/叙事人、Ctrl/Cmd+Enter 存、Esc 关、按章保留草稿、只读提示） | 当前拍常驻「插一拍」+ 列表底「+ 记一拍」 | 1 步 | 剧情页常驻 |
| `ChapterCheatView` | 记下/修改/移走后原处撤销提示与 `Ctrl/Cmd+Z`、`Ctrl/Cmd+Shift+Z` 撤销重做 | 「剧情」页操作后原位状态条 + 面板键盘监听 | 1 步 | 操作后出现 |
| `ChapterCheatView` | 要留意的事（到期未定决定、前提已变的拍、保密红线，点开「待定与约束」） | 「本章」页「要留意的事」分组 | 1 步 | 本章页常驻（有项时） |
| `ChapterCheatView` / `ChapterVellum` | 伏笔状态分组：该回收/该提到、本章埋下、本章提到、久未提起（隔几章、最多 8 条） | 「伏笔」页四组清单（含已写进度、划线、备注、埋处与上次提及） | 1 步 | 伏笔页常驻 |
| `ChapterCheatView` / `base.html` | 还没有对应句子的提醒（含删句后断链提醒，支持「指一句」绑定正文与「已处理」） | 「伏笔」页顶部专属待处理区（有项时「伏笔」页签亮轻圆点） | 1 步 | 伏笔页常驻（有项时） |
| `ChapterCheatView` / `ChapterVellum` | 人物与知情：本场在场/全章出场分组、按人筛选条 + 「其他人物」下拉（含截至本章已出场人物） | 「人物」页顶部人物筛选条与「其他人物」下拉 | 1 步 | 人物页常驻 |
| `ChapterCheatView` / `ChapterVellum` | 秘密知情程度（误以为楷体引文、不知道、忘了、怀疑、知道）、保密红线、读者信息差 | 「人物」页各人物名下对齐网格 | 1 步 | 人物页常驻 |
| `ChapterLoop` / `ChapterBrief` | 写前简报：生成/重新生成/复制全文（1.8 秒反馈）、状态与过期提醒、留意项与各段内容、展开调整细纲与目标字数（1–100000） | 「本章」页「写前简报」可展开行 | 1 步 | 本章页常驻 |
| `ChapterLoop` / `ChapterCheck` | 章节体检：体检本章/重新体检/取消体检/无模型去设置、分类发现与楷体原句（无缩进线）、未查全提示、已处理数与用量 | 「本章」页「章节体检」可展开行 | 1 步 | 本章页常驻 |
| `ChapterCheatView` / `ChapterVellum` | 空态（无拍、无伏笔、无人物/秘密、无要留意项、换章同步、错线提示） | 各页对应空态与行动引导 | 0–1 步 | 对应状态可见 |
| `ChapterCheatView` / 需求新增 | 上一章停在哪（上章尾段摘要与翻看入口）、目标字数进度条与原位修改 | 「本章」页概况卡与「上一章停在哪」区块 | 1 步 | 本章页常驻 |

---

## 后端目前没有、需要新增的能力（稿中已用 `data-todo` 标出）

以下能力当前 `ChapterCheatView` / `ChapterVellum` 后端尚不支持，本稿为验证工作台体验做了交互演示，并在开启「标出要加的功能」时用琥珀色虚线标明，不假装已有：

1. **手工勾选拍为「写好了 / 未写」**：现有实现只按正文匹配计算状态、禁止手工勾选；本稿支持行内勾选与取消。
2. **在指定拍后原位「插一拍」并直接指定归属场与描述**：现有 `composeCreateBeatInChapter` 仅追加到本章末尾且只收拍文与叙事人。
3. **当前拍常驻「续写」直接调起正文行内起稿卡**：现有 `ChapterCheatView` 无调用编辑器行内续写的通道。
4. **正文句子级双向联动（提醒「指一句」重绑、删句转未对应、看正文精准跳转高亮）**：现有 `ChapterVellum` 仅关联到章，未记录句级锚点。
5. **在场人名一步打开人物设定页**：现有 Props 缺少 `onOpenEntry(entityId)`，需补人物条目打开入口。
6. **单章目标字数独立持久化与「上一章停在哪」尾段摘要**：现有目标字数仅挂在写前简报草稿里，未在章节元信息中独立读写。
7. **在「伏笔」页直接手工勾选单条伏笔为已写**：现有实现由正文计算写没写，手工标记需补接口。

---

## 本稿最弱的一处

当一章膨胀到 **30 拍且单场包含 10 拍以上** 时，原位展开的当前拍卡片会把同场前后拍推开一段高度，滚动找同场远处的拍仍需要滚一截（尽管别的场已收成一行）；另外窄到 300px 时，「伏笔」页较长的出处溯源和动作按钮会相对紧凑，需要靠合理的文字截断来兜底。
