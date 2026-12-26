---
schema: nbook.proposal/v1
status: accepted
created: 2026-12-26
decided: 2026-12-26
supersedes: []
superseded-by: null
specs:
  - docs/specs/search/search.md
  - docs/specs/workbench/commands.md
  - docs/specs/workbench/editor.md
  - docs/specs/workspace/history.md
adrs: []
---

# NeuroBook 全书智能查找与替换系统：超越 VS Code 的网文多域检索与安全替换方案

> 「还有一个查找系统啊，类似于 VS Code 的那种，但是要比 VS Code 好用一点啊。这个查找功能要好用一点，我们这个毕竟不是 IDE，但是更加类似 IDE，所以做法不能完全参考 IDE 那种。」

本提案站在**百万字长篇小说作者**与 **NeuroBook 架构师**的双重视角，基于仓内真实代码与双顾问交叉设计审查结论，定稿一套既继承现代工作台极速手感、又彻底摆脱代码编辑器思维定式的**多域全书智能查找与安全逐章替换系统**（内置插件 `nbook.search` 与多域扩展点 `search.providers`）。

---

## 一、问题诊断：VS Code 全局查找为何在长篇写作里“不好用”（兼目标与现状盘点）

### 1.1 VS Code 全局查找在长篇小说创作中的 6 大真实痛点

代码 IDE 的全局查找（以 VS Code 左侧 Search 面板为代表）是为「数百个短行源码文件、严格的标识符命名、Git 工作流兜底」设计的。当网文作者面对一部连载 500–1,000 章、200–300 万字的长篇小说时，直接照搬 VS Code 会撞上 6 个结构性痛点：

1. **260px 窄侧栏 + 代码行单行截断，完全看不全小说语境**
   源码一行通常只有 40–80 个字符，截断看半行就能认出变量调用；但中文网文一个自然段动辄 80–250 字，单行列表只露出一句 `……林渊握紧了手中的残玉，目光冷冷扫过……`，作者根本看不出这一处是在回忆前尘、秘境夺宝还是人物对白，被迫逐一点开几十个标签页核对上下文，视线在窄侧栏与正文之间反复横跳。
2. **按文件路径与字母序排列，彻底打乱「卷 → 章」真实阅读叙事线**
   VS Code 按文件夹与文件名 ASCII/字典序排列搜索结果。而在长篇创作中，作者常调整章节先后、插入前传楔子或跨卷挪章——在 NeuroBook 自身的 `manuscripts.binder/` 中，章节文件名为 `<五位单调分配 id>-<章名>.md`（如把后建的 `00085-旧事楔子.md` 排进第一卷第 2 章），**文件名字母序与故事真实阅读顺序天然不等价**。按文件名排序会让作者在核查伏笔推进、人物成长弧线时陷入时空错乱。
3. **纯字面字符串死匹配，不认角色别名、外号、马甲与曾用名**
   程序员给函数改名全局唯一；小说人物却有本名“苏清寒”、师门称呼“清寒师姐”、江湖外号“玄冰仙子”、微服马甲“苏阿七”。纯字符串搜索搜本名漏外号、搜外号看不到关联主设定卡，作者查“这个角色前文到底被提过多少次”要换四五个词反复搜。
4. **不区分「引号内（台词）」与「引号外（叙述）」，极易误查误改**
   小说文本天然由**引号内台词**（`“……”` / `「……」` / `『……』`）与**引号外叙述**双层语境构成：有时作者只想统一修改某角色在台词里的口头禅或称谓（只改引号内，不动旁白叙述），有时只想排查叙述里的设定词或高频赘词（不动人物台词）。IDE 把整篇 Markdown 当作扁平字符流，毫无小说排版与可见散文跨度感知，甚至会把 `[林白](project://林白.md)` 的链接目标一起改坏。
5. **全局替换缺乏讲述影响预检与整批一键撤回，一旦改错就是灾难**
   在 VS Code 中执行跨 40 个文件的 Replace All 后，磁盘文件被直接改写：一来不会提醒关联世界设定卡、也不会预检正文修改是否会导致 `nb-canon` 正文讲述锚点（`quote + nth`）失联或错绑到另一段；二来没有跨文件统一批次撤回——一旦发现同字异义误伤（如把角色名“林白”替换时误把“树林白雪”改成了“树苏牧雪”），未打开的文件根本无法靠编辑器 `Ctrl+Z` 撤回，不熟悉 Git 的网文作者只能逐章手工翻找抢救。
