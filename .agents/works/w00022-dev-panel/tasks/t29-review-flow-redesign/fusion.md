# nbdev 评审流程融合清单

开发者 2026-12-28 已在第 3 轮评审板拍板：整体按新稿推进，核对单外观由另行评审的核对单稿子单独定稿，本清单只管功能与交互，不管核对单外观。现状以当前主仓与 `4400` 面板为准；另一条急修分支正在修提交慢、点图开两层与点图外关图，本清单不重复安排，在它合入后直接衔接。

## 一条主线

首页看到待审 → 打开直接看图并就地作答 → 顺着「下一题」一次走完 → 点底条展开右下核对单核对并提交 → 回到首页看「最近交过」与 Agent 采纳进度。

四条规矩管住全部画面：

1. **画面占满，控件让路。** 顶栏保持单行 44px；题目与选项压成紧凑一行放图上方，不另占常驻右栏；右下角核对单平时藏着，点开时不压暗、不挤压画面。
2. **一个入口只留一处。** 去掉顶栏与底条两处重复的「标注」钮，画布内仅在底部设一处入口；答复、标注、备注、贴图和核对提交全部收进同一条审阅闭环。
3. **所看即所问，答完即看完。** 局部大图与说明直接上下配对，不用编号来回找；没有对应题目的标注按组各成一题，只作记录的收进页尾折叠区；放大看图时关联题跟着走。
4. **旧板不坏，退路常在。** 已发布的旧板照旧能看能答，手机端不挤碎；页面里没有的题、坏掉的页面控件、跨版本作废的答案、改答与历史记录，全部由右下核对单完整承接。

## 归平台还是归写板的人

- **平台包圆交互与骨架**：首页「最近交过」、单行顶栏与待审快切、底部轻量审阅条、右下核对单与全部退路表单、统一页内标注、一次点开一次关的放大看图（含跟题作答）、手机适配，以及给写板人开箱即用的**紧凑题条样式、局部裁切放大、标注直配卡片**与发布检查。
- **写板的人只管内容组织**：决定问哪几道题、每组标注单问一题、划清哪块放进页尾记录折叠区、用普通图片加标准标注坐标。**不再允许各 Agent 自己写看图弹层或手写一套单选表单**，照平台提供的一套极简属性写即可（写法见附表二）。

## 分批

每批都可单独发到 `4400` 上直接试用，第一批先落最常用的日常答题闭环（每批改动文件明细见附表五）：

| 批 | 做什么 | 验收看什么 |
| --- | --- | --- |
| 1 | **日常答题主线与首页闭环**：画布改用底部轻量审阅条（进度、下一题、唯一标注入口、开核对单、记录、收折）；右侧推挤侧栏退成右下角不压暗核对单（接入另行定稿的外观，保留全部表单、标注、贴图、备注、历史与采纳通知）；顶栏标题加待审快切；首页在「等你拍板」下新增「最近交过」并在待审行显示未交草稿提示 | `1440×856` 下从首页进真实 6–8 题评审板，不手动滚动即可借「下一题」答完、框选 1 处标注、打开右下核对单核对后提交（画布不变暗不晃动）；回首页立刻在「最近交过」看到刚交的摘要与采纳状态；390px 手机端底条贴底、核对单从底部上拉且无横向溢出；已发布旧板照常能答 |
| 2 | **放大看图补齐 + 平台级直连图文与紧凑题条**：放大看图补上跟题快捷作答、标点显隐与漫游、点击局部裁图直开整屏原图，并补齐单击关图；桥接层提供单行紧凑题条、零切图局部放大、标注自动拆成直配局部大图卡片三种声明式能力，以及页面自绘控件报错提示；同步更新写板规范与唯一模板 | 放大看图一次点开、一次回到原处，放大时可直接选答该题；用新模板只写语义标记和标注文件（不手写样式与脚本），在 `4400` 呈现 52–74px 单行题条、局部 1:1 大图直配说明（正文 ≥ 11px）与右上角「不同意」；旧板原样不受影响 |
| 3 | **发布时 5 项结构检查（只警告，不阻断）**：在发布命令里补齐 5 类静态警告——最后一题后仍有未收折标注、题离画面太远、同图重复标注、自写看图层（增强）、图源或排布过小 | 用反例页与真实板子实测发布：5 类问题准确报出行号与文件且仍允许发布，已折叠的记录区、对照图、显式纯文字题与豁免图片均零误报 |

