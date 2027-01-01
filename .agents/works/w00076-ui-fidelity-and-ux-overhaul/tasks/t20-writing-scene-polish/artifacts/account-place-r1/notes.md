# 场景模式头像与设置位置方案报告

离线可点对照稿：`/tmp/w269-place/index.html`（缺省亮色、带 Windows 窗口按钮，支持即时切换 4 种放法、场景/IDE、6 个场景、侧栏展开/收起、Win/macOS/无窗口按钮、亮/暗、3 种登录态；头像、设置、`☰` 菜单、书名均可点开）。

2 倍图目录：`/tmp/w269-place/shots/`（每种放法各两张：侧栏展开 `*-open.png`、侧栏收起 `*-collapsed.png`，1440×900 @2x，亮色，带 Windows 窗口按钮）。

---

## 一、先查清的四条现状事实

### 1. 桌面版标题栏窗口按钮在哪、占多宽、离现有头像多远

- **三端形态差异**（`packages/neuro-book/desktop/src/bun/index.ts:101-108`、`332-336`、`430`；`packages/neuro-book/src/web/host/desktop-frame.ts:71`）：
  - **Windows**（WebView2 ≥ 123）：采用 `DESKTOP_FRAME_PAGE_CONTROLS` + `titleBarStyle: "hiddenInset"`，由页面右上角固定浮层 `DesktopFrame.vue` 自绘「最小化 / 最大化 / 关闭」（`packages/neuro-book/src/web/components/DesktopFrame.vue:36-52`、`92-101`）。
  - **macOS**：采用 `DESKTOP_FRAME_NATIVE_CONTROLS` + `titleBarStyle: "hiddenInset"`，保留系统左上角红绿灯（偏移 `x: 8, y: 4`），右上角**没有**页面窗口按钮（`controls = false`），左侧预留 `--nb-window-controls-start: 80px`（`packages/neuro-book/src/web/styles.css:268-271`）。
  - **Linux**：`frameKind = null`，`titleBarStyle: "default"`，走系统原生标题栏，页面内不绘制任何窗口按钮。
- **Windows 窗口按钮尺寸与距现有头像的距离**（`packages/neuro-book/src/web/styles.css:243-260`；`DesktopFrame.vue:115-146`；`packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSceneBar.vue:305-308`）：
  - 右上角窗口控制区总宽 `--nb-window-controls-width: 120px`（前导 `18px` 居中 `1px` 竖线 + 3 个 `34px × 44px` 按钮，工作台标题栏高 `44px`）。
  - 现有场景标题栏 `.scene-bar__end` 靠 `padding-inline-end: var(--nb-window-controls-width)`（`120px`）叠加标题栏右内边距 `8px` 让位。
  - 在 1440px Windows 窗口下，现有右上角头像（28px）右缘在 `x = 1312px`（中心 `1298px`）：
    - 距竖分隔线中心仅 **17px**；
    - 距「最小化」热区左缘仅 **26px**；
    - 距「关闭（×）」热区左缘 **94px**（两按钮中心距 **125px**）。
  - 视觉上 `☾ ⚙ 小 | — □ ×` 六个小图标紧连成一排，且在 1440px 写入场景下右侧连同「本章剧情 / 禅模式 / 场景·IDE」几乎贴到正中的六场景切换条。

### 2. 左上角 `☰` 和书名按钮现在点开是什么

- **`☰` 应用菜单**（`WorkbenchSceneBar.vue:156-158`、`WorkbenchTitleBar.vue:242-254`、`packages/neuro-book/src/plugins/workbench/web/titlebar/menu-items.ts:15-28`）：
  - 点开是 4 组二级菜单（`文件`、`编辑`、`视图`、`帮助`）+ 分隔线 + 底部的 **`软件设置`**（`id: "settings"`）。
  - 结论：**里面已有「软件设置」，没有账号入口。**
- **书名按钮（`📘 星瑕`）**（`packages/neuro-book/src/plugins/projects/web/components/TitlebarBookButton.vue`、`packages/neuro-book/src/plugins/projects/web/plugin.ts:68-77`、`BookInfoDialog.md:8-10`）：
  - 点击不是下拉菜单，而是直接触发 `nbook.project.book-info`，打开 `860×636` 的「书籍信息」弹窗，管的是**这本书自身**（封面、书名、简介、故事时间、单书设置、文件、导出、切换作品、回到书架）。
  - 结论：**里面既没有账号，也没有应用级软件设置。**