6. **只给冰冷的“共 87 处结果”，看不出人物/器物/伏笔的全书提及分布**
   长篇作者搜一个重要配角、核心法宝或暗线线索时，最关心的往往不是总数，而是**叙事节奏分布**：“这个线索是不是在第二卷埋下后，第三、四卷连续 120 章忘提了？”VS Code 的折叠树完全无法提供全书章节轴上的疏密与断档直觉。

### 1.2 目标与非目标

#### 目标
- **插件化多域统一检索（`search.providers`）**：Phase 1 接通 `search.providers` 扩展点与**正文卷章（`writing.chapters`）、设定实体与别名（`canon.entities`）、剧情与伏笔（`plot.beats`）**三大内置只读检索域（待 `nbook.writing` 落地后以第 4 域接入 `writing.notes`），并支持未来第三方只读资料插件零改 UI 接入、单源超时隔离与宿主字节配额裁切。
- **中文网文专属检索体验**：默认提供 1:1 单码元双射折叠 + 变长标点（`……`/`...`、`——`/`--`）自动 `RE2JS` 转译的中文宽容匹配、单自然段硬重置的「引号内（台词）/ 引号外（叙述）」过滤、基于 `@notnotype/nb-markdown-core` 的**可见散文跨度（Prose Text Spans）**提取（跳过 frontmatter、链接地址与方言控制语法）、按需渐进披露的高级开关，以及**计数与物化解耦的全书提及分布迷你热力条**（1,000 章 / 10 万处命中绝不断档）。
- **兼顾极速唤起与大语境对照的双态载体**：收敛为 `Mod+Shift+F` **居中双栏大浮窗（带会话原位记忆）** 与一键 **展开为编辑区独立检索页 `nbook.search.page`（支持右侧分屏对照）** 的纯净双态（砍掉局促且与静态 `sidebarTabs` 冲突的写作景 `275px` 左岛第 3 页签），并与章内 `Ctrl+F` 双向衔接（支持无查找框时的 `F3`/`Shift+F3`/`Esc` 命中步进与清高亮）。
- **小说级安全逐章条件替换与恢复对账**：批量文本替换严格限定于 `writing.chapters` 可逆散文跨度；支持卷/章/逐处三级豁免、原版分段无重叠拼接（字面模式严禁展开 `$1`/`$&`）、替换前 **`nb-canon` 讲述（`quote + nth`）失联与错绑影响预检**、设定实体名温和提示条（一键直达设定卡手动改名，首期不跨日志代写设定）、前端协调器 `save → begin → affected` 三遍收敛结算、逐章条件写（`expect: baseline`）加账本收据核对，以及升级 `nbook.history` 原生支持按 `groups` 撤回（突破 1,000 条入参上限）与跳过后续手改冲突章的无冲突子集部分撤回。
- **百万字长篇毫秒级响应、整章脏稿覆盖与双向帧红线**：1,000 章（300 万字）分片让出事件循环、热态后端检索首屏目标 `< 50ms`，本窗口已结算脏稿整章覆盖（含零命中覆盖），双向请求与回包严格按 JSON 编码后 UTF-8 字节限流（`≤ 384 KiB`，严守 RPC `1 MiB` 上限）。

#### 非目标
- **Phase 1/2 不引入本地重型向量模型或 Python 侧车**：主桌面安装包保持 **0 MB 模型权重增量**；向量语义模糊检索与繁简一对多宽容留待 Phase 3 按需扩展。
- **不替代编辑器章内极速查找（`Mod+F` / `Mod+H`）**：单章内的轻量即时查找继续由已上线的 `MarkdownFindBar` 与 `MonacoControl` 原地承载，全局查找与之互补接力，且不抢占 `nbook.plot.open-chapter-cheat` 已使用的 `Mod+Shift+H`。
- **不跨异构存储伪造分布式原子事务**：`WorkspaceFiles.group` 是同组追踪的逐章条件写，不是跨文件回滚事务；`.nbook/` 控制目录与 `nb-canon` 世界日志不混入正文批量文本替换勾选树。
- **不让私密数据或后文剧透经检索通道越权外泄**：Phase 1/2 的 `nbook.search/project` 远程合同严格声明 `callers: ["browser"]`，命令声明 `expose.agent: "never"`；`search.providers` 内建 `SearchExecutionContext`（区分 `human`/`agent` 与 `viewToken`/`until` 上限），且未来私密便签 `notes-private.json` 永不进入公共聚合索引或批量替换。

### 1.3 仓内现状与真实代码证据盘点

