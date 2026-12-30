# 右侧“本章剧情”第四轮（C 席 · 自由方向）

## 实际读取的规范与参照文件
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
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/beats/chapter-cheat.ts` & `chapter-reads.ts`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetEdit.md`
- `/home/notnotype/orca/workspaces/neuro-book/leaffish/docs/specs/plot/beats.md`
- `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t05-workbench-shell-slot-slimming/artifacts/left-sidebar-craft-r3/r3/index.html`
- `/home/notnotype/CodeRepository/neuro-book/.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t20-writing-scene-polish/artifacts/book-info-r1/v3/index.html`
- `/tmp/w76-writing-scene/round2/base.html`

---

## 对需求的判断

开发者连续三轮的反馈拼在一起，本质只有一句话：**“简约而不简单”——不把六七块信息摊到同一屏让人注意力溃散，也不把功能砍空或藏进悬停里逼人到处找。**

写作时的真实节奏决定右侧栏必须同时做到三件事：
1. **默认页只盯“眼前这场戏”**：场是稳定的底子（场名、时间地点、在场人物），本场各拍逐行排开；只有**正在写的那一拍**像左侧目录里的当前章一样浮成一张暖纸，把描述、起因和四个高频动作（续写、写好了、改、插一拍）常驻摆在手边；别的场收成一行带针脚进度，点开即看。
2. **四页分流、每页做满**：用无底槽浮起的 `ViewSwitch` 分出 **剧情 / 人物 / 伏笔 / 本章** 四页，换页零位移、记住停留页、写下一拍不自动跳页；别的页有待处理事项只在页名角上给一枚极轻的圆点。
3. **跨页常驻骨架**：顶部章名行常驻上一章、下一章、改成浮窗与关闭；底部一条安静的工具栏常驻去编排、伏笔账本、谁知道什么——任何一页都是一步直达，不进二级菜单找。

## 主张（一句话）

**以“场记纸面”组织四页：默认页只让正在写的那一拍浮成唯一一张纸、其余拍与场退为安静底色，四页各自做满且零功能删减，顶底两沿一步通达全局。**

---

## 现有功能逐条对账（ChapterCheatView / ChapterLoop / ChapterLoopRow / ChapterBrief / ChapterCheck / ChapterVellum）

> 说明：凡标记「常驻可见」指在对应主题页或面板壳层无需悬停、无需进菜单即可直接看到。

### 一、面板外壳、章切换与跨页跳转（来源：`ChapterCheatView`、`ChapterVellum`、第四轮要求）

| # | 现有能力 / 交互项 | 来源 | 本稿位置 | 几步可达 | 是否常驻可见 |
|---|---|---|---|---|---|
| 1 | 面板标题、当前章号（换章高亮提示）、章名 | `ChapterCheatView` / `ChapterVellum` | 面板顶栏左侧（`第 N 章` + 衬线章名） | 0 步 | 是（所有页常驻） |
| 2 | 上一章、下一章切换（首/末章禁用，编辑正文时同步换章） | `ChapterCheatView` | 面板顶栏右侧 `<` `>` 按钮 | 1 步 | 是（所有页常驻） |
| 3 | 改成浮窗 / 停靠到右边（浮窗可拖拽） | `ChapterCheatView` 宿主 / 第四轮要求 | 面板顶栏右侧浮窗切换图标 | 1 步 | 是（所有页常驻） |
| 4 | 关闭右侧面板 | `ChapterVellum` / 工作台宿主 | 面板顶栏最右 `×` 按钮 | 1 步 | 是（所有页常驻） |
| 5 | 并排打开编排 / 去编排 | `ChapterCheatView` 底栏 | 面板底栏「去编排」 | 1 步 | 是（所有页常驻） |
| 6 | 打开伏笔账本 | `ChapterCheatView` 底栏 | 面板底栏「伏笔账本」 | 1 步 | 是（所有页常驻） |
| 7 | 打开「谁知道什么」保密表 | `ChapterCheatView` 底栏 | 面板底栏「谁知道什么」 | 1 步 | 是（所有页常驻） |
| 8 | 主题切换（剧情 / 人物 / 伏笔 / 本章），记住当前页、不自动跳页、轻点提示未处理项 | `ChapterCheatView` 三页签升级为四页 | 顶栏下方无底槽浮起 `ViewSwitch` | 1 步 | 是（所有页常驻） |
| 9 | 异常与空态：无作品、读取中、读不出来（带重试）、未打开章时列前几章快选、本章无拍/无伏笔/无人物 | `ChapterCheatView` / `ChapterVellum` | 各页内容区（演示条「什么都没安排」与异常态入口可验证） | 0–1 步 | 按状态常驻 |
| 10 | 故事线查看与切换（跟着当前章 / 固定看某条线，错线时提示并一键切回） | 第四轮要求 & `base.html` | 「本章」页概览卡「故事线」行（非当前线时顶部附轻提示条） | 1 步 | 本章页常驻（固定异线时全页提示） |