### 3. 六个场景的左侧栏、底栏与收起 / 禅模式 / 窄窗口状态

| 场景 | 声明位置 | 是否有左侧栏 | 侧栏底部现状 |
| --- | --- | --- | --- |
| 写作 | `workbench/shared/scenes.ts:235-278` | 有（章节目录，默认 275px，最窄 200px，`sizes.ts:58-60`） | 40px 常驻底栏（`ChaptersView.vue:779-815`）：`全书 N 字 / 今日 N 字` + 密度与定位钮（多选或搜索时切工具条） |
| 设定 | `workbench/shared/scenes.ts:280-309` | 有（设定目录树 `EntriesPanel.md:10-16`） | 无常驻底栏（仅筛选态显一条摘要栏） |
| 因果 | `plot/shared/scenes.ts:32-47` | **无**（`sidebarContainer: null`，整幅画布） | 无 |
| 编排 | `plot/shared/scenes.ts:48-65` | 有（设定目录树） | 无常驻底栏 |
| Agent | `workbench/shared/scenes.ts:311-337` | **无**目录侧栏（`sidebarContainer: null`）；`agentMode: "stage"` 在舞台最左侧自带 48px Bot 竖轨 | Bot 竖轨底部目前空着 |
| 扮演 | `roleplay/shared/scenes.ts:18-44` | 有（卡库与局次 `LibraryRail.md:8-11`） | 无常驻底栏 |

- **侧栏收起**（`WorkbenchShell.vue:509-520`）：整块左侧栏岛消失，只在主编辑区标签条左上角冒出一个 28px 展开钮。
- **禅模式**（`WorkbenchShell.vue:2065`、`WorkbenchZenBar.md:8-24`）：标题栏、侧栏、标签条、写作搭子全部隐藏；仅鼠标移到顶缘时浮出 36px 禅顶栏（内有退出、字数和明暗/排版，无账号与设置）。
- **窄窗口**（`scene-bar.ts:33`、`scene-projection.ts:80`）：`< 720px` 时书名、场景动作收进 `☰`，六场景折成下拉菜单，模式切换折成单个 `IDE` 钮；`< 640px` 自动收起左侧栏。

### 4. IDE 模式左下角现状与活动栏隐藏时的去处

- **IDE 活动栏**（`sizes.ts:47`、`WorkbenchToolStrip.vue:429-461`）：左侧 48px 固定窄轨，底部 `.workbench-tool-strip__footer` 竖排「写作统计」与真实 `AccountAvatar`（`placement="rail"`，浮层向右展开）；「日夜」与「设置齿轮」目前在 IDE 标题栏右端。
- **活动栏隐藏时**（`WorkbenchShell.vue:2081`）：当 `effectiveDoc.hiddenBars` 包含 `"activitybar"` 时，工作台自动把 `account` 传给 `WorkbenchTitleBar` 右端紧挨设置齿轮，同一屏绝不出现两个头像。

---

## 二、三种不同放法 + 对照方案

以下四组均可直接在 `/tmp/w269-place/index.html` 中即时切换体验，对应 2 倍图均已与真机截图（`signed-in_light_1440.png`、`ide_signed-in_light_1440.png`）并排核查。

### 对照：维持右上角（现状）
- **位置**：标题栏最右端 `本章剧情 禅模式 ｜ 场景 IDE ｜ ☾ ⚙ 小 | — □ ×`（距关闭中心 **125px**）。
- **截图**：`/tmp/w269-place/shots/baseline-open.png`、`/tmp/w269-place/shots/baseline-collapsed.png`
- **一句好处**：与书架页右上角位置完全一致，零改动成本。
- **一句代价**：带 Windows 窗口按钮时六个图标连成一串紧挨关闭按钮易误触，且 1440px 下把标题栏右半边塞到快顶着正中的场景切换栏。

### 放法 A：标题栏左翼固定区
- **位置**：`[☰]`（间隔）`[小] [⚙] [☾]` ｜ `[📘 星瑕]`，头像放书名左侧固定坐标，离关闭按钮中心 **1365px**；头像与书封之间由齿轮和日夜缓冲，两个色块不打架；点头像弹层向下左对齐展开。
- **截图**：`/tmp/w269-place/shots/plan-a-open.png`、`/tmp/w269-place/shots/plan-a-collapsed.png`
- **一句好处**：不占正文一像素宽或高，标题栏左右配重瞬间平衡，无论有无左侧栏、侧栏收不收起都在同一个固定坐标。
- **一句代价**：标题栏左半边变长，遇到长书名（或 macOS 左侧 80px 红绿灯 + 1024px 窄窗）时更容易挤压中间六场景的留白，需要更早截断书名。