1. **章内查找替换（Batch 2 已合入实现与 Spec）**：
   - [`../specs/workbench/editor.md`](../specs/workbench/editor.md) 输出 79 已登记 `nbook.edit.find`（`Mod+F`）与 `nbook.edit.replace`（`Mod+H`）。
   - `MarkdownFind`（`packages/nb-markdown/src/editor/find.ts`）按 `isTextblock` 块内匹配、`\u{FFFC}` 非文字节点等长占位；`MarkdownControl.vue` 原先仅在 `findBar.open === true` 时响应 `F3`/`Shift+F3`/`Esc`，`nbook.editor.open` 的 `reveal` 原先仅支持 `"end" | "cursor"`——本方案在 Phase 1 同步补齐结构化 `revealHit` 与无框高亮 `F3`/`Esc` 步进合同。
2. **命令系统、宿主特性与键位现状**：
   - [`../specs/workbench/commands.md`](../specs/workbench/commands.md) 与 `plugins/commands/shared/registry.ts` 需新增 `"search"` 命令域；`src/plugin-platform-profile.ts` 的 `HOST_FEATURES` 需登记 `"search.providers"`。
   - `Mod+Shift+H` 已由 `nbook.plot.open-chapter-cheat` 占用（同规范化键位不按 `when` 回落），因此全书查找统一绑定 `Mod+Shift+F`（`nbook.search.open`），替换模式通过命令参数或面板内展开进入，不抢占剧情快捷键。
3. **活页夹阅读序、Markdown 词法与讲述定位三套坐标系**：
   - `manuscripts.binder/binder.xml`（`nbook.canon/backend/binder.ts`）决定权威章序与多层嵌套 `<group title>`；清单内缺文件的空章仍占阅读序槽位，目录内未列入 `binder.xml` 的文件不算正文章节；`*.content` 内容节点正文名均为 `index.md`，展示标题由 `content.xml` 决定。
   - `@notnotype/nb-markdown-core` 在无 DOM 环境下提供与编辑器一致的块级与行内方言扫描底座；而 `packages/nb-canon/src/world/tellings.ts` 的 `paragraphsOf` 对原始文件文本按 `/\r?\n/u` 切非空行（不剥离 YAML frontmatter），按字面 `quote` 与非重叠序号 `nth` 动态定位发生点。因此搜索可见散文跨度、编辑器定位与讲述影响预检必须各自按精确坐标系换算，绝不混用裸段号。
4. **编辑器协调器与改动账本现状**：
   - `nbook.editor` 的 `documentCoordinatorKey.begin(addresses)` 只刷入视图并加租约冻结后续保存，**不会自动将 dirty 文档写盘**；必须遵循 `save(addresses) → begin(addresses) → affected(addresses)` 三遍收敛顺序（对齐 `nbook.history/web/revert.ts`），否则先 `begin` 再 `save` 会自锁。
   - `nbook.history/project` 的 `revert` 原先仅接受最多 `1,000` 个条目 id，且只要预检遇到 1 个文件同段/相邻行后续手改 `conflict` 就整批返回 `blocked`——Phase 1 同步升级支持 `{groups, skipConflicts}`，彻底打通超千章整组撤回与跳过冲突章的部分撤回。

---

## 二、核心设计理念与可扩展架构（`search.providers`）

### 2.1 设计哲学：从「文件与行号中心」转向「叙事序与可见散文中心」

1. **阅读序铁律**：正文与剧情结果严格按 `binder.xml` 的**嵌套分组路径（`groupPath`）→ 章序 → 块内偏移**排列；未列入 `binder.xml` 的普通 `.md` 与 `*.content` 文档归入独立的「未编排 / 其他文稿」只读分组，绝不混入章节热力条。
2. **可见散文跨度（Prose Text Spans）与可逆锚点**：面向作者默认检索可见散文文字（自动跳过 BOM、头部 YAML frontmatter、链接/图片的目标地址、HTML 注释与 `skip` 型方言控制标记），每处命中区分展示片段偏移、块内可见偏移与经校验的原始源码半开区间 `[rawStart, rawEnd)`；跨越行内格式边界（如 `**苏**清寒`）或 HTML 实体解码的命中正常展示与跳转，但显式标记 `replaceable: false`，杜绝批量替换改坏 Markdown 语法导致编辑器陷入 `unrepresentable`。
3. **多域同台、安全隔离**：同一查询并行扇出到多个只读领域提供方，单提供方超时或报错独立降级，宿主统一执行 UTF-8 字节配额裁切与只读打开目标校验。

### 2.2 插件化多域检索扩展点 `search.providers`

新增内置插件 `nbook.search`，在项目实例（`project`）定义贡献点 **`search.providers`**（`idPrefix: "plugin"`，贡献 id 带插件前缀如 `nbook.search.chapters`，显示域标识由 `domain` 字段给出）：

