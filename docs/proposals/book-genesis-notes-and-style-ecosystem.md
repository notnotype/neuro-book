---
schema: nbook.proposal/v1
status: accepted
created: 2026-12-25
decided: 2026-12-25
supersedes: []
superseded-by: null
specs: []
adrs: []
---

# 开书体系（星空引导与效率表单模板）、作品元数据、创作便签与文风生态

本提案统一梳理并定案 NeuroBook 从「开书信息捕获 → 分层落盘 → 作品元数据分类 → 人机双轨创作便签 → 全链路文风与纯声明式市场」的产品与系统架构。

---

## 一、问题

1. **开书入口割裂且落盘失真**：
   - 现有「一起开书（`book-opening`）」与「模板建书（`TemplateStudioDialog`）」共享底层原子建书管线，但前端入口分裂；`book-opening` 采集的 `biome`（地貌）与结构化题材/基因枚举在成书时丢失，`person.want`/`secret` 错塞进 `性格`/`背景`，契约塞成非实体野生条目 `kind: "底稿"`，且选模板建书时仅靠硬编码顶替占位主角，残留“青云宗/引气诀”等占位条目。
   - 效率型作者（已有腹稿、多坑老手、纯手搓作者或社区模板用户）缺少高效、渐进披露的声明式表单开书体验。
2. **作品元数据与分类体系缺位**：
   - `.nbook/project.json`（`schema: 1`）目前仅认 `title`、`description`、`color`、`cover` 四项，缺体裁、题材、细分流派、创作基因、正文语言、来源模板等元数据；同时需要明确如何对接 `neurobook-style-lab` 的 Style Tagger 第一版资产。
3. **建书初始化段扩展受限且存在写锁冲突**：
   - `nbook.projects/projects` `create.sections` 硬上限 `maxItems: 4`、载荷仅 `string | boolean`；`nbook.canon.world` 使用 `writeFile(..., { flag: "wx" })` 裸写 `.nbook/settings.json`，新增第二个写项目层配置的初始化段即会 `EEXIST` 撞车。
4. **缺少全书/本章级人机共读「创作便签」与统一文风体系**：
   - 缺少类似 SillyTavern Author's Note 但面向长篇创作与人机共读的创作便签机制，以及可沉淀、可版本锁定、可中途零打断临时切换、可跨市场分享的文风体系；且四条 AI 执行面（内置 Bot、`inline-ai`、RP、外部 Agent/MCP）尚未建立统一的缓存安全注入层。

---

## 二、目标与非目标

### 目标
- **双入口统一开书**：保留「✦ 星空共创」服务灵感探索，升级主入口「＋ 开新书」为高效率渐进声明式表单模板（L0 仅「书名 + 题材」双必填），两者共享创世草稿与原子建书管线并支持带手填保护的无损互转。
- **单真相源分层落盘**：开书信息按职责分散落盘至作品元数据、世界引擎标准模块、章节骨架、创作便签与锁定文风快照，彻底消灭野生“开书底稿”与模板占位残留。
- **精准复用 StyleLab 资产**：承接 `contract-v1` 9 大正交题材 + 10 条 S 级高稳文风轴 + 零 LLM 确定性白话蒸馏器 `style-distiller.ts`（`<50 KB`），保持主桌面安装包 **0 MB 增量**。
- **人机双轨物理隔离「创作便签」**：区分「✦ 给 AI 遵循」与「✎ 仅自己看（0 Token）」，一期落全书 + 本章 2 级（二期补本卷），物理分文件防剧透与防 Agent 误改，并与 `nbook.plot` 章级写作指示单源单向投影合一。
- **全链路文风体系与纯声明式双市场**：建立四层黄金文风结构、Copy-on-Bind 版本快照锁定（Pin Snapshot）、150 字实时试写、写作中途一键临时切风（暖朱砂防呆芯片）、四端 Cache-Safe 上下文编译，以及复用现有插件市场构建免恐吓、零重启热生效的纯声明式文风包与模板包市场。