### 二、主题 1：剧情页（来源：`ChapterCheatView` 细纲与拍卡、`ChapterVellum` 拍条目、第四轮要求）

| # | 现有能力 / 交互项 | 来源 | 本稿位置 | 几步可达 | 是否常驻可见 |
|---|---|---|---|---|---|
| 11 | 当前场稳定底子：场名、地点、时间、进度 | 第四轮要求 & `plot.beats` | 剧情页顶部当前场标题区 | 0 步 | 是（默认页首屏） |
| 12 | 当前场在场人物列表（由本场各拍参与者合出）+ 一步打开设定页 | 第四轮要求 | 当前场标题区下方人物行，点人名直接打开设定页抽屉 | 1 步 | 是（默认页首屏） |
| 13 | 别的场收成一行（场名、地点时间、针脚进度与拍数），点击原地展开/收起；兼容无场散拍 | 第四轮要求 | 剧情页当前场上下方的折叠场行；无场拍归「未分场」 | 1 步 | 是（默认页可见） |
| 14 | 本章细纲（由各拍去重归纳，收起/展开阅读全文） | `ChapterCheatView` | 剧情页顶部右侧「细纲」开关（展开后原位显示全文，可再收起） | 1 步 | 入口常驻，正文按需展开 |
| 15 | 拍逐行列出：序号、一句话、状态标记（已写勾选 / 未写空圆 / 正文失联虚线框）、补叙标注、在场人 | `ChapterCheatView` / `ChapterVellum` | 当前场（及展开的其他场）内的拍清单 | 0 步 | 是 |
| 16 | 正在写的拍原位展开：完整一句话、描述、起因（可点跳转）、地点时间、单拍特例讲述人（不出现“视角”二字）、关联轻提醒 | `ChapterCheatView` + 第四轮要求 | 拍清单中原位浮起的暖纸卡 | 0 步 | 是（随当前拍自动展开） |
| 17 | 单击任意拍选中并展开（同步定位正文对应句并高亮）；双击直接编辑 | `ChapterCheatView` | 点击/双击任意拍行 | 1 步 | 是 |
| 18 | 常用动作常驻：续写、写好了（切换状态）、改（编辑这一拍）、插一拍（在此拍后插入） | 第四轮要求 | 当前展开拍卡底部的常驻操作行（不靠悬停） | 1 步 | 是（当前拍常驻） |
| 19 | 不常用动作进「更多」与右键菜单：在因果网中查看、在章节编排中查看、跳到正文、从本章移走（支持撤销） | `ChapterCheatView` | 当前拍右上角 `···` 按钮，或任意拍行右键菜单 | 1–2 步 | `···` 按钮在当前拍常驻 |
| 20 | 记一拍 / 插一拍表单：一句话输入（最多 200 字，实时字数计数）、所属场与位置选择、可选描述与参与者、`Ctrl/Cmd+Enter` 保存、`Esc` 收起、草稿按章保留、失败保留输入与报错、只读态禁用提示 | `ChapterCheatView` | 点当前拍「插一拍」或底部「+ 记一拍」原位展开纸面表单 | 1 步 | 触发按钮常驻 |
| 21 | 记拍后原处回执与撤销（「已插在第 N 拍后 / 已记在本章末尾」+「撤销」），面板内非输入态支持 `Ctrl/Cmd+Z` 撤销与 `Ctrl/Cmd+Shift+Z` 重做 | `ChapterCheatView` | 表单收起后原位显示撤销提示条 + 面板级快捷键 | 1 步 | 写入后立显 |
| 22 | 编辑一拍（`StoryBeatNetEdit` 对齐）：修改一句话、描述、地点、时间、所属场、参与者、起因、补叙、确定度 | `ChapterCheatView` (`StoryBeatNetEdit`) | 点当前拍「改」或双击拍行打开编辑浮层 | 1 步 | 「改」按钮在当前拍常驻 |