```ts
export type SearchExecutionContext =
    | {readonly audience: "human"}
    | {readonly audience: "agent"; readonly viewToken?: string; readonly until?: ReadPosition};

export interface SearchProviderDeclaration {
    /** 稳定业务域标识（如 `writing.chapters`、`canon.entities`、`plot.beats`）。 */
    readonly domain: string;
    /** 搜索域显示名（缺省补约定键 `searchProviders.<localId>.title`）。 */
    readonly title: DisplayText;
    /** 域胶囊图标（`i-lucide-*`）。 */
    readonly icon: string;
    /** 顶部域切换胶囊排序权重，升序；同权重按贡献 id 码元序稳定裁决。 */
    readonly order: number;
    /** 该域命中项是否允许生成正文批量替换计划（Phase 1/2 仅 `nbook.search.chapters` 为 true）。 */
    readonly replaceable?: boolean;
    /** 访问边界：`human-only` 提供方在 `audience === "agent"` 时由宿主在调用前直接物理跳过。 */
    readonly visibility?: "all" | "human-only";
}

export interface SearchProviderImplementation {
    search(request: SearchProviderRequest, context: SearchExecutionContext, signal: AbortSignal): Promise<SearchProviderResult>;
    readContext?(hitIds: ReadonlyArray<string>, context: SearchExecutionContext, signal: AbortSignal): Promise<ReadonlyArray<SearchHitContext>>;
}
```

**Phase 1 内置三大搜索域与第 4 域演进边界**：

| 排序 | 贡献 ID / 域标识 | 归属插件 | 核心检索能力与小说语义增强 | 批量替换策略 |
|---|---|---|---|---|
| `10` | `nbook.search.chapters`<br>`writing.chapters` | `nbook.search` | 严格按 `binder.xml` 权威章序与嵌套 `groupPath` 排列（无文件空章占 0 计数槽位；未编排 `.md` 与带 `content.xml` 标题映射的 `*.content` 归末尾只读区）；支持范围过滤（全书 / 指定卷分组前缀 / 当前章前后 N 章）、引号过滤（全部 / 引号内（台词）/ 引号外（叙述））与本窗口已结算脏稿整章覆盖。 | **支持逐章条件写**（限活页夹内可逆散文跨度） |
| `20` | `nbook.canon.entities`<br>`canon.entities` | `nbook.canon` | 检索未删除设定条目的主名（`name`）、别名（`aliases`）、简介、主文字与模块文本字段；明确标注条目种类、命中字段、别名芯片与是否已出场；支持选定条目后按**最长优先不重叠**规则（如 `清寒师姐\|苏清寒\|清寒`）扩展检索正文，扩展模式下强制锁定只读。 | **只读检索 + 一键直达设定卡** |
| `30` | `nbook.plot.beats`<br>`plot.beats` | `nbook.plot` | 基于 `nbook.plot` 伏笔账本与世界快照，检索伏笔条目（`plant`/`echo`/`mislead`/`partial`/`payoff` 阶段、`longSilence` 久没提、`payoffUnplanned` 待排回收）以及剧情拍点（`text`/`description`）、讲述原句（`told`）、一场戏、视角与标签，点击直达对应伏笔条目、拍点或正文发生点。 | **只读检索 + 一键直达** |
| `40` | *Phase 2/后续接入*<br>`writing.notes` | `nbook.writing` | 待 `nbook.writing` 落地后接入作品章程与 `notes-ai.json`（「给 AI 遵循」）；私密便签 `notes-private.json` 留在 `nbook.writing` 自有私密路径或显式隔离模式，**永不进入公共聚合索引、不播种外发查询、不进入 `WorkspaceFiles` 批量替换**。 | **不纳入跨章批量替换** |

### 2.3 中文小说专属检索体验与确定性语义

1. **1:1 单码元双射折叠 + 变长标点自动 `RE2JS` 转译**：
   - `foldedText` 严格限定为 **1 个 UTF-16 码元 → 1 个 UTF-16 码元** 的双射归一化（仅在非区分大小写时将 ASCII `A-Z` 折为 `a-z`，绝不对 `İ` 等会变长的字符调 `.toLowerCase()`，绝不拆散 UTF-16 代理对；标点宽容开启时将全角 ASCII `U+FF01..U+FF5E` 折为半角、全角空格 `U+3000` 折为 `' '`、`“` `”` `「` `」` `『` `』` `＂` 折为 `"`、`‘` `’` `＇` 折为 `'`、全角括号折为半角、常用中文单码元句读 `，。！？：；` 折为 `, . ! ? : ;`），运行期恒满足 `foldedText.length === visibleText.length`。
   - 对不等长的中文省略号（`……` / `…` / `...`）与破折号（`——` / `—` / `--`），宽容字面模式下自动将查询词中的连续点/省略号槽编译为 `(?:\u2026+|\.{2,})`、破折号/双连字符槽编译为 `(?:—+|-{2,})`，在 `foldedText` 上经线性时间 `RE2JS`（`PROGRAM_MAX = 5000`）直接取精确 `[start, end)` 半开区间。
   - Phase 1/2 **不默认开启繁简转换**，避免 `发/發/髮`、`后/後` 等一对多歧义造成误替。
