# 项目提案

`docs/proposals/` 保存需要评审、决定长期取舍的产品或工程方案。提案把原始需求整理成问题、目标、备选方案和取舍，回答“为什么做、怎么取舍”；它不是 Spec、实施计划、待办清单或过程日志。各类文档管什么、何时冻结见 [文档分工与寿命](../specs/README.md#文档分工与寿命)。

## 活跃提案

状态以各文件的 frontmatter 为准，这里只写标题与一句话。

- [NeuroBook v2：并排重建应用](neuro-book-v2-rebuild.md)：旧包改名 `neuro-book-legacy` 只作参照，在原路径从零重建去掉 Nuxt 的新应用。
- [开发流程与角色治理（P-005）](p-005-development-workflow-governance.md)：Work 登记（2026-10-12 起记录只放主工作区）、无正式角色的 Task 当前快照、主 Agent 直接执行与按需协调、专项技能和最小充分验证。
- [开发者项目面板与命令行 nbdev](dev-panel.md)：开发工具，不是产品功能；网页面板加命令行 `nbdev`，项目数据入库、会话与租约临时、经 herdr 通知与接管会话、跨设备访问。
- [可扩展应用平台](extensible-application-platform.md)：内核拥有进程、领域能力皆为内置插件、第三方插件免构建安装与运行期热插拔的机制设计。
- [项目文件底座与 Files 竖切](project-file-foundation.md)：URI 方案与提供者、带来源的变更事件、三类文件夹、按需加载与乐观切换、History 插件与用户资产根。
- [模型角色的后端契约](model-roles-contract.md)：全局配置的 `roles` 段与按角色解析模型的规则。
- [nb-ui 表面模型](nb-ui-surface-model.md)：把表面拆成材质与层级两条轴，材质层只有一层、只有它开模糊并有可读性下限。
- [Workbench 与 View Host](workbench-view-host.md)：descriptor 注册表、可序列化拆分树原语、布局状态分层、视图跨容器与容器跨栏移动。
- [Workbench 命令系统](workbench-commands.md)：命令单一身份与注册表、`when` 上下文求值、交互入口统一分发命令 id、命令面板与派生快捷键表。
- [工作台外壳的抽象（v2）](workbench-shell-abstractions.md)：新应用 `nbook.workbench` 的对象模型、插件面向的视图合同、布局记录与公开状态键。
- [多实例运行时拓扑](multi-instance-runtime-topology.md)：服务端、项目子进程与客户端四类内核实例，内核路由的远程服务与专用 RPC 端口。
- [插件的数据与状态](plugin-data-model.md)：插件数据的归位判据、插件状态 store、公开状态与 `when`、Storage 与配置的归属与读写规则。
- [规格驱动开发：文档分工与 Spec 写法](spec-and-docs-governance.md)：各类文档的分工与寿命、Spec 写什么不写什么、提案与 ADR 的 frontmatter 与机检、规格驱动与验收先行的开发方式。
- [Storage 跨设备同步](storage-service-and-sync.md)：跨独立 data 在线同步的身份对齐、复制确认、冲突与删除收敛。
- [书架页](bookshelf.md)：没打开项目时的首页，继续写作与书脊书架，作品信息与统计的来源。
- [V9 小说记忆图](novel-memory-v9.md)：读者视角的小说记忆图，模型只写章草稿，其余记录由程序生成；评测在 w00005 分支上，2026-10-15 搬到 master。
- [剧情图谱（nb-story）第一版](novel-story-app.md)：用 V9 记忆图做查看器、问答、命令行与 Skill，先独立服务、后接插件；界面设计定在 w00024 t01。
- [作者视角的世界引擎内核（第一版）](world-engine-kernel.md)：条目（主 MDX 加随剧情变化的状态）、剧情变更日志（计划是未写的变更）、修订与改动记录、Component 贡献点、MDX 渲染与带值写法，以及作者与 Agent 怎么用；存储另定。
- [作者视角的世界引擎：剧情侧（第一版）](world-engine-plot-side.md)：内核只加通用机制（条目引用、讲述发生点与标注、在场、时间说法与 `nb-time`、世界线的线视图），知情、伏笔、目标、决策的语义与检查进剧情插件；读者看到的按讲述算，故事里的事实按安放算（安放、计划与剧情线已被第二版部分取代）。
- [作者视角的世界引擎：剧情侧第二版（以拍为单位的因果网与章节编排）](world-engine-plot-beats.md)：拍是因果的基本单位，先后不挂章、设定按讲述主序换算的一点读（ADR 0073），确定度只分定了与设想、写没写看讲述、进不进实际模式看已记账，去掉兑现链与计划线（ADR 0074），一场戏、视角、标签是剧情插件登记的通用插件记录；因果网图与章节编排两个标签；部分取代第一版的安放、计划与剧情线。
- [nb-harness：Profile 定义、工具三层与一次运行的结果](nb-harness-profile-and-tools.md)：Profile 声明工具与上下文、登记表加声明加禁用算出生效工具集、停止原因与用量、收尾工具、单次请求、按配置给模型。
- [Agent harness 的事件模型](agent-harness-event-model.md)：harness 是一台由日志驱动的状态机，指令进、事件出，输入先进缓冲区；状态由日志归约、请求是状态的视图、副作用可拦截；Profile 与插件（连同对话记录）都是只做归约、反应、视图、拦截的扩展。
- [界面文字的消息目录](i18n-message-catalogs.md)：每个插件、每个共享包自带按语言分的 JSON 目录（i18next 原生格式），声明按约定取键，失败文案按“拥有者 + 码”取。
- [工作台布局：一棵树、按矩形摆放与 nb-layout](workbench-single-tree-layout.md)：除标题栏外工作台是一棵树，内容按矩形摆放在同一层，两种拖动手感、应用内浮动、手机呈现，布局工具拆成单独的包。
- [Agent 审批：一份自有目录、去掉 Agent 的地址表、询问写明来源](agent-approval-simplification.md)：只写会话自己的目录在任何模式下都放行（不含宿主写的子目录），能不能写只由文件服务按方案登记判断，审批向导写明这次为什么问、放行也看得到；模式闸门不写成规则。
- [NeuroBook 的 bot 第一版](neurobot.md)：常驻、有记忆的 AI 员工，做成 NeuroBook 的内置插件 `nbook.bots` 与 `nbook.schedule`；用户面对 bot 而不是会话，主对话由系统维持，Markdown 记忆，周期任务往主对话注入宿主发出的消息；独立应用 NeuroBot 暂停。
- [Agent 内核的输入缓冲区：每条带状态](agent-input-buffer-states.md)：会话回到空闲时缓冲区里剩下的话都留着，运行只取就绪的；用户发消息或点继续放行、留着的先跑，三种恢复方式由宿主按用户设置调用；排话的人能放行与取消自己排的；宿主发出者与指令按发出者的权限。
- [文件访问与改动记账](file-access-and-history.md)：读拿本机路径自己读；写只有一个入口，写入方暂存、拥有根的进程在锁里提交并经记账槽记账；外部改动由监视与对账发现；分四个阶段交付。
- [图像生成第一版：工作台、配方与标签库](image-generation-v1.md)：提示词按节组织、预设引用加差异、风格组合与片段；标签系统；应用级图片仓库与空间管理，书里的生成记录与 `.image` 插图；插图方言、管线、Agent 工具另写。
- [工作台的视图容器](workbench-view-containers.md)：侧栏、右栏、底部面板各一次显示一个容器，入口切换整个容器；具名面板当区域的锚，容器里是一个视图一节的分节，插件声明或用户拖出来。
- [桌面发行](desktop-distribution.md)：Electrobun 桌面壳随包带 Bun、先做 Windows 安装包与便携包、状态根与 `nbook` 共用、外部工具向导，打 `v*` 标签后 CI 构建冒烟并发布 npm 包、桌面包与 GitHub Release。
- [统一后台任务](unified-background-tasks.md)：`nbook.tasks` 汇总所有后台工作成一份清单，状态各归其主、插件作为提供方交出行，按归属（应用、项目、会话）与形态（一次性、服务、定时）分组；内核缓冲区加“提示”，下一次请求带上、可唤起，唤起的门挂在会话上；Agent 的后台任务结果作为提示送回会话。
- [nb-layout 做成能发到 npm 的通用布局库](nb-layout-general-library.md)：工作台的布局文档与拖动控制器拆进不发布的工作区包，nb-layout 只留网格、分隔线、拖动会话与落点几何，收窄入口、统一错误码、去掉 nb-ui 依赖、发编译产物；许可证与发布时机交开发者定。
- [官方站重写](official-site-rewrite.md)：账号与统计两个模块跑在一个进程里，按以后能拆成服务的边界写（包、数据库角色、HTTP 合同、黑盒合同测试）；身份库用 Better Auth，旧站账号数据导入、其余留存。
- [本机统计、遥测与反馈](telemetry-stats-feedback.md)：按“能不能认出人”分级：默认发的匿名档（不带标识的每日上报与在线心跳）、要同意的使用统计与诊断报告、每次确认的反馈；埋点接口由不联网的本机统计插件提供，遥测只读。
- [主动反馈：报告问题与代写反馈的两个工具、反馈窗口与官方站收件](active-feedback.md)：Agent 用 `report_issue` 记 harness 问题（存本机，用户同意一次后自动上传）、用 `feedback_draft` 存反馈草稿（用户审阅确认才发）；帮助菜单“发送反馈…”；官方站反馈模块加收件、后台与份数上限，不自动删除；在 ADR 0062 的二级与三级之间新开一档。
- [侧栏的侧轨](workbench-side-rails.md)：左右侧栏共用贴外缘的侧轨（左边就是活动栏），右栏入口条竖排成呈现里的叶；视图段放进侧轨、浮动时跟着视图；侧轨能展开、宽度能拖，消息视图展开的视图段就是完整列表；位置限制让消息视图只停侧栏、不分屏。
- [官方站扩展蓝图与官方小说站（novels.neurobook.net）](site-novels.md)：四板块站群蓝图与小说站完整设计（独立子域走 OIDC、nb-site-server 新模块先行、草稿工作区与不可变修订、章节调序与发错章补救、稳定段落锚点与三阶段段评迁移、作品/章节/段落三类评论、M1 上传与方言发布净化）。
- [官方插件市场（market.neurobook.net）](official-plugin-market.md)：作者用官方站账号占发布者名、登记 GitHub 仓库，新 Release 自动收录；自动检查加首发人工审核，可下架与封禁；包默认外链、副本能力先不开；索引沿用 v1 并用 Ed25519 签名，应用只认带官方签名的官方索引。
- [RP 模式一期：酒馆文字素材导入与扮演闭环](rp-mode.md)：酒馆角色卡先出检查报告、再导成一部新作品，变量与脚本不执行；一局是一条世界线加一个对话，先一位主持，每轮自动记状态、说下一句才写进世界，读档就是开新线；一段扮演可以整理成一章。
- [RP 模式二期：同一套底座，先把单人扮演做透](rp-mode-v2.md)：四区提示词与分块前情让长局能命中缓存，每个版本各带自己的状态、说下一句才认下，三阶段的安全正则，右侧原生状态栏；插件扩展、卡片沙箱与跑团排在后面。
- [开书体系（星空引导与效率表单模板）、作品元数据、创作便签与文风生态](book-genesis-notes-and-style-ecosystem.md)：书架收口为「＋ 开新书（L0 书名+题材双必填 + L1 ≤6 项声明式表单）」与「✦ 星空共创」共享原子落盘；`project.json` 保持 `schema: 1` 增量承接 `contract-v1` 10 主类×细分胶囊；`.nbook/writing/` 物理分文件落地人机双轨「创作便签」（一期全书+本章，单向投影 `plot`）与 Pin Snapshot 四层文风；抽离零 LLM `@notnotype/nb-style-distiller` 做四端 Cache-Safe 注入与 150 字试写、临时切风；复用插件市场建纯声明式白名单零重启热生效双市场，主包 0 MB 增量分期接 StyleLab `mmBERT v1.2`。
- [NeuroBook 全书智能查找与替换系统](book-search-and-replace.md)：插件化多域检索扩展点 `search.providers`（首期接通正文卷章阅读序、设定实体与别名、剧情伏笔三域，后续接入创作便签且私密便签物理隔离），支持可见散文跨度提取、1:1 双射宽容折叠加变长标点 `RE2JS` 转译、单段硬重置引号内/外过滤与计数解耦的全书提及分布热力条；收敛为 `Mod+Shift+F` 居中双栏大浮窗与 `nbook.search.page` 分屏对照页双态并与章内查找 `F3`/`Esc` 接力；正文批量替换采用固定计划逐章条件写、`nb-canon` 讲述失联/错绑预检、设定卡直达提醒、整章脏稿覆盖及 `nbook.history` 超千章按组与跳过冲突部分撤回。
- [AI 扫榜系统（Phase 1）：五平台双模数据采集层、一等正文段评契约与本地时序架构](ai-rank-radar-data-layer.md)：基于 2026-12-26 真机探针实测，抽离 `packages/nb-radar` + 应用级内置插件 `nbook.radar`（状态根 `<StateRoot>/radar/` 物理隔离不碰作品 `.nbook/`），以「直连 HTTP/移动 SSR/`node:tls` + 不杀主浏览器的持久化 Chrome CDP + 手动快照兜底」覆盖番茄、起点、晋江、七猫、刺猬猫五平台榜单与潜力新书书库；用 `node:zlib` 直解 WOFF1 + 思源黑体 CFF 轮廓哈希零原生依赖解码番茄 PUA 字体；将「正文分段（分离 `author_ps_text`）↔ 章内归一化段评热度 ↔ 章评 ↔ 书评」建为一等 SQLite 时序与语料模型，原生支持零 PII 导出 StyleLab `nb-stylelab-corpus-v1` 四表 JSONL 语料包与防脑补确定性统计 Agent/MCP 工具面。
- [`nb-workflow` 重构（含独立可视化 UI 包 `@notnotype/nb-workflow-ui`）与敏捷写作管线实现方案](workflow-ui-and-writing-pipeline.md)：`nb-workflow` 拆出零 `node:*` 且领域无关的 `./protocol` 并补齐流式增量、TS 有界循环组合子与 UTF-8 帧切分，同步收口 `omp.ts` 跨协议单次 HTTP 尝试硬拦截与作品隔离 `promptCacheKey`；`nbook.workflow` 宿主落地首包前持久去重瘦回执、`(project, concurrencyKey)` 互斥、串行调用预占与“所见即所认”原子选稿，归档废止 `writing.book-start`；对齐 `nb-agent-ui` 规划含 `BatchGroup` 叠卡舱的零依赖 `@notnotype/nb-workflow-ui`（前置 3 席视觉盲评，写作景 `scroller` 外层顶缘轻浮胶囊 + 右缘互斥审校页签）；落地主线 `nbook.writing` 敏捷写作管线（冻结 5 大领域合同，默认单 Writer 预览直出，可选硬门前置 + 双尺审稿 + 邻段聚类逆序 Span 补丁 + `keepSpans` 存活核验 + 末版复核回滚 + 单一写者落稿 + 窄投影零出站 `notes-private.json` + 定稿后显式 `Write-After-Verify`）。
- [对话原生工作台（Dialogue OS）与无代码自定义场景（桌面端 + 手机端）](dialogue-os-and-custom-scenes.md)：工作台升格为 `对话 | 场景 | IDE` 三维度（44px 分层稳定顶栏、收口原 `Agent 景`、按 `deep`/星空共创分流默认启动）并共享单棵 `LayoutDoc`、`presentedActiveTabs` 同组双标签投影与 `display: none` 停放冻结底座；桌面端按 R4 三阶段渐进披露承载 820px 居中精装 Sheet（`Esc` 零阻力收起）、台前双窗命名幕组与单侧贴边对照、零硬编码 20+ 积木光学书库（借用 `VIEW_RAIL` 挂载完整 Bot 三层树与外部 Agent 舞台切换）及零 LLM 的 L1 结构化语境自治 Dock；手机端分期落地悬浮光学任务条（左右划秒切）、iOS 多任务叠卡加后台搭档待拍板原位直达、`52%/94%` Detent Sheet、语音口述与 Phase 3b `38%/62%` 上下轻分屏；支持无代码将窗口组合存为 `user/local` 全局自定义场景、`.scene.json` 白名单安全导入导出与插件缺失优雅降级。
- [通用可复用分层蜂群编排 Schema、运行时契约与实时视觉总控面板](swarm-orchestration-schema.md)：项目无关的 Draft 2020-12 四件套 Schema（`.agents/schemas/swarm/`），规范四级分层授权、32 席 / 256 预算三池双闸动态调频、三层单向防死锁 DAG、4 种中途动态改网协议、外部移交防重派契约与 `nbdev` 4400 实时视觉总控看板方案，附 `w00076` UI 1:1 大修待命实例草案。

### 旧应用的提案（只作参照）

以下提案在 `packages/neuro-book-legacy/` 中，没有 frontmatter，状态写在各自正文里；对应功能迁回新应用时重新评审。

- [Character 工作台](../../packages/neuro-book-legacy/docs/proposals/character-workbench.md)：Character 导航、搜索、编辑与 Low-code Form 合同。
- [Agent Skills 项目化适配](../../packages/neuro-book-legacy/docs/proposals/agent-skills-adaptation.md)：旧的技能适配流程，当前专项技能与验证分工以 P-005 为准。
- [Agent 模型执行面](../../packages/neuro-book-legacy/docs/proposals/agent-model-execution-surfaces.md)：Harness Agent、completion 与 headless 三套调用面、Catalog、授权和 Workflow 重放边界。
- [应用运行时与内置插件架构](../../packages/neuro-book-legacy/docs/proposals/application-runtime-and-plugins.md)：旧应用的运行时架构、生命周期和能力地图。
- [应用运行时产品装配](../../packages/neuro-book-legacy/docs/proposals/application-runtime-product-integration.md)：从启动到 Project、工作台及领域接入的细化方案；后端启动与 HTTP 入口部分已由可扩展应用平台替代。
- [Files 与资源管理器第一版](../../packages/neuro-book-legacy/docs/proposals/files-explorer.md)：范围及 F1–F9，行为已沉淀为 [`workspace/files.md`](../specs/workspace/files.md) 与 [`workbench/files-explorer.md`](../specs/workbench/files-explorer.md)。
- [Files 与资源管理器第二版](../../packages/neuro-book-legacy/docs/proposals/files-explorer-v2.md)：快速打开与删除恢复为核心方向，全文搜索、内容整理、导入导出为候选。
- [Agent 对话视图重做](../../packages/neuro-book-legacy/docs/proposals/agent-conversation-view.md)：纯视图的 `AgentConversationView`，已批准行为见 [`ui/agent-conversation-view.md`](../specs/ui/agent-conversation-view.md) 与 [`ui/component-lab-timeline.md`](../specs/ui/component-lab-timeline.md)。
- [Agent 会话数据层后续](../../packages/neuro-book-legacy/docs/proposals/agent-session-data-layer.md)：阻塞 invoke 与 SSE 双通道、live state 无版本、重复入口等问题，留到插件体系就绪后处理。

已完成沉淀的 [信息架构提案](../../packages/neuro-book-legacy/docs/archived/proposals/documentation-information-architecture.md) 与已否决的 [nb-ui 浮层 portal 宿主提案](../../packages/neuro-book-legacy/docs/archived/proposals/nb-ui-overlay-portal-host.md) 在旧包的归档目录，仅供参照。

## 何时需要提案

满足任一条件时创建提案：

- 新增产品功能或改变用户可观察行为；
- 跨越多个模块、数据所有权或进程边界；
- 改变持久化格式、公开接口、权限、安全、安装、发布或兼容承诺；
- 存在两个以上长期方案，需要记录取舍和放弃原因。

局部修复、机械迁移和现有 `implemented` Spec 内的实现不单独创建提案；它们直接进入根 `.agents/works/` 的 Work/Task，并在需要时同步 Spec。期望行为仍有歧义的 bug 先进入提案，不能由实现者猜测。

## frontmatter

每份提案以 frontmatter 开头，状态只写在这里，正文不再写“状态”一节：

```yaml
---
schema: nbook.proposal/v1
status: draft            # draft | reviewing | accepted | rejected | superseded
created: 2026-10-07
decided: null            # accepted、rejected 时的日期
supersedes: []           # 被本稿取代的提案
superseded-by: null      # 本稿被取代时，取代它的提案
specs: []                # 本稿接受后改动或新建的 Spec
adrs: []                 # 本稿产生的 ADR
---
```

`supersedes`、`superseded-by`、`specs`、`adrs` 写仓库根相对路径。`bun run docs:check` 核对：`schema` 与 `status` 的取值；`accepted`、`rejected` 必须有 `decided`；`superseded` 必须有 `superseded-by`；`draft`、`reviewing`、`accepted` 的提案必须登记在本页的活跃提案里，`rejected`、`superseded` 的不得留在本目录。

## 最小结构

文件名用英文 kebab-case，正文依次包含：

1. **问题**：用户或系统面对的可观察问题；
2. **目标与非目标**；
3. **当前行为与证据**；
4. **方案**：含备选方案与取舍；
5. **影响**：数据、接口、安全、迁移、发布与回滚；
6. **对 Spec 的预期改动**：目标 capability、输入、输出、状态、副作用、失败与验收；
7. **待定项**：需要开发者决定的问题，每项给出推荐选项；没有时写“无”；
8. **决策记录**：日期、决策者与结论。

走查、切片与推进不进提案：切片写在 Work README，推进写在 Task。

## 专题拆分与阅读入口

当总提案混合多个可独立决策的专题或不同批准状态时，按问题与决策边界拆分，不按任意行数切文件。总提案只保留跨专题架构与阅读导航；专题保留其证据、取舍、影响和决策来源，批准行为仍只在对应 Spec 维护。

版本草案可以独立表达新增目标，但不创建版本化 Spec 副本，不重述上一版全部合同。移动正文时同步迁移所有活跃链接与章节锚点，索引和 Work/Task 只留摘要指针；历史证据、指纹与当时状态不倒改。

## 生效规则

- `draft` 和 `reviewing` 只供讨论，不能被代码、测试或 Agent 当作当前行为依据。
- `accepted` 表示长期取舍已决定，可更新 `planned` Spec，并按当前已知结果创建或复用 `.agents/works/` 的 Work 与 Task；提案本身不自动成为规范或执行授权。只有开发者明确接受的决定可进入 `planned` 合同。
- **决策记录只记开发者的决定。** Agent 按审查意见所做的修订记在 Task 证据，不进决策记录。
- **接受即冻结。** 接受时把关键的长期决定写成 ADR、把行为写进 Spec；提案正文此后不改。之后的变化写进 Spec 或新的提案、ADR，原提案只在 frontmatter 记 `superseded-by`，或在决策记录追加一行。
- **归档。** `rejected`、`superseded` 的提案，以及行为与长期决定都已落到 Spec 与 ADR 的提案，移入 [`../archived/`](../archived/README.md) 下的 `proposals/`（旧应用时期已归档的仍在 `packages/neuro-book-legacy/docs/archived/`）；当前规范不依赖归档内容才能被理解。