## 已经能定的

- 放大看图时，原始大小下再点一次图就关掉；要放大用滚轮或顶栏的加号。开发者同意的第 3 轮稿就是这样。
- 旧板子的排版一概不变。新板子写一行属性，标注就自动变成“局部大图配说明”。
- **核对单里能直接填、直接改每一道题**，包括没答的、改主意的、页面里没画的，不用跳回画面。开发者 2026-12-28 看过三种画法后说“没有之前好用了，之前可以在核对单里面填表单”：只能看、只能跳回去的核对单不要。
- **每道选择题都有“其他，按我说的来”**，画面旁、核对单里、放大看图时都一样。现在的 4400 自动带这一项，新稿的单行题条漏了，要由平台自动补；自绘板没画这一项时，发布给警告。
- 开发者 2026-12-28 同意开工第 1 批，核对单选了选项按钮版（`artifacts/sheet/` v5 左栏）。那版只有一张能直接填的题目清单，以前交过的从右上角“交过 N 次”进，所以下文写的“核对提交／全部题目／记录”三个标签不再做，一律以这版为准。

---

## 附表一：逐项择优（现版 4400 vs 新稿，含与 t27 急修衔接）

### 两边都有、逐项比出来的

| 项目 | 现版 4400（含 t27） | 新稿（第 3 轮） | 融合后用哪个 | 为什么比两边都好 |
| --- | --- | --- | --- | --- |
| 顶栏与画布 | 单行 44px 顶栏（返回、标题、版本、标注、看法、全屏、答题/提交、更多、搜索、状态、明暗）；画布贴边铺满 | 单行 44px 顶栏去掉重复的「标注」与旧侧栏钮，标题可点开快切其他待审板 | **用现版 44px 顶栏骨架 + 新稿减重与标题快切** | 留住 t27 已做好的搜索/状态/看法/全屏/工具提示防滞留，又彻底消除顶栏与底条两个「标注」并减少多板来回跳首页 |
| 审阅进度与提交入口 | 宽屏靠顶栏同一个按钮在「答题 N」与实色「提交 N」间切换；窄屏另加底部提交条；无「下一题」按钮 | 底部居中轻量审阅条：题数进度（可点选跳转）、「下一题 ↓」、唯一「标注」开关、实色「核对提交」、记录快捷钮、收折钮 | **用新稿底条**（窄屏自然贴满底边，取代两套分开实现） | 视线停在画布下半部时顺手按「下一题」和「核对提交」，宽窄屏统一一套交互，底条可一键收折到角落不挡图 |
| 右侧答题栏与核对单 | 宽屏用 `nb-layout` `Splitter` 并排推挤画布，可拖宽；页面内可答时缺省收起，有 `ask` 页外题时默认展开 | 右下角滑出浮层，不压暗也不推挤画布；分「核对提交（已动摘要）/ 全部题目（完整表单）/ 记录」三标签；页面里答不了的题自动置顶 | **用新稿形态与三标签结构 + 现版完整表单能力**（外观由 `sheet` 定稿决定） | 打开核对单时画布不重排、不闪烁、能直接对着图核对，同时把 `AnswerForm` 的逐题贴图、改答、只读历史、作废提示与 `NotifyStatus` 原封留住 |
| 题目与选项排法 | `[data-nbdev-option]` 原地可点，但默认仍沿页面块状竖排，题末另挂一块 Shadow DOM 条；复杂板常占 150px 以上 | 单行紧凑题条（52–74px）：题号、短题干、横向选项、折叠式「补一句 / 附图 / 清除」与「下一题 ↓」 | **平台新增声明式单行题条样式，旧板保持原样** | 1440×856 下把近 88% 高度还给画面，同时不破坏已发布旧板的排版 |
| Agent 标注与说明展示 | `<figure data-nbdev-marks>` 自动画框、连续编号、避让标签（`marks-layout.ts`）与旁侧/底部列表，点击标签可回“不改/写一句” | 每处差异拆成局部 1:1 大图，文字直接写在图正上方，右上角点「不同意」写意见，不用记编号；每组单问一题，记录收进页尾 `<details>` | **平台保留整图叠标模式，新增声明式局部直配卡片模式** | 整图纵览与局部精细对照各得其所，新板告别小图编号压字和来回对号，仍共用同一份 `marks.json` 与同一套回复入草稿链路 |
| 页内统一标注 | 顶栏开标注，框选元素/图片局部，Shadow DOM 实时重算、元素消失标“原来的位置没了”、支持全键盘与全屏子页 | 入口挪到底条唯一「标注」钮（保留快捷键 `A` 与 `Esc` 逐层退），其余交互一致 | **内核全留现版 t27，入口挪到底条** | t27 已打磨好的键盘遍历、遮挡裁切、内嵌/全屏子页透传与缺失提示零损失 |
| 放大看图与对比 | `ArtifactLightbox` 支持滚轮缩放 1–6x、平移、双击 2x、左右翻页、单图/并排/叠图滑块、放大态标注重排与框选；`back-layers` 接管返回键 | 一次点开、一次关掉；放大时底栏带出关联题快捷作答、标点显隐开关与标点前后步进 | **以现版 + 急修为底，补齐新稿跟题作答、标点显隐/步进与关图策略** | 保留 t27 完整的并排同步缩放与叠图滑块，补齐“放大看清后直接选答”与一键关图 |
| 首页结构 | 「收件箱」（含待答题与撞号、上方挂待处理通知提醒）+「Work 卡片」（30 天活跃 + 其余折叠） | 「等你拍板」（加本地未交草稿标与必答数）+ 新增「最近交过」（答复摘要、采纳状态、一键通知/看答复）+「在动的 Work」 | **保留现版收件箱与 Work 卡片，在收件箱下直接插入「最近交过」** | 开发者交完答复立刻能在首页一眼确认 Agent 接住没有，不用点进产物再翻历史；保留现版撞号细节与 30 天折叠规则 |
| 提交速度与状态提示 | 现版主仓提交后全量重算慢且只写“在等别的写入完成” | 原型模拟快速落盘并当场切出回执卡片与采纳区 | **直接衔接 `w22-t27-review-canvas` 急修** | 急修已用 `readTaskArtifacts` / `withTaskArtifacts` 做单 Task 局部刷新并给分阶段提示 `slowText`，本清单不重复改锁与刷新引擎 |