2. **「引号内（台词）/ 引号外（叙述）」单自然段硬重置状态栈**：
   - 滤器诚实命名为 **「引号内（台词）」** 与 **「引号外（叙述）」**，在**原始未折叠**的块可见文本上解析，且**在每个自然段末尾强制硬重置引号栈**（某一段漏打右引号绝不传染下一段）。
   - 支持方向性引号配对与嵌套（`“”`、`‘’`、`「」`、`『』`，外层闭合前内层全部归入同一引号内区间）；书名号 `《》` `〈〉` 永远不计入台词引号；直引号 `"` 与非词内撇号 `'`（排除 `don't` 等拉丁词内撇号）仅在同段成对闭合时构成引号区间，段尾未闭合或错配的尾部标为语境不确定（`uncertain`）。
   - 跨引号边界或落在不确定区间的命中仅在「全部」下可见，在「引号内」「引号外」严格过滤下均不计入，且在过滤态替换计划中默认不勾选。
3. **计数与物化解耦的全书正文提及分布迷你热力条**：
   - **Pass 1（分片让出事件循环的全书纯整数计数）**：扫描按耗时/字节预算分片让出事件循环并检查 `signal.aborted`，在全书所有活页夹章节上只累加紧凑整数计数（单章命中超过 `5,000` 处记下界 `5,000` 并标 `capped: true` 后继续扫下一章，**绝不在全书总命中达 `10,000` 处时中止后续章节扫描**），保证 1,000 章 / 10 万处高频词的 `distribution` 100% 覆盖全书至末章、零假断档，且无文件空章保留 0 计数槽位与 `binder.xml` 1:1 对齐。
   - **Pass 2（稳定游标惰性物化）**：每次仅从游标（或作者点击热力条指定的目标章起点）按需物化至多 `100` 条 `SearchHit` 并内联前 `5` 条前后三段语境（超长段落围绕命中中心裁剪并标明省略，不谎称完整），点击第 950 章无需先翻 949 页。

---

## 三、超越 VS Code 的交互载体设计（兼顾极速唤起与大语境阅读）

### 3.1 真实布局约束与纯净双态收敛

对照 [`../specs/ui/workbench-shell.md`](../specs/ui/workbench-shell.md)、`scenes.ts` 与 `scene-tabs.ts`：
- 写作景无状态栏、底栏默认隐藏、顶栏场景动作槽 `SCENE_ACTIONS_MAX = 2` 已满、右缘严格四选一互斥；
- 写作景左岛 `sidebarTabs` 是静态白名单 `["nbook.canon.chapters", "nbook.canon.entries"]` 且叶宽仅 `275px`——强塞第 3 页签既违反静态白名单合同、迫使维护三套布局，又重蹈 VS Code 窄栏看不全自然段、飞出浮卡反挡正文的覆辙。

因此正式**砍掉写作景 `275px` 左岛第 3 页签形态**，收敛为**黄金双态**：

1. **主态 A：极速居中双栏大浮窗（`Mod+Shift+F` -> `nbook.search.open`）**：
   - 仅在窗口已绑定活跃作品（公开状态 `nbook.search/projectBound` 为真）时可用，书架首页 `/` 不误触发；打开期间接入 `WorkbenchCommandHost` 模态快捷键遮蔽，阻断背景全局快捷键穿透。
   - 仅最外层根容器挂 `.nb-ui-material-surface` 单层材质，内部筛选栏、左阅读序列表与右栏前后三段书籍排版预览全部使用纯不透明层级色阶（`.nb-ui-layer`）；窄屏（`< 640px` / `390×844`）收紧顶栏滤器并切换单栏列表/预览视图。
   - **会话原位记忆与跨章步进**：跳章收起浮窗后，查询词、滤器、焦点命中项、滚动位置与豁免状态驻留本窗口会话内存；再按 `Mod+Shift+F` 0 延迟回到原位，配合 `nbook.search.next-hit` / `nbook.search.previous-hit` 可跨章顺序核查。