### 非目标
- 不将 `neurobook-style-lab` 稀疏的 `domain_genre_craft`（50.6% 零正样本）或实验性指标（`tonal_arc`、`craft_precision`、`beat_role_8`、`content_rating_3`）暴露给普通作者。
- 不把 `mmBERT-base`（~615 MB FP16 / ~310 MB INT8）或 PyTorch 运行时打进 NeuroBook 主桌面安装包，不做 30 秒静默后台扫屏消耗续航。
- 不把模板扩展字段做成带脚本/Handlebars 表达式的低代码表单设计器；不把 SillyTavern 的 `Depth` / `Frequency` 工程黑话暴露给作者。
- 不将 `.nbook/project.json` 升级为 `schema: 2`（遵守单格式迁移铁律，保持 `schema: 1` 增量扩展）。

---

## 三、当前行为与证据

1. **`neuro-book` 开书与落盘现状**：
   - `book-opening` 无状态共创草稿存用户本地存储 `book-opening.draft`，成书走 `nbook.projects/projects` v7 `create` + 附加段 `nbook.canon.entries`；`biome` 未读取、枚举拼接进非标准条目 `kind: "底稿"`、规则无 `nbook.canon.rule` 模块。
   - `nbook.canon.world` 以 `flag: "wx"` 写 `.nbook/settings.json`，而 `settings/backend/layer-file.ts` 真实锁路径为 `.nbook/settings.json.lock`。
   - `identity.ts` 与 `browse.ts` 硬校验 `record.schema !== 1` 即拒开作品。
   - `agent/backend/resources.ts` 配置了 `autoWrites: ["project://"]`，且 `.nbook/storage.sqlite*` 处于 `.gitignore`（`plot/shared/instructions.ts` 明确其仅是宿主推送的派生快照）。
2. **`neurobook-style-lab` Style Tagger v1 实测现状**：
   - Style Tagger v1 是纯形式文风模型，10 条连续文风轴（不含 `tonal_arc`）在 4B / mmBERT 蒸馏版上 Spearman 达 `0.87–0.98`，79 个 `core` 标签 F1 `0.925–0.955`，`mmBERT v1.2 Open-Set` 将开放集误触发降至 `0.000–0.002/篇`；87 个 `domain_genre_craft` 中 44 个为 0 正样本，而同仓 `contract-v1` 已冻结 9 大正交 `GENRE`。
   - `bench/shared/style-distiller.ts`（`v3-plain`）与 `style-distiller-rules.ts` 已具备零 LLM 确定性白话编译与 60 条精选动作规则。
3. **四条 AI 执行面与插件市场现状**：
   - `nb-harness` 采用 5 区 JSX 布局，但 `reminder()` 事件会永久进入 `<History>`；`nbook.inline-ai` 的 `writeInline` 未传 `meta.session` 导致零缓存命中；`roleplay` 的 `contextContributors` 经 `supply()` 包裹 `<补充>` 并调用 `neutral()`；外部 Agent（MCP/Codex）通过 `guide` 获取上下文。
   - 内核已支持零代码纯声明式插件（`entries: {}`），但 `PluginConfirmDialog` 无条件弹全权警告且无声明式热生效机制。

---

## 四、方案（含备选方案与取舍）

### 4.1 统一开书与渐进效率表单
- **书架入口收口**：合并原 `ProjectInfoDialog`，收口为主按钮 **「＋ 开新书」**（升级 `TemplateStudioDialog` 为单页效率书笺）与次按钮 **「✦ 星空共创」**，两者共享统一创世草稿并支持 `by: "human"` 保护的无损双向切换。
- **L0 / L1 / L2 渐进披露**：
  - **L0 首屏**：**「书名 + 题材」双必填**（可选一句话故事种子），其余全部提供 Smart Defaults，极速直达第一章。
  - **L1 效率折叠骨架（全可选）**：作品文风选配、模板专属表单字段、初始双轨「创作便签」、装帧封面/目录位置/启程场景。
  - **模板扩展字段硬红线**：禁入 L0、限 L1 折叠区 **≤ 6 项**、全可选带默认值、仅支持 **`text / textarea / boolean / choice`** 4 种原子控件，以声明式 `bind` 映射至落盘位。
  - **L2 建书后回填（Phase 2）**：立项档案页随时补充，支持粘贴大纲/脑洞一键 `Extract` 为非破坏性 `offer` 卡片。