### 与急修分支 `w22-t27-review-canvas` 的衔接边界（不重复安排）

- **提交慢（急修已解）**：急修在 `core/status.ts`（`readTaskArtifacts` / `withTaskArtifacts`）、`core/sources.ts`（worktree `git status` 移入后台并限 4 并发）、`core/git.ts`（进程内最多 8 个 git 并发）、`server/state.ts`、`server/writes.ts` 与 `web/host/writes.ts`（`slowText`）完成了局部刷新与限流。本清单第 1 批合入前以急修进入 `master` 为基线；首页「最近交过」直接复用 `withTaskArtifacts` 在答复写入后当场更新该 Task 的最近答复摘要，不重新引入全量扫描。
- **点图开两层与点图外关（急修已解一半）**：急修在 `bridge/lightbox-trigger.ts` 新增 `insidePageOverlay` 与 50ms 点击接管检测（防页面自建浮层叠开两层），并在 `parts/ArtifactLightbox.vue` 补上了点击图外空白处关图（`onPaneClick`）。本清单第 2 批只在其上增量补三件：补齐 100% 时单击图片本身关图、底部跟题快捷作答条、点击局部裁图直开整屏原图。

### 原型里有、实装不进产品的项

- 演示用的“模拟断线开关”“模拟 Agent 已采纳”按钮与内置示范数据切换：仅原型演示用，**不做**。
- 画布顶部的第二层常驻目录条（`.board-nav`）：会在 44px 顶栏下多占 36px 形成双层顶栏；改由底条题数进度按钮点开快跳菜单承接，**不常驻占高**。
- 原型里第 3 轮为单份演示手写的固定 `crop` 像素坐标与 `flow-compare`：改由平台通用声明式属性替代。