### 三、主题 2：人物页（来源：`ChapterCheatView` 人物与知情、`ChapterVellum` 按人筛选与知情条目）

| # | 现有能力 / 交互项 | 来源 | 本稿位置 | 几步可达 | 是否常驻可见 |
|---|---|---|---|---|---|
| 23 | 按人物筛选：全部（本场优先 + 全章） / 逐个点击本章人物名（带人物标识色点，不写“视角”） | `ChapterCheatView` / `ChapterVellum` | 人物页顶部无底槽筛选行 | 1 步 | 是（人物页常驻） |
| 24 | 选全书到本章为止出场的任意人物（`data-cheat-actor` 下拉，选中场外人物时按钮显示其名字，换章保留或自动回退） | `ChapterCheatView` | 人物页筛选行右端「其他人物 ▾」下拉菜单 | 1–2 步 | 是（人物页常驻） |
| 25 | 每位人物一步打开设定页 | 第四轮要求 | 每位人物标题行右侧「设定页」按钮（以及剧情页当前场人物芯片） | 1 步 | 是 |
| 26 | 五种知情程度展示：`误以为`（楷体引出相信的那句，零斜体）、`不知道`、`忘了`、`怀疑`、`知道` | `ChapterCheatView` / `ChapterVellum` | 每位人物名下的知情清单（固定左侧状态列，按紧要程度排序） | 0 步 | 是 |
| 27 | 保密红线标记（警示色）与读者/人物信息差（如「读者已经知道」「读者还不知道」） | `ChapterCheatView` / `ChapterVellum` | 每条知情项下方行内说明（红线优先置顶） | 0 步 | 是 |
| 28 | 单看某一人时列出他全部不知道的秘密（防写漏嘴）；无人物/无记录时的明确空态 | `ChapterCheatView` (`stagePeople` only 模式) | 选中具体人物芯片或从「其他人物」选人后直接呈现 | 1 步 | 是 |

### 四、主题 3：伏笔页（来源：`ChapterCheatView` 伏笔账本、`ChapterVellum` 伏笔与久未提起、第四轮要求）

| # | 现有能力 / 交互项 | 来源 | 本稿位置 | 几步可达 | 是否常驻可见 |
|---|---|---|---|---|---|
| 29 | 本章伏笔进度计数（已写 X / Y 处） | `ChapterCheatView` | 伏笔页顶部概览行 | 0 步 | 是 |
| 30 | 伏笔按状态分组：该回收 / 该提到（优先）、本章埋下、本章提到（呼应/误导/半揭/兑现）、久未提起（隔了几章，按隔得久排序，最多 8 条） | `ChapterCheatView` / `ChapterVellum` | 伏笔页按组纵向排布（留白分组，无套娃卡片） | 0 步 | 是 |
| 31 | 每条伏笔显示：写没写状态框（写了打勾并淡化/划掉名）、名称、在本章的角色、备注、溯源（埋在哪一章、上次在哪一章提到/隔了几章） | `ChapterCheatView` | 每条伏笔行两层信息 | 0 步 | 是 |
| 32 | 伏笔动作：看正文（定位并高亮对应句，唤起提醒浮卡）、标为写好（支持撤销）、指一句（进入正文点句绑定）、点久未提起直开伏笔账本 | `ChapterCheatView` + 第四轮要求 | 每条伏笔行右端直接按钮 | 1 步 | 是 |
| 33 | 还没有对应句子的提醒处理（含未落位伏笔、未落位保密提醒、原句被删失联的提醒，显示原句楷体） | 第四轮要求 & `base.html` | 伏笔页最顶「待指句的提醒」分组，每条常驻「指一句」与「已处理」 | 0–1 步 | 有未落位提醒时顶置常驻 |

### 五、主题 4：本章页（来源：`ChapterCheatView` 大纲定位与要留意的事、`ChapterLoop` / `ChapterLoopRow` / `ChapterBrief` / `ChapterCheck`、第四轮要求）