- **建书原子管线 v8 止血**：
  - `sections` 上限由 4 放宽至 16，选项载荷支持 `JsonValue`，将 `color` 与扩展元数据纳入原子 `create`；
  - 提供共享 `SectionContext.patchSettings()`（复用 `.nbook/settings.json.lock`）彻底取代 `flag: "wx"`；
  - 拆分 `nbook.canon.world` 为纯底盘（日历/规则模块 `nbook.canon.rule`）与条件占位段（`when: "always" | "when-no-custom-seed"`），有自定义设定时自动跳过“青云宗/引气诀”残留，彻底撤销“开书底稿”野生条目并落盘 `biome` 与全量枚举；
  - 新增通用声明式初始化段：`nbook.files.scaffold`、`nbook.canon.seed`、`nbook.writing.init`。

### 4.2 作品元数据与 StyleLab 分类映射
- **保持 `.nbook/project.json` 为 `schema: 1`**，以纯增量可选字段追加 `author`、`language`、`classification`（`genre`、`subGenres`、`domain`、`genes`、`styleTags`）、`templateRef`、`createdAt`。
- **两级直觉选择器**：第一级为 **10 主类**（`contract-v1` 9 大正交 `GENRE` +「散文随笔/非虚构」），第二级为随主类动态展现的 **细分流派胶囊**（兼容并归一化 `book-opening` 原 26 颗灵感星）；`domain_9`（5 创作域）由主类与所选文风静默推导，不单开一层。

### 4.3 人机双轨「创作便签」（Author's Note）
- **物理分文件隔离（关键取舍）**：
  - *备选对比*：曾评估将创作资产放在作品根目录 `project://writing/` 以便 Agent 与 Git 直接读取，但源码核实 `agent/backend/resources.ts` 存在 `autoWrites: ["project://"]`，裸放会导致 Agent `read`/`grep` 泄露防剧透私密备忘甚至免审批篡改主文风与便签。
  - *最终裁决*：权威落盘于 **`.nbook/writing/`** 且物理分文件——`charter.md`、`style-snapshot.md`、`style-overrides/`、**`notes-ai.json`** 与 **`notes-private.json`**（均受 Git 追踪，免疫 `autoWrites` 篡改）。上下文编译器代码层完全不引用 `notes-private.json`，实现物理级 0 Token 零剧透；UI 支持一键在「✎ 仅自己看」与「✦ 给 AI 遵循」间互转。
- **作用域与 `nbook.plot` 单源合一**：
  - 一期落 **「全书 + 本章」2 级**（砍掉与文风红线重叠的全局便签和独立临时便签层）；Phase 2 在写操作持 `binder.lock` 时渐进为 `binder.xml` `<group>` 补稳定单调 `id` 后解锁 **「本卷」**。
  - `.nbook/writing/notes-ai.json` 为唯一权威写源（不强依赖 `nbook.plot` 激活，空白书与散落 `.md` 均可写，Git 换机不丢）；每次写入本章 AI 便签后，由 `nbook.writing` **单向投影推送**至 `nbook.plot/instructions.put`（冷启动缺失自动重放自愈），直接复用连续 3 章重复指令自动升格提醒。

### 4.4 全链路文风体系与四端 Cache-Safe 编译
- **四层黄金 `style.md`（≤24 KiB，Markdown + YAML Frontmatter）**：
  1. 叙事立场与人格（1–2 句认知状态）；
  2. 结构化白话维度：首屏预设卡 + 范文预览，展开后默认呈现 **6 条日常白话滑条** + **4 条进阶轴折叠**（共 10 条 S 级高稳轴）+ 12–15 颗常用手法胶囊（底层承接 60 条验证规则）；
  3. 高纯度 Few-Shot 范文锚点（≤3 段 / ≤2400 字，可选极简 Bad→Good 对照）；
  4. 克制红线（≤6 条高频 `ai_slop`）+ 后台配对正向替代释放阀（防粉红大象效应）。