---

## 附表二：归平台 vs 归写板的人，及最省事写法

### 职责划分

| 事项 | 归属 | 为什么这样分 |
| --- | --- | --- |
| 首页「最近交过」、待审草稿提示、顶栏标题待审快切 | **平台** | 跨产物汇总与本机草稿状态只有面板知道，所有板子自动获得 |
| 底部审阅条、进度与「下一题」、唯一「标注」开关、右下核对单与全部退路表单 | **平台** | 审阅节奏与提交权归宿主，写板人不能也无需再画提交或核对 UI |
| 放大看图（1-tap 开关、返回键、并排/叠图、跟题作答、标点漫游） | **平台** | 彻底根治“各 Agent 各写各的看图层导致点返回直接退出评审页”的老毛病 |
| 紧凑单行题条样式、局部裁切 1:1 放大呈现、标注自动拆成直配局部大图卡 | **平台提供，写板人一行声明** | 避免每个 Agent 复制几百行 CSS/JS 或切几十张小图进 Git，统一观感与字号底线 |
| 拆哪几道题、每组标注单独包成一题、哪块收进末尾记录折叠区 | **写板的人** | 属于评审内容的业务边界，平台无法替作者决定哪些要拍板、哪些只作记录 |
| 选准局部框坐标（`marks.json` 或裁切框）、写短句说明与改法、保证每题与画面相邻 | **写板的人（发布时平台警告把关）** | 画面焦点与文案质量取决于设计任务本身；平台在发布时用 5 条警告兜住明显失误 |
| 页面里确实要自绘复杂交互原型（如可点原型、动态切换） | **写板的人**（须用 `data-nbdev-embed` 或 `data-nbdev-ui="custom"` + `<dialog>` + `data-nbdev-no-zoom`） | 让交互原型自由发挥，同时不破坏返回键与单层看图契约 |

### 给写板 Agent 的最省事写法（零手写 CSS、零手写 JS、零切图）

引入 `/_nbdev/libs/nb-ui-tokens.css` 与平台桥接后，写板人只需三种声明式写法：

1. **一屏一题（单行紧凑题条 + 画面紧挨在下方）**：
```html
<section data-nbdev-question="name-place" data-nbdev-type="single"
         data-nbdev-recommend="panel" data-nbdev-layout="ribbon">
  <h2>Bot 的名字和头像写在哪</h2>
  <p data-nbdev-desc>工作台顶栏和面板头都写会变成双层顶栏。</p>
  <div data-nbdev-option="panel" data-nbdev-label="写在面板头">白纸第一行，顶栏只留状态点</div>
  <div data-nbdev-option="workbench" data-nbdev-label="写在工作台顶栏">面板单独开在右栏时看不到是谁</div>

  <!-- 直接复用整屏原图做局部 1:1 放大，点图自动打开整屏原图 -->
  <div data-nbdev-compare>
    <figure><figcaption>方案 A · 定稿</figcaption>
      <img src="img/why-draft.webp" data-nbdev-crop="0,0,100,14" alt="定稿面板头">
    </figure>
    <figure><figcaption>方案 B · 真机</figcaption>
      <img src="img/why-real.webp" data-nbdev-crop="0,0,100,14" alt="真机顶栏">
    </figure>
  </div>
</section>
```