### 放法 B：左缘 44px 静默窄轨（无框落窗体底）
- **位置**：整个场景工作区最左缘留出一条 **44px、无边框无背景卡、直接落在大地色窗体底**的静默窄轨：
  - 顶部放唯一的「收起/展开侧栏」钮（目录头和收起态标签条不再重复画），`☰` → `◧` → `☾` → `⚙` → `小` 五个图标严格落在同一条 `x = 22px` 垂直中轴线上；
  - 底部竖排 `☾ / ⚙ / 小`（距关闭按钮中心 **1638px**，位于窗口对角线另一端），点头像浮层向右上方展开，与 IDE 模式一模一样；
  - 在「因果」等无左侧栏场景依然稳稳守在左下角；在自带 48px Bot 左轨的「Agent」场景直接并入 Bot 左轨底部，绝不并排两条窄轨。
- **截图**：`/tmp/w269-place/shots/plan-b-open.png`、`/tmp/w269-place/shots/plan-b-collapsed.png`
- **一句好处**：视觉最克制耐看（零新增线条、零“双底栏”），把侧栏开关顺手归到同一固定坐标，而且场景模式与 IDE 模式的左下角肌肉记忆完全统一。
- **一句代价**：全屏常驻占去 44px 水平宽度，1024px 以下较窄窗口需要额外收起回退策略。

### 放法 C：底部 32px 静默微栏
- **位置**：窗口最底缘增加一条 32px 无框无线的静默底带，左下角横排 `[小] [⚙] [☾]`（头像中心同样对齐 `x = 22px`，距关闭按钮中心 **1645px**），浮层向上展开；右下角写作搭子胶囊相应上抬。
- **截图**：`/tmp/w269-place/shots/plan-c-open.png`、`/tmp/w269-place/shots/plan-c-collapsed.png`
- **一句好处**：一像素水平宽度都不吃，对 200px 极窄侧栏、1024px 窗口和 macOS 红绿灯最无压力。
- **一句代价**：常驻吃掉 32px 垂直高度，写作场景下会紧贴目录 40px 字数底栏叠出“双底栏”，右侧九成宽度常年空置。

---

## 三、最终推荐（含 IDE 模式建议）

### 1. 场景模式：**推荐放法 B（左缘 44px 静默窄轨）**，次选放法 A

并排对照 2 倍图后，**放法 B 的第一眼秩序感和耐看度明显高出一截**：

1. **完美回应主人的核心顾虑**：彻底离开右上角关闭按钮（从 125px 拉到 1638px 对角线另一端），又没有重蹈以前“侧栏底部单独占一行丑设置栏”或“多画横线”的覆辙——窄轨直接落在大地色背景上，没有卡片边界，没有多余分隔线。
2. **顺手解决了两个旧毛病**：
   - 标题栏右侧腾出 ~100px 呼吸感，1440px Windows 下六场景居中舒展；
   - 侧栏「收起/展开」按钮以前收起时会从目录头跳到标签栏左上角，现在固定在左轨顶端的同一坐标，开合不挪鼠标，目录头还顺手少了一个图标。
3. **跨六场景、侧栏收起均零跳变**：无论切到无左栏的「因果」、带目录的「写作/设定/编排/扮演」、还是自带左轨的「Agent」，左下角的 `☾ / ⚙ / 小` 都在眼睛余光里的同一个点。
4. 如果主人更在意 **44px 水平宽度不能让**（比如常用 1024px 小屏），则选 **放法 A（标题栏左翼）**；不推荐放法 C（写作场景下与目录底栏叠出双层底栏，横向留白太浪费）。

### 2. IDE 模式要不要跟着动：**把设置收进活动栏左下角，绝不留两处**

主人问：“顺便把 IDE 模式的设置也放到右上角，或者留两处吗？”