- **全局库与 Pin Snapshot**：全局文风存 `user://styles/<slug>/style.md`，经只读聚合方案 **`styles://`** 统一呈现内置/市场/个人文风；作品绑定时 Copy-on-Bind 锁定至 `.nbook/writing/style-snapshot.md`（记 `upstreamUri / version / sha256`），上游更新仅提醒按需 Diff 合并，绝不破坏连载文风。
- **150 字实时试写（Phase 1）与中途一键临时切风**：
  - 调风面板自带 150 字实时试写预览（调前/调后对比），告别盲调滑块；
  - 写作途中提供紧凑文风印章，支持 **5 颗场景微调胶囊（字段级 Patch，保语域与红线）** 与 **二级下拉临时换文风包（仅本轮 / 仅本章）**，生效期高亮为 **暖朱砂芯片**，切章/发完自动复原。
- **透明生效摘要面板**：默认收起、点开即见本轮实际注入给 AI 的全书文风、临时切风、全书/本章便签及已屏蔽的私密备忘数（Phase 2 追加单条「🔇 本轮静音」排错开关）。
- **共享编译器 `@notnotype/nb-style-distiller` 与四端缓存安全路由**：
  - 零 LLM 依赖（`<50 KB`）编译出 `StableBase`（≤4000 tok）与 `VolatileTail`（≤500 tok，含 ≤120 字防漂移短锚点 + 临时切风 Delta + 本章 AI 便签）：
  - **内置 Bot（`nb-harness`）**：`StableBase` 进开场稳定槽；**一切卷/章便签与临时切风严禁走 `reminder()`**，统一走 `<Turn />` 后的 `<Slot name="writing_focus" volatile />` 并在 `turnStarted` 锁存快照；仅全书基座中途改动经同步状态发 ≤300 字 `reminder()` 差分。
  - **行内 AI（`inline-ai`）**：`StableBase` 进 `system`，`TASKS[task]` 移至 `user` 顶、`VolatileTail` 放 `user` 尾；补齐固定 `promptCacheKey = nb:inline:${projectId ?? "none"}:${role}`，首次让行内 AI 命中前缀缓存。
  - **RP 模式**：在 `hostPrompt` 新增原生具名 `writingStyle`/`authorNote` 块（Zone 1/2 与 Zone 4，不经 `supply()` 的 `<补充>` 避免 `neutral()` 自杀中和）；将 `作者注|文风|创作指引` 加入 `TAGS` 与 `HOST_RULES`；`arbiterPrompt` 独立构造不吞范文 Token。
  - **外部 Agent（MCP / Codex）**：扩展 `guide` 返回作品元数据、生效文风与全书 AI 便签，新增只读工具 `writing_guidance({ chapter? })` 按章拉取合并结果；仅开放只读 `styles://`，绝不暴露 `notes-private.json`。

### 4.5 Match My Style 与纯声明式双市场（文风 × 模板）
- **Match My Style 两步走**：Phase 2 先用已有 LLM 的结构化 Tool Call 实现「贴样章 → 反推文风卡」（绝不对作者打分羞辱）；Phase 3A 接入 StyleLab `mmBERT v1.2 Open-Set` 官方轻量 API（兼容自建端点，显式按需触发，不做 30 秒静默扫屏）与真实章节向量化后的 512D `z_form` 相似检索；Phase 3B 经量化无损验收后提供可选独立下载的 INT8 ONNX 离线侧车包。
- **纯声明式市场与安全护栏**：复用现有 `nbook.plugins` + `nb-site-market`，新增 `writing.styles` 贡献点，与 `projects.templates`、`workbench.themes`、`roleplay.rulesets`、`roleplay.regexRules` 共同构成 **`PURE_DATA_CAPABILITIES` 严格白名单**（**永久排除 `agent.skills`、文件白名单永久剔除 `.svg`**）。白名单包支持 **免恐吓轻确认 + 0.5s 零重启热生效（Declarative Hot-Apply）**、只读安装一键派生至 `user://styles/`、以及剪贴板口令（`nbstyle1:` / `nbtpl1:`，流式解压 32 KiB 熔断）与 `.nbook.zip` 分享；Phase 3 补齐免 GitHub 应用内直传审核。

---

## 五、影响