2. **一组标注单问一题（平台自动按 `marks.json` 拆成直配局部大图卡，无需手写卡片与编号）**：
```html
<section data-nbdev-question="why-group" data-nbdev-type="single"
         data-nbdev-recommend="all-ok" data-nbdev-layout="ribbon">
  <h2>“为什么总不如稿子好看”这 5 处，照定稿重做行吗</h2>
  <div data-nbdev-option="all-ok" data-nbdev-label="这 5 处都照做">直接按定稿样式重做</div>
  <div data-nbdev-option="need-edits" data-nbdev-label="有几处要改">在下面对应那块点“不同意”</div>

  <!-- 只要加 data-nbdev-marks-view="cards"，桥接脚本自动为每条标注生成局部 1:1 裁图卡、
       把 reason/suggestion 放图正上方、加右上角“不同意”钮；带 parallel 的对照图自动双拼 -->
  <div data-nbdev-compare>
    <figure data-nbdev-marks="marks/why-draft.marks.json" data-nbdev-marks-view="cards">
      <img src="img/why-draft.webp" alt="定稿">
    </figure>
    <figure data-nbdev-marks="marks/why-real.marks.json" data-nbdev-marks-view="cards">
      <img src="img/why-real.webp" alt="真机">
    </figure>
  </div>
</section>
```

3. **只作记录、不用看的标注（放最后一题之后，用折叠块收起，发布检查自动豁免）**：
```html
<details data-nbdev-archive>
  <summary>只作记录，不用看：其余 24 处标注</summary>
  <!-- 备查列表或图 -->
</details>
```

---

## 附表三：旧板子兼容与手机端（390px）落位

### 已发布的旧板子兼容矩阵

| 旧板类型 | 新版 4400 表现 | 会不会坏 |
| --- | --- | --- |
| 传统表格式/竖排 `data-nbdev-question` + `data-nbdev-option`（t23/t25） | 未写 `data-nbdev-layout="ribbon"` 时沿用现版原地选项绑定与题末轻条；同时自动享受底条「下一题 / 标注 / 右下核对单」 | 不坏，且免翻右侧常驻栏 |
| `data-nbdev-ui="custom"` 自绘交互板（t25/t29） | `window.nbdev.draft` / `context` / `embed` / `stage.openFullscreen` 全部向后兼容；自绘控件若抛错，底条轻提示可切去核对单「全部题目」填答 | 不坏，多一层容错退路 |
| 已有 `data-nbdev-marks` 整图叠加板（t27，如 Bot 面板 v1–v4） | 未写 `data-nbdev-marks-view="cards"` 时维持现版整图虚线框 + 自动避让标签 + 旁/底列表 | 100% 保持原貌 |
| 0 题纯展示/讲解板，或仅 `nbdev ask` 登记的无页面提问集 | 0 题板底条自动隐藏进度与「下一题」，只留「标注」和「记录」；无页面提问集延续现版直接展示完整表单 | 不坏 |
| 带旧版本切换、已关闭、来自分支的只读板 | 底条切换为只读状态提示（旧版本给一键「切回最新」钮），标注与表单按现版禁用，历史与已交图片仍可点开看 | 不坏 |

### 手机端（390×844）落位

- **顶栏（44px 单行）**：只留导航菜单钮、返回、截断标题、版本号（若有）与「更多」；看法、全屏、搜索、通知与明暗延续 t27 已做好的收纳进「更多」菜单（`ArtifactPage.vue:420-439`）。
- **底条（54px 贴满底边）**：去掉宽屏的浮动圆角边距与「下一题」文字宽钮，保留题数进度（点击弹出快速跳题列表）、「标注」图标钮、实色「核对提交」主钮，触控热区 ≥ 40px，零横向溢出。
- **核对单（底部上拉抽屉）**：在 `< 640px` 下自动转为底部上拉抽屉（高 `82vh`，顶部拖拽条 + 半透遮罩），支持点遮罩或系统返回手势关闭（复用 `useBackLayer`），不留右缘小浮卡避免把 390px 屏幕遮碎。
- **页内题条与直配卡**：`< 780px` 下单行题条自动折为两层（题干在上、选项纵排在下），左右双拼直配卡自动折为上下紧贴（定稿在上、真机在下），保证每一题与它问的画面依然相邻。

---

## 附表四：发布时的 5 项检查（先只警告，不拦发布）

全部挂在 `publishArtifact`（`core/artifact-ops.ts`）的静态检查阶段，仅输出 `warnings[]`、退出码保持 0，不阻断发布：