2. **持久对照态 B：一键展开为编辑区独立检索页（`nbook.search.page`）**：
   - 当作者需要连续核对修改 50 处命中时，一键经 `editor.pages` 打开 `page://nbook.search.page`（依托 `scene-tabs.ts` `guests` 机制在写作景原地呈现或以 `group: "side"` 与正文左右分屏并排对照）：既拥有宽敞语境与豁免树，又不顶掉左岛章节目录、零侵占右缘四选一槽位。
3. **与章内查找的精准定位接力**：
   - 全局结果跳入章节时，`nbook.editor.open` 携带结构化 `reveal: {kind: "hit", rawStart, rawEnd, matchedText?, matchCase?}`：源码编辑器换算行列并居中揭示；富文本编辑器按可见散文跨度精确映射 ProseMirror 选区、滚至视口 `35%` 舒适位，并以本次实际命中的字面文本（`matchedText`，避免把正则或别名簇原串塞进字面查找器失配）静默点亮 `MarkdownFind` 装饰而不强弹右上角查找条；`MarkdownControl` 在无查找条打开但存在活跃查找装饰时，原生支持 `F3` / `Shift+F3` 章内步进与 `Esc` 清除装饰。

---

## 四、小说级安全逐章替换、讲述预检与分级撤回

### 4.1 固定计划预演、同段无重叠拼接与讲述影响预检

1. **服务端固定 `ReplacePlan`（禁客户端传改后全文）**：
   - `prepareReplace` 在项目子进程基于当前快照生成绑定客户端会话的不可变计划 `planId`：仅纳入 `binder.xml` 内已解析、可写且 `replaceable === true` 的章节命中；每章记录 `{chapterId, address, path, expectedBaselineHash, edits: [{hitId, rawStart, rawEnd, expectedText, replacement}]}`。
   - 正则捕获组（`$1`、`$&`、`$$`）仅在正则模式下由项目端于生成计划时算清固化进单处 `replacement` 并校验单章输出不超过 `TEXT_BUDGET_BYTES`；**字面模式严禁对替换词做任何 `$` 展开**。执行时对单章获选编辑按升序校验无重叠（`prev.rawEnd <= curr.rawStart`）与 `raw.slice(rawStart, rawEnd) === expectedText`，单遍 `slice` 分段拼接一次生成改后全文，绝不在改后字符串上二次重搜（`林 → 林先生` 绝不二次膨胀）。
2. **`nb-canon` 讲述（`quote + nth`）影响预检与设定实体温和提醒**：
   - 预演生成计划时，同步取 `canonProjectKey.snapshot()` 对涉及章节按 `nb-canon` 原生 `paragraphsOf`（不剥离 frontmatter、按行 `.trim()` 非空段 + 非重叠 `indexOf` + `nth`）对比替换前后的讲述定位：不仅识别**失联**（`quote-not-found`、`nth-exceeds`），还通过将原命中区间经本章编辑偏移映射后与新定位比对，精准检出**错绑/重绑（`misbound`）**（例如章内 3 处同句只改了第 1 处，导致原本指向第 2 处的伏笔讲述静默漂移绑到原第 3 处），在确认执行前明确列给作者复核。
   - 若查询词命中 `nb-canon` 未删除设定条目的主名或别名，返回候选条目提示（区分命中主名 vs 命中别名、展示条目种类与出场状态）并提供一键直达设定卡入口；**Phase 1 不跨日志自动代写 `nb-canon`**，彻底杜绝文件与世界日志异构半回滚及 `readStamp` 竞态。

### 4.2 协调器三遍结算、逐章条件写、账本对账与部分撤回

```mermaid
sequenceDiagram
    participant UI as 浏览器协调层 (nbook.search)
    participant Coord as 文档协调器 (documentCoordinatorKey)
    participant Svc as 项目子进程 (nbook.search)
    participant Files as 文件服务 (WorkspaceFiles.group)
    participant Ledger as 改动账本 (nbook.history)

    UI->>Coord: 1. save(受影响章节) -> begin(取保存租约) -> affected(复核无新输入，至多3遍)
    alt 存在保存失败、未裁决输入、写不出或磁盘冲突
        Coord-->>UI: 返回 documents-blocked 与受阻章节，零替换写入中止
    else 全部落盘且拿到保存租约 Lease
        UI->>Svc: 2. executeReplace({planId, requestId, excludedHitIds})
        Svc->>Ledger: 3. 核查账本 available === true（不可用默认拒绝执行）
        Svc->>Files: 4. 全量重读受选章节核对 baseline === expectedBaselineHash（任一不符则零写入返回 preflight-conflict）
        Svc->>Files: 5. group({title}) 内逐章 scoped.write(address, afterText, {expect: baseline})，遇首个失败立即停发
        Svc->>Ledger: 6. changes({groups: [groupId]}) 逐章核对实际已写路径的账本到账收据
        Svc-->>UI: 7. 返回幂等报告（已写/冲突/未尝试清单 + groupId + revertibility: full|partial|unavailable）
        UI->>Coord: 8. finally 释放 lease.end({kind: "done"})，干净标签自动重载新正文
        Note over UI,Ledger: 撤回时支持 >1,000 章整组撤回与冲突子集逃生：
        UI->>Ledger: 9. historyRevertKey.revert({groups: [groupId]}, {skipConflicts?})
    end
```