- **不留两处**。同一个工作台里出现两个一模一样的齿轮图标（右上角一个、左下角一个）违背直觉，也增加视觉噪音。
- **不把头像搬去右上角**：正如主人所说，IDE 模式天然适合左下角。
- **推荐做法**：**把 IDE 模式的「设置齿轮」从标题栏右上角挪进活动栏左下角**，排在「写作统计」与「头像」之间（`📊 · ⚙ · 小`，和 VS Code 一致）；IDE 标题栏右上角只保留轻量低频的「日夜」开关（或连同日夜也收进活动栏，看是否想保留一键切亮暗）。若用户隐藏了 IDE 活动栏，则沿用现有回退逻辑，把头像和设置一起自动补回标题栏右端。
- 这样做之后，配合场景模式的放法 B，**不管在场景还是 IDE 模式，找账号和找设置都在左下角同一个角落，全应用只有唯一入口**。

---

## 四、真机落地难处与注意点

如果拍板实施，三个放法在现有真机代码里各自有需要提前处理的工程点：

1. **放法 B（推荐）的真机难处**：
   - **布局骨架扩展**：场景模式目前走 `WorkbenchShell.vue` 的左右岛布局，需要给场景外壳加一条独立于左侧栏岛的 44px 左侧轨道槽（且不纳入侧栏 200px 拖拽宽度计算）；禅模式必须一并隐藏它。
   - **Agent 场景去重**：Agent 场景 `agentMode: "stage"` 自带 48px 左轨（`WorkbenchToolStrip`），落地时必须由同一个外壳槽或场景条件接管，**不能**出现外壳 44px 窄轨 + Agent 48px 窄轨两条并排。
   - **`AccountAvatar` 弹出方向与样式**：好消息是 `AccountAvatar.vue` 已支持 `placement="rail"`（向右弹出），可直接复用；只需把 `--avatar-cutout` 设为窗体底 `--bg-main`（Agent 轨内设为 `--bg-sidebar`），保证过期橙点镂空边颜色准确。
   - **窄窗口（`< 720px`）回退**：窗口极窄时 44px 左轨应自动隐藏，把头像与设置回退到 `☰` 菜单或标题栏，避免挤占编辑区。
   - **侧栏开关迁移**：需协调 `ChaptersView` / `EntriesPanel` / `LibraryRail` 与标签条左上角的展开按钮，避免和左轨顶部的 `◧` 按钮同时出现两个侧栏开关。

2. **放法 A（次选）的真机难处**：
   - **macOS + 1024px 宽度压力**：macOS 左侧自带 80px 红绿灯保留区，再叠加 `☰` + 头像/齿轮/日夜（~110px）+ 书名，左翼在 1024px 下会压缩中间六场景空间，需要给书名加更早的 `max-width` 截断或在 `< 1120px` 时收起日夜。
   - **与书架一致性**：书架右上角目前还是 `齿轮 + 头像`，若场景改去左上角，书架是否保持右上角（因为书架没有关闭按钮挤压？实际上 Windows 桌面版书架右上角同样有 120px 窗口按钮）值得一起确认。

3. **放法 C（备选）的真机难处**：
   - 写作搭子右下角悬浮胶囊（`companion-capsule`）需感知 32px 底栏抬高 `bottom` 偏移，且主编辑区与侧栏均损失 32px 垂直视口；与写作目录 40px 底栏视觉叠加难彻底消除。

---

## 五、交付与环境核查

- **离线对照稿**：`/tmp/w269-place/index.html`（已通过 Playwright 全状态自动化遍历：4 放法 × 展开/收起 × 6 场景 × IDE × 亮/暗 × Win/macOS/Web × 3 登录态 + 头像弹层与设置窗口，零报错、零水平溢出）。
- **2 倍截图（8 张）**：
  - `/tmp/w269-place/shots/baseline-open.png`
  - `/tmp/w269-place/shots/baseline-collapsed.png`
  - `/tmp/w269-place/shots/plan-a-open.png`
  - `/tmp/w269-place/shots/plan-a-collapsed.png`
  - `/tmp/w269-place/shots/plan-b-open.png`
  - `/tmp/w269-place/shots/plan-b-collapsed.png`
  - `/tmp/w269-place/shots/plan-c-open.png`
  - `/tmp/w269-place/shots/plan-c-collapsed.png`
- **仓库状态**：未改动任何产品代码、未提交、未推送。
- **后台进程**：未启动任何持久开发服务或后台浏览器，Playwright 截图进程已全部正常退出，零残留。