| 检查项（建议警告码） | 怎么判断（静态，不起浏览器） | 会不会误报与怎么压低误报 |
| --- | --- | --- |
| **1. 最后一题后还有标注**（`marks_after_last_question`） | 在 `parseQuestionMarkup` 遍历 DOM 时记录同一 `.html` 页面内最后一个 `[data-nbdev-question]` 与每个 `[data-nbdev-marks]` 的节点顺序；若存在标注出现在最后一题之后，且不在 `<details>` 或 `[data-nbdev-archive]` 内，报出页面与行号 | **误报极低**：0 题板不触发；子页跨文件不混算；明确收进 `<details>` 或 `[data-nbdev-archive]` 的记录区直接豁免 |
| **2. 题离画面太远**（`question_far_from_visual`） | 仅在页面本身含视觉元素（`<img>` / `<figure>` / `[data-nbdev-embed]`）时检查两类典型脱节：① 某道 `[data-nbdev-question]` 内部及紧邻前一个兄弟块均不含任何图/原型（典型如“顶上一个原型，底下堆一串题”）；② 单道题内塞入超过 6 张未分组大图或纯文字超过 1200 字导致跨多屏 | **有轻度误报可能**：带图板子里偶尔夹一道纯文字题（如“命名选哪个”）会触发；提供显式豁免属性 `data-nbdev-text-only` 即可静音，且只警告不拦发布 |
| **3. 标注重复**（`duplicate_marks`） | `publishArtifact` 已完整读取并校验所有 `marks.json`（`artifact-ops.ts:285-318`）；遍历所有非 `numbering: "parallel"` 的图，若同一规范化 `img src` 被多处标注引用且出现重叠 `box`（IoU ≥ 0.7）或完全相同的 `(category, label)`，报出重复的文件与条次 | **误报极低**：`parallel` 对照图明确豁免；要求同图源 + 框重叠或同分类同标签，同一画面两处不同位置写类似词不误报 |
| **4. 自写看图层**（`custom_image_viewer`） | **主仓 `core/page-viewers.ts` 已有**（查静态 `onclick`、`data-zoom-*`、`data-lightbox`，有 `<dialog>` 或 `data-nbdev-no-zoom` 不报）；补一条脚本层辅助扫描：页面无 `<dialog>` 且无 `data-nbdev-no-zoom` 时，若内联 `<script>` 或同页引用脚本同时出现点击监听与看图遮罩词（`lightbox` / `zoomModal` / `imageViewer`），补发警告 | **误报低**：已用 `<dialog>` 或显式标 `data-nbdev-no-zoom` 的子原型不触发；即使极少数脚本变量名碰巧命中，也仅给提示 |
| **5. 图太小**（`image_too_small`） | 复用 `core/attachments.ts` 已引入的 `image-meta` 在 `checkImages` 顺手读取图片头像素宽高，只报两类确定无疑的小图：① 挂了 `data-nbdev-marks` 且标注 ≥ 3 条、但自然宽 `< 600px` 的图；② HTML 上显式设了小显示宽（`width < 420`）或在 `data-nbdev-compare` 同行并排 ≥ 3 张自然宽 `≥ 1200px` 整屏图的容器（跳过 `< 80px` 图标） | **有中等误报风险，故意收窄判据**：静态发布不跑浏览器，算不出外部 CSS 网格真实宽度，也不容易区分“天然窄栏截图”与“压糊的大图”；因此只抓上述确定低清/硬缩场景，复杂排版字号（≥ 11px）留给设计阶段真 Chrome 自检把关 |

---

## 附表五：能力与数据核对及分批改动文件清单

### 1. 新稿能力逐项核对（现在就有 / 要补什么 / 不做）