- **数据与迁移**：`.nbook/project.json` 保持 `schema: 1` 纯增量字段，旧作品 100% 无需迁移直接打开；`.nbook/writing/` 为新增子目录，缺省按空态降级；`binder.xml` `<group id>` 仅在写操作持锁时渐进补齐，绝不在只读打开时改盘。
- **接口与合同**：`nbook.projects/projects` 升级至 v8；新增共享包 `@notnotype/nb-style-distiller` 与插件能力 `writing.styles`、`nbook.writing`、MCP 工具 `writing_guidance`。
- **安全护栏**：
  1. `nbook.files.scaffold` 硬沙箱禁止写入 `AGENTS.md`、`CLAUDE.md`、`.nbook/**` 及路径穿越，禁止递归变量展开；
  2. `PURE_DATA_CAPABILITIES` 永久排除 `agent.skills` 与 `.svg`，热生效先全量校验再原子发布且不改写已 Pin 作品；
  3. 体积与 Token 双封顶（`style.md ≤ 24 KiB`、范文 ≤3 段/2400 字、`StableBase ≤ 4000 tok`、`VolatileTail ≤ 500 tok`）；
  4. `nbstyle1:` / `nbtpl1:` 剪贴板口令强制流式解压 32 KiB 熔断；
  5. `roleplay.regexRules` 保持后端 `RE2JS` 执行，架构测试锁死不进入浏览器原生 `new RegExp`；全链路执行 `neutral()` 标签中和。
- **发布与回滚**：Phase 1/2 零 Python/模型权重依赖，主安装包 0 MB 增量；所有新增能力均按模块渐进开关，可独立回退而不影响既有章节与世界日志。

---

## 六、对 Spec 的预期改动

1. `docs/specs/runtime/projects.md`：`project.json`（`schema: 1`）增量元数据字段；`nbook.projects/projects` v8 合同（`sections` 上限 16、`JsonValue`、`patchSettings`、`when` 条件段）；`projects.templates` v2 声明式 `fields`（L1 折叠区 ≤6 项、4 原子控件）。
2. `docs/specs/canon/` 与 `docs/specs/plot/`：新增 `nbook.canon.rule` 模块、条件占位与种子初始化段；`plot/instructions` 明确为 `.nbook/writing/notes-ai.json` 的单向投影消费方。
3. 新建 `docs/specs/writing/notes-and-styles.md`：定义 `.nbook/writing/` 文件布局、人机双轨隔离契约、`styles://` 挂载、Pin Snapshot、四层 `style.md`、`@notnotype/nb-style-distiller`、150 字实时试写与临时切风语义、以及四端 Cache-Safe 注入合同。
4. `docs/specs/runtime/plugins.md` 与市场 Spec：定义 `writing.styles`、`PURE_DATA_CAPABILITIES` 白名单（排除 `agent.skills` 与 `.svg`）、免恐吓安装、Declarative Hot-Apply 零重启热生效与剪贴板口令安全熔断。
5. `docs/specs/agent/` 与 `docs/specs/roleplay/trial.md`：补齐 `inline-ai` 固定 `promptCacheKey`、`nb-harness` `writing_focus` volatile 槽、RP 原生具名块与 `arbiterPrompt` 隔离、MCP `guide` 扩展与 `writing_guidance` 工具。

---

## 七、待定项

无。

---

## 八、决策记录

- **2026-12-25 · 开发者决定**：
  1. **创作便签命名与一期层级**：面向用户命名为 **「创作便签」**（内含「给 AI 遵循 / 仅自己看」物理隔离双轨），一期先落 **全书 + 本章 2 级**，Phase 2 再解锁本卷级。
  2. **极速表单开书首屏（L0）必填项**：锁定 **「书名 + 题材」双必填**，确保每部作品自创建起即具备结构化分类元数据。
  3. **实时试写与 Match My Style 节奏**：**Phase 1 即内置 150 字实时试写（Prose Preview）**；**Match My Style** 分步推进——Phase 2 先基于已有 LLM 跑通，Phase 3 再接入 StyleLab `mmBERT v1.2` 官方 API 与后续可选离线侧车包（主桌面安装包 0 MB 增量）。
  4. **立项与开发排期**：本提案先写入仓库 `docs/proposals/` 归档冻结，待当前 4 路全应用体检修复（Batch 1–4）收口后再启动 Phase 1 详细 Spec 编写与开发。