- **幂等请求与收据对账**：`executeReplace` 绑定 `requestId` 缓存执行结果（重连后可调 `replaceOutcome({requestId})` 查询，严禁对 `unknown-outcome` 盲目自动重放）；写盘结束后立刻比对实际已写章节集合与 `history` `groupId` 内已记账路径集合——若因极端记账超时少记某章，如实标记 `ledgerRecorded: false` 与 `revertibility: "partial"`，绝不拿部分 `reverted` 掩盖未记账章。
- **突破 `1,000` 章上限与部分撤回逃生出口**：`nbook.history/project` 的 `revert` 原生支持 `{groups, skipConflicts}`：既可在 SQLite 内直接解析整组突破 `MAX_ENTRIES = 1000` 入参上限，又允许在默认严格预检返回 `blocked`（某章同段后续手改冲突）时，由作者显式以 `skipConflicts: true` 先一键撤回其余无冲突章节（冲突章保持原状且账本保留未撤回态供点开手动核对）。

---

## 五、百万字长篇性能、整章脏稿覆盖与双向帧预算

1. **项目子进程常驻分段内存索引 + 单次目录映射**：
   - 每章缓存提取后的可见散文块表、1:1 `foldedText`、段级引号区间表与 `baseline.hash`；监听 `projectFilesContract.events.changes` 按变更路径单章增量失效重建；`manuscripts.binder/` 目录列表按目录变更缓存一次，严禁在 1,000 章冷建循环内重复 `readdirSync`。
   - `canonProjectKey.snapshot()` 仅在当前同步段内读取章序、分组树、设定与拍点，**绝不跨 `await` 持有活视图**。
   - **性能口径分离**：1,000 章 / 300 万汉字基准下，区分冷建完成时间、**防抖后项目端热态首屏查询耗时（目标 P50 `< 15ms`、P95 `< 30ms`）**、10 万次高频词完整计数耗时与 `AbortSignal` 分片取消让出耗时，用真实基准测试实测记录。
2. **本窗口脏稿整章覆盖（Whole-Chapter Dirty Override）**：
   - `nbook.editor` 暴露只读打开文档快照读取能力（先同步 `flush` 视图缓冲，交出 `{documentId, generation, address, revision, baselineHash, text, dirty, state}`）。
   - 浏览器将本窗口 `dirty` 文档同步至项目端当前客户端会话覆盖表（按客户端实例隔离，断线/关闭/换书即清理）；查询时**整章替换**对应磁盘索引单元——包括**脏稿删光最后一个关键词后的 0 命中覆盖**，绝不把脏稿结果与磁盘旧命中混拼；处于 `unresolved`、`unrepresentable` 或 `conflict` 的文档显式标出并禁止参与批量替换。
3. **双向 JSON UTF-8 编码字节硬限流（`≤ 384 KiB` / `< 1 MiB`）**：
   - 脏稿同步请求、查询请求与响应、上下文读取、替换计划预演（长计划留存项目端，仅传摘要与分页预览，按 `excludedHitIds` 差量提交）、执行报告与历史撤回双向校核 `encodedBytes(payload)`；查询响应超预算时按「先裁内联语境 → 再缩单页命中条数 → 单条超长片段围绕命中中心省略裁剪（保底至少前进 1 条，绝不返回死循环空游标）」顺序动态收敛。

---

## 六、分期实施路线图与对 Spec 的改动映射

### 6.1 分期实施路线图