| 新稿能力 | 现状结论 | 源码依据与实装做法 |
| --- | --- | --- |
| 首页「等你拍板」收件箱、待答数、提问者会话状态、撞号提醒 | **现在就有** | `server/views.ts:43`（`/api/overview`）、`web/pages/HomePage.vue`、`web/parts/InboxList.vue` |
| 首页待审行显示本机未交草稿提示（“草稿 · 已动 N 项”） | **现在就有数据，补前端读取** | 草稿按 `workId/taskId/artifactId` 存于 `localStorage`（`web/host/answer-draft.ts`、`prefs.ts`），首页组件直接读取即可，零后端改动 |
| 首页「最近交过」（产物、答复时间与摘要、Agent 采纳状态、一键通知/看答复） | **要补轻量服务端字段 + 前端块** | `core/status.ts:116` 的 `summarizeArtifacts` 已经对每个产物调了 `readArtifact` 拿到全部 `answers` 与 `adoption`，只需给 `ArtifactSummary` 增加 `lastAnswer` 摘要（`answerId / submittedAt / version / valueCount / annotationCount`）并在 `overviewView` 输出 `recentSubmitted`，**零额外磁盘读**；一键通知复用现有 `/api/notify` 与 `useNotifyActions` |
| 顶栏 44px 单行、版本切换、看法、全屏、搜索、通知状态、明暗 | **现在就有** | `web/pages/ArtifactPage.vue:483-637` |
| 顶栏标题下拉快切其他待审板 | **要补前端** | 复用 `/api/overview` 缓存的收件箱，给标题配 `DropdownMenu` |
| 底部轻量审阅条（进度、下一题、唯一「标注」、核对提交、记录、收折） | **要补前端** | 新建 `web/parts/ReviewDock.vue`，进度与未答题序直接取自 `ArtifactPage.vue` 已有 `data.questions` 与 `answerDraft`，跳转复用 `bridge.reveal(id)` |
| 右下角不压暗核对单（核对提交 / 全部题目 / 记录三标签；承载页外题、作废旧答、改答、之前几版只读、备注贴图、回执与采纳） | **数据与写接口现在全都有；要补容器与摘要首屏** | 全部写接口、校验、贴图、标注与通知已在 `AnswerForm.vue`、`AnnotationList.vue`、`AnswerHistory.vue`、`NotifyStatus.vue`、`QuestionPanel.vue` 齐备；拆出右下角浮层容器（外观按 `sheet` 定稿装入）与「核对提交」摘要视图，移除宽屏 `Splitter` 推挤 |
| 页面自绘控件异常时退回核对单原生表单 | **原生表单现在就有；要补错误监听提示** | 核对单「全部题目」始终用 `QuestionControl.vue`；在 `answer-bridge.ts` 监听 `error` / `unhandledrejection` 上报宿主亮一条轻提示引导切到「全部题目」 |
| 放大看图点图外关、防两层叠加、返回键逐层关、并排与叠图滑块 | **现在就有（含急修）** | `parts/ArtifactLightbox.vue`、`bridge/lightbox-trigger.ts`（含 `w22-t27-review-canvas` 急修）、`host/back-layers.ts`、`bridge/page-layers.ts` |
| 放大看图：跟题快捷作答、标点显隐/漫游、100% 单击图片关闭 | **要补前端** | `lightbox-trigger.ts` 收集图片时顺带取最近 `[data-nbdev-question]` 题号进 `LightboxImageItem.questionId`；`ArtifactLightbox.vue` 底部渲染该题快捷选卡（直写宿主草稿）与标点显隐/步进 |
| 单行紧凑题条（`data-nbdev-layout="ribbon"`）、零切图局部放大（`data-nbdev-crop`）、标注自动直配卡片（`data-nbdev-marks-view="cards"`） | **要补桥接层与模板** | 扩展 `bridge/answer-bridge.ts`、`bridge/agent-marks.ts`、`bridge/lightbox-trigger.ts`（裁图点开直达整屏原图），不改 `marks.json` 或答复入库格式 |
| 发布 5 项结构检查（只警告） | **1 项已有，补 4 项与 1 项增强** | 已有 `core/page-viewers.ts`；在 `core/questions.ts`、`core/marks.ts`、`core/artifact-ops.ts` 与 `cli/output.ts` 补齐其余 4 项并复用 `image-meta` |
| 原型演示项（“模拟断线”“模拟已采纳”、第二层常驻目录条） | **不做** | 真实断线保草稿与重试已有（`host/writes.ts` + `useAnswerDraft`）；目录跳转收进底条进度菜单不另占高度 |