| # | 现有能力 / 交互项 | 来源 | 本稿位置 | 几步可达 | 是否常驻可见 |
|---|---|---|---|---|---|
| 34 | 卷章位置（第 X 卷 · 本卷第 Y/Z 章）、故事线选择、出场人物与地点汇总 | `ChapterCheatView` + 第四轮要求 | 本章页第一张分组卡「本章概览」 | 0–1 步 | 是 |
| 35 | 目标字数与写作进度（当前字数 / 目标字数、进度条、就地直接修改目标字数）+ 打开完整章节设置 | 第四轮要求 & `ChapterBrief` | 本章页「本章概览」卡字数行（直接输入即改，同步写前简报目标字数） | 0–1 步 | 是 |
| 36 | 上一章停在哪（上一章末尾原句/末拍摘录 + 一键前往上一章） | 第四轮要求 & `chapter-plot-analysis.md` | 本章页「上一章停在哪」区块（第一章显示全书首章提示） | 0–1 步 | 是 |
| 37 | 要留意的事（到期未定的决定、前提变了的拍、保密红线；条数计数；点击打开「待定与约束」） | `ChapterCheatView` (`guards`) / `ChapterVellum` | 本章页「要留意的事」分组卡 | 0–1 步 | 有事项时显示 |
| 38 | 写前简报（`ChapterBrief` + `ChapterLoopRow`）：五态（未生成/整理中转圈/已整理/已过期/失败保留旧稿）、生成/重新生成/复制全文（1.8 秒反馈）；未生成时直接可编辑细纲与目标字数（1–100000）；生成后展示注意事项（缺表现/缺场景/未写回收/省略项）+ 分段内容（秘密、在场的人、场景条件、称谓、伏笔、决策、读者已知）+「调整细纲与字数」开关 | `ChapterLoop` / `ChapterBrief` / `ChapterLoopRow` | 本章页「写前简报」可展开卡（生成后自动展开，换页保留状态不丢失） | 1 步 | 标题、状态与主动作常驻 |
| 39 | 章节体检（`ChapterCheck` + `ChapterLoopRow`）：六态（未体检计费提示/体检中转圈+取消/N 项待处理/体检通过/部分未查全/记录已过期/无模型带「去设置」）；有效结果可展开按类列发现（穿帮、提前泄底、违反指示、新事实、疑似回溯、动了物件没记），每条附正文原句（楷体无缩进线）+ 没查全提示 + 已处理条数与调用/token/费用（`tabular-nums`）；过期结果不可展开 | `ChapterLoop` / `ChapterCheck` / `ChapterLoopRow` | 本章页「章节体检」可展开卡（在这里点的体检出结果自动展开，换页保留状态） | 1 步 | 标题、状态与主动作常驻 |

---

## 后端目前没有、需要新增的能力（原型中均标有 `data-todo`，可经演示条「标出要加的功能」查看）

1. **正文光标与拍的双向实时定位**（光标落段/落句自动算出当前拍、点拍高亮对应句、行下小字锚定到正文具体句子及删句失联检测、“指一句”重绑）：现有 `ChapterCheatView` 与 `ChapterVellum` 仅到章级粒度，不支持句级锚定。
2. **手工勾选拍与伏笔为“写好了 / 改成还没写”**：现有 `ChapterCheatView.md` 明确写明由正文自动推导，不支持手工覆盖状态。
3. **在指定拍后“插一拍”与新建拍时直接归入当前场**：现有 `composeCreateBeatInChapter` 仅追加到本章末尾，不支持插入指定位置并携带所属场。
4. **从拍卡直接发起“续写 / 从这一拍起稿”**：现有 `ChapterCheatView` 未接通正文行内 AI 按拍续写入口。
5. **从场内人物或人物页一步打开该人物的设定页**：现有 `ChapterCheatView` 缺少 `onOpenEntry(entryId)` 回调。
6. **本章独立目标字数持久化与“上一章停在哪”摘录**：现有 `targetWords` 仅挂在写前简报本地草稿，且 `chapterPlace` 只给上一章 ID，未提供上一章收尾句/末拍摘要。
7. **右侧栏切换/固定故事线**：现有 `ChapterCheatView` 固定读取 `MAIN_LINE`，未开放故事线切换。

---

## 最弱的一处（自审坦白）

**300px 极窄宽下，展开的当前拍动作行与顶部四页切换的呼吸空间偏紧**。我们在 300px 宽度通过 `@container pan` 收紧内边距、把四页名称缩成纯两字并省略按钮内图标来保住“四个高频动作同排常驻、零换行零溢出”，但相比 360px 默认宽少了几分舒展感；在 1180px 窗口同时打开左目录与右栏时，建议右栏默认取 320px–340px 体验最佳。