- **Phase 1（本批实装）**：`search` 命令域与 `search.providers` 宿主特性；`nbook.search` 项目后端与浏览器协调服务；`writing.chapters`（活页夹阅读序、Prose Text Spans、1:1 双射折叠 + 变长标点 `RE2JS`、单段引号栈、Pass 1 全书计数 + Pass 2 游标物化、整章脏稿覆盖）、`canon.entities`（别名芯片与最长优先只读扩展）、`plot.beats`（伏笔账本与拍点定位）三大内置域；安全逐章条件替换、`nb-canon` 讲述失联/错绑预检、设定卡温和提醒、账本到账核对；`nbook.history` 按 `groups` 突破千章撤回与 `skipConflicts` 部分撤回；`nbook.editor` 结构化 `revealHit`、文档快照读取、`save → begin → affected` 结算助手与 `MarkdownControl` 无框 `F3`/`Esc` 步进；1,000 章/300 万字基准压测与 28 章故障矩阵全量回归。
- **Phase 2**：Component Lab 明暗双态高保真设计稿与 **3 席独立模型视觉盲评定调**；`Mod+Shift+F` 居中双栏大浮窗与 `nbook.search.page` 分屏对照页实装；章内 `MarkdownFindBar` 一键带词升格搜全书按钮；主题 × 视口真机浏览器截图与 Playwright E2E 验收。
- **Phase 3**：拼音/同音容错与繁简只读可选宽容、可选语义模糊检索、`nbook.writing` 第 4 域（`charter.md` + `notes-ai.json`）与私密便签隔离视图、跨书库只读参考检索、以及向 `@notnotype/nb-plugin-sdk` 正式公开 `search.providers` 示例。

### 6.2 Spec 改动清单

1. **新建 [`../specs/search/search.md`](../specs/search/search.md)**（`capability: search.book`，owner：`nbook.search`）：完整规定多域检索扩展点、三域检索语义、可见散文跨度、宽容折叠与单段引号过滤、计数与游标物化解耦、整章脏稿覆盖、逐章条件替换、讲述影响预检、收据对账、双向字节限流、失败码与组合验收场景。
2. **更新 [`../specs/workbench/commands.md`](../specs/workbench/commands.md)**：内置命令域词表新增 `search`。
3. **更新 [`../specs/workbench/editor.md`](../specs/workbench/editor.md)**：补充 `nbook.editor.open` 结构化 `reveal` 命中定位（`revealHit`）、`MarkdownControl` 无查找框时的 `F3`/`Shift+F3`/`Esc` 装饰导航，以及文档协调器只读打开文档快照读取接口。
4. **更新 [`../specs/workspace/history.md`](../specs/workspace/history.md)**：`nbook.history/project` 的 `revert` 与浏览器 `historyRevertKey.revert` 原生支持按 `groups` 撤回（不受单次 1,000 个条目 id 数组限制）与 `skipConflicts` 跳过冲突文件的无冲突子集部分撤回。

---

## 七、关键产品取舍（全部已拍板定案）

1. **默认主形态**：采纳 **居中双栏大浮窗（`Mod+Shift+F`，带会话原位记忆）+ 一键展开编辑区独立检索页 `nbook.search.page`（支持右侧分屏对照）**，砍掉写作景 `275px` 左岛第 3 页签。
2. **Phase 1 搜索域与替换边界**：采纳 **Phase 1 接通 `search.providers` + 正文卷章、设定实体与别名、剧情伏笔 3 域只读检索**（创作便签待 `nbook.writing` 落地后作为第 4 域接入，且私密便签永不进公共索引与批量替换）；**批量文本替换严格限定于正文卷章**。
3. **全局替换与 `nb-canon` 联动方式**：采纳 **温和提醒条 + 一键直达对应设定卡手动改名（首期不跨日志自动代写设定）**，并在替换预检时同步检测对 `nb-canon` 正文讲述（`quote + nth` 失联与错绑）的影响列给作者。
4. **Phase 2 UI 视觉定调流程**：采纳 **Phase 2 大面积 UI 实装前先走 Component Lab 静态稿 + 3 席独立模型视觉盲评定调**。

---

## 八、决策记录

- **2026-12-26 · 开发者决定**：正式批准本提案（「全吸 Carbon + Astra 双顾问 P0 + 推荐组合」）：
  1. 交互载体定为 `Mod+Shift+F` 居中双栏大浮窗（带会话原位记忆）加编辑区独立检索页 `nbook.search.page`（支持右侧分屏对照），砍掉写作景 `275px` 左岛第 3 页签，不占用已被本章剧情使用的 `Mod+Shift+H`；
  2. Phase 1 落地 `search.providers` 与 `writing.chapters`、`canon.entities`、`plot.beats` 三域只读检索（`writing.notes` 待 `nbook.writing` 落地后接入，私密便签永不入公共索引与批量替换），批量文本替换严格限定于 `writing.chapters`；
  3. 全局替换命中设定实体名时采用温和提醒条加一键直达设定卡手动改名（首期不跨日志代写 `nb-canon`），同时在替换前执行 `nb-canon` 讲述（`quote + nth` 失联/错绑）影响预检，配合 `save → begin → affected` 结算、逐章条件写与账本对账、`nbook.history` 按 `groups` 撤回及跳过冲突章的部分撤回；
  4. Phase 2 大面积 UI 实装前走 3 席视觉盲评定调。