### 2. 分批改动文件与验证清单

| 批 | 碰哪些文件 | 衔接与验证 |
| --- | --- | --- |
| **第 1 批** | 后端：`packages/dev-panel/src/core/status.ts`（`ArtifactSummary.lastAnswer` 并在急修 `readTaskArtifacts` 中同步带上）、`src/server/views.ts`（`overviewView` 输出 `recentSubmitted`）；前端：`src/web/host/types.ts`、`src/web/pages/HomePage.vue`、`src/web/parts/InboxList.vue`、新增 `src/web/parts/RecentSubmittedList.vue`、`src/web/pages/ArtifactPage.vue`、新增 `src/web/parts/ReviewDock.vue` 与 `src/web/parts/ReviewSheet.vue`（按 `sheet` 定稿接入外观，复用 `AnswerForm` / `AnnotationList` / `AnswerHistory` / `NotifyStatus` / `QuestionPanel`）、`docs/panel.md` | **先等 `w22-t27-review-canvas` 合入 master**，不改写锁与局部刷新框架；单测覆写 `overviewView` 与 `ReviewDock` / `ReviewSheet`，真 Chrome 在 `4400` 走完 1440×856 与 390×844 亮暗两色及旧板回归 |
| **第 2 批** | 桥接与看图：`packages/dev-panel/src/web/bridge/{protocol.ts,answer-bridge.ts,agent-marks.ts,lightbox-trigger.ts}`、`src/web/parts/ArtifactLightbox.vue`、`src/web/pages/ArtifactPage.vue`；文档与模板：`packages/dev-panel/docs/{panel.md,file-formats.md,examples/review-board-expressive.html}`、`.agents/skills/design-review/SKILL.md` | 补齐 `web-lightbox.test.ts`、`answer-bridge` 与 `agent-marks` 单测；在 `4400` 上用新模板实测一块真实评审板与一块已发旧板，验证直配卡片正文 ≥ 11px、点击局部图直开整屏、放大态选答实时同步草稿与右下核对单 |
| **第 3 批** | 发布检查：`packages/dev-panel/src/core/{questions.ts,marks.ts,page-viewers.ts,artifact-ops.ts}`、`src/cli/output.ts`、`docs/{cli.md,file-formats.md}` 及对应测试 `questions.test.ts`、`page-viewers.test.ts`、`artifacts.test.ts` | 针对 5 类警告各写正例、豁免例与零误报单测；抽查历史真实评审板运行 `publish` dry/单测校验，确认只报真实问题且退出码为 0 |

---

## 依据

- 开发者答复与任务记录：`.agents/works/w00022-dev-panel/tasks/t29-review-flow-redesign/README.md`、`artifacts/review/answers/20261228T035150710Z-16cdd49a.json`、`artifacts/sheet/index.html`。
- 面板合同与文件格式：`packages/dev-panel/docs/{panel.md,file-formats.md,cli.md,examples/review-board-expressive.html}`、`.agents/skills/design-review/{SKILL.md,fidelity.md}`。
- 前端与桥接源码：`packages/dev-panel/src/web/{pages/HomePage.vue,pages/ArtifactPage.vue,parts/ArtifactLightbox.vue,parts/AnswerForm.vue,parts/AnswerHistory.vue,parts/AnnotationList.vue,parts/InboxList.vue,host/artifact-bridge.ts,host/answer-draft.ts,bridge/protocol.ts,bridge/answer-bridge.ts,bridge/agent-marks.ts,bridge/lightbox-trigger.ts}`。
- 核心与服务端源码：`packages/dev-panel/src/core/{status.ts,questions.ts,marks.ts,page-viewers.ts,artifact-ops.ts,attachments.ts}`、`packages/dev-panel/src/server/views.ts`。
- 急修衔接依据：worktree `w22-t27-review-canvas` 相对 `master` 的 diff（`core/status.ts`、`core/sources.ts`、`core/git.ts`、`server/state.ts`、`server/writes.ts`、`web/host/writes.ts`、`web/bridge/lightbox-trigger.ts`、`web/parts/ArtifactLightbox.vue`）。
