---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: writing.pipeline
owners:
  - nbook.writing
---

# 敏捷章节写作管线

## 目标与非目标

内置插件 `nbook.writing` 在 [`workflow.host`](../workflow/host.md) 之上提供长篇小说的整章与大节正文起草及可选有界审修闭环：默认只调用一次写手模型流式直出预览草稿（Level 0），保证最快首字响应与伴读心流；作者需要精修时可按次或按配置开启有界微循环（Level 1，默认 1 轮、硬顶 2 轮），先经零模型确定性硬门，再经剧情承重墙与去 AI 味双尺结构化审稿、邻段聚类逆序局部补丁、保留句逐字核验与末版增量复核，最终在稿纸上经单一写者显式采纳落盘，定稿保存后仅在作者显式触发时执行写后检查与设定入账候选提取。

不承诺：

- 未经作者显式采纳就自动改写章节文件，或由前端编辑器与后台服务对同一次采纳重复双写。
- 定稿保存后在后台静默发起跨章深度检查或未经浏览器作者确认直接向世界引擎发布修订。
- 向任何模型、审稿器、缓存键、诊断或外部工具暴露 `.nbook/writing/notes-private.json` 私密备忘。
- 自由长评整章重写（整章另起一稿仅在作者显式点选时执行），或用未经校准的 AI 模糊总分驱动修稿。
- 超过 2 轮的自动审修循环，或在审稿证据残缺、硬门失败时把最少错稿伪装成合格定稿。

## 术语与参与者

- **章节控制契约（`ChapterContract`）**：单次写作的 7 槽位控制头（`mode / genre / style[1..2] / pace / dialogue / humor / adherence`）、可选叙事功能位（`beatRole`）与已过保密遮挡的不可变承重墙清单（`invariants[]`）。
- **结构化文风规格（`StyleSpec`）**：锁定于本次运行的文风快照（立场、白话维度、临时切风增量、忌讳红线及范文或微锚句）。
- **候选草稿快照（`DraftSnapshot`）**：带唯一 `snapshotId`、正文哈希、稳定段落实例映射（`paraId` 与半开字符区间）及确定性硬门结果（`DeterministicGateResult`）的不可变候选正文。
- **双尺审稿裁决（`ReviewVerdict`）**：由剧情承重墙尺与去 AI 味尺（`[MODE:DETECT_AI]`）返回、并经宿主纯代码原文引文核销后的结构化问题集（`invariantViolations[]`、`spanIssues[]`）与高光护体句（`keepSpans[]`）。
- **定稿保存凭据（`DraftCommitted`）**：候选草稿经唯一写者写入作品章节并确认磁盘保存回执后生成的版本化凭据（绑定 `commitId + chapter + savedHash + snapshotId`）。

## 输入与前置条件

- 目标为已打开作品中的可写章节文件，记录启动前结算后的基稿哈希 `baselineHash` 与章节稳定标识 `chapterId`（并发互斥键 `writing:chapter:<chapterId>`）。
- 写手角色模型可用；内置精修预设的审稿角色按 `["fast", "main"]` 顺序解析（兼容首次引导仅绑定 `main` 的环境），仅当用户显式锁定某个未绑定角色时前置拒绝为 `role-unbound`。
- 协助程度为 `manual`（纯手搓）时，稿纸隐藏一切常驻生成入口并拒绝自动续步；仅保留后台任务中心对既有未决运行的查看/停止及显式命令调用（从未调用时不创建 `runs.sqlite`）。
- 存量作品缺少 `.nbook/writing/` 目录或题材分类时，自动采用安全通用缺省契约（`genre: "GENERAL"`，单标签自然叙事，`humor: 0`），不强制填特定流派。

## 输出与可观察行为

1. **按尺度单一入口与预览隔离。** 选区微改、批注改写与段中短续由 [`workbench.inline-ai`](../workbench/inline-ai.md) 处理；空章起稿、稿纸文末起稿带与斜杠菜单按拍成章在 `nbook.writing` 启用时统一路由至本管线，同一文档同时只允许一个草稿预览占位者。所有档位（含空章与助手工具发起）均只产出未落盘预览候选，采纳前真实文档、自动保存、作品目录与世界设定一字不变。
2. **窄投影备料、去自陈污染与私密零出站。** 备料阶段仅经固定白名单窄服务读取 `.nbook/writing/` 下的 AI 便签、锁定文风与有效切风覆盖（核验真实路径位于作品目录内，拒绝越界链接），物理隔绝 `notes-private.json`（全链路出站请求、缓存键、日志、工具结果与 MCP 零命中）；从 [`plot.brief`](../plot/brief.md) 的无自陈管线投影取已遮挡简报与 `ChapterInvariant[]`（剔除写手三栏自陈指令与重复的旧指示/字数段，确保每条生效便签只注入一次）。
3. **四区缓存安全编译与防指令打架。** 提示词按稳定度排布并传入作品与角色隔离的固定 `promptCacheKey` 及短周期缓存留存提示：`STYLE` 槽位合并去重后严格限制为 `1..2` 个互容标签；幽默条款仅在 `mode === "EXPAND"` 且（`humor >= 2` 或含轻快幽默标签）时条件渲染，严肃章、审稿尺与局部修稿零注入；按模型 `reasoning.off`（`disable / lowest / none`）自适应推理参数与输出预算（确保正文可用空间不少于 `4096` token，不足时前置拒绝或提示分段）。
4. **共同确定性硬门与流式思考剥离。** Level 0 与 Level 1 的每次模型生成均先经跨 chunk 流式 `<think>` 标签剥离器与零模型确定性硬门：① `ModelResponse.stopReason` 必须为 `"stop"`（截断、工具、错误、中止或空稿均不通过）；② 剥离后无残留思考标签伪影（`thinkLeak === false`）；③ 去除代码块与表格且正文不少于 `400` 码点时，`12-gram` 重复率严格满足 `rep12 < 0.10`；④ 去标点空白折叠后无长度 `12..160` 码点连续重复 `>= 3` 次的周期死循环（`periodicLoop === false`）；⑤ 指定结尾锚点时核对落点。硬门未过稿严禁送审或落稿（仅允许显式计费的至多 1 次受限重采样/续接并整稿重验）；字数超容差单列为“待作者裁决”。
5. **Level 0 直出与从快照前向精修。** 默认 Level 0 只执行一次写手流式调用并通过确定性硬门登记 `v0` 候选快照；作者既可直接采纳 `v0`，也可点“精修一遍”以该 `snapshotId` 直接进入审修环（不再重跑写手初稿）。
6. **Level 1 双尺并行审稿与宿主权威引文核销。** 开启审修循环（默认 `1` 轮、硬顶 `2` 轮）时，并行调用剧情承重墙尺与 `[MODE:DETECT_AI]` 文风尺（文风尺仅注入紧凑审校规约与同步的临时切风豁免，不吞长范文；审稿隐藏思考在服务端剥离）。任一启用尺非 `complete` 时标为“未核全”、禁止自动晋级。宿主纯代码在目标 `paraId`（及 `± 2` 邻段引号/破折号/空白归一化回映）内核对正事实病灶引文不少于 `4` 个有效码点且段内唯一命中：幻觉无匹配引文直接作废，同句多现歧义或跨块结构转人工，漏写道具等负事实绑定 `invariantId` 不伪造引文；`quoteVerified` 与 `pass` 由宿主权威计算。无实锤 `blocker` 时立即早停。
7. **邻段聚类逆序局部补丁与 `keepSpans` 逐字核验。** 存在实锤 `blocker` 时，在同一不可变底稿上将同段及间距不超过 `1` 段的病灶合并为单一 `<SELECTION>` 窗口（至多 `4` 段）送入 `Tune`（`ADHERENCE=STRICT`）；若病灶与作者手改锁定段（`lockedBy: "human"`）或已核销 `keepSpan` 冲突，锁优先并向作者展示矛盾，不覆写锁定内容。收到补丁后，宿主纯代码逐字核验窗口内所有不重叠 `keepSpans` 完整存活（缺失则带原句提醒至多重试 `1` 次，仍缺失则放弃该窗口补丁保留原段），再按原始起点从后往前倒序拼回全文，未选段落、标题、分割线、批注与换行符逐字节不变。
8. **末版增量复核与防退化/振荡自动回滚。** 每轮 `Tune` 产出新快照后，必须重跑确定性硬门并对改动范围与受影响 `invariants` 执行同尺增量复核：按稳定问题键比较，若硬门失败、引入任何新 `blocker` / 新泄底、或实锤 `blocker` 数未严格减少，自动将推荐快照回退至上一合规版并停止循环（退化稿保留在记录中标明原因）；满 `2` 轮仍有实锤硬伤时转人工裁决，绝不静默伪装为全部通过。
9. **所见即所认早停与写作景不滚走动作位。** 运行或待采纳期间，在编辑器滚动区外层顶缘显示不占文档流高度的轻浮动作条：未出合格稿前只可“停下”；已有合格稿且后台审修中时，按钮明示“采用初稿 / 采用第 1 稿”并按 [`workflow.host`](../workflow/host.md) 输出 6 原子锁定作者所见 `snapshotId`、中止后台分支；审校详情并入写作景右缘互斥面板。
10. **单一写者落稿、撤回认领与定稿交棒。** 采纳仅由单一写者提交：① 绑定窗口编辑器内采纳时，等输入组字结束并结算视图后，以单次 `closeHistory` 事务写入并经编辑器同一保存队列落盘（`Ctrl+Z` 一步撤回）；② 经协调器结算冻结后的受控文件提交，核对磁盘 `baselineHash`（若原稿已被手改冲突则转入对照预览逐处选择，绝不盲写），带操作分组写入并由 [`workspace.history`](../workspace/history.md) 输出 16 认领点亮纸顶“助手改过 · 撤回这一轮”。两条路径绝不双写。收到真实保存成功回执后才登记 `DraftCommitted`，同时候选版本切换封存只读，后续回退交棒给 `Ctrl+Z`、纸顶撤回与版本历史。
11. **定稿后显式 `Write-After-Verify`。** 写后跨章深度检查（[`plot.checks`](../plot/checks.md)）与设定/状态候选提取仅在存在有效 `DraftCommitted`（文件后续被改或撤回即标过期）且作者显式触发时运行，独立展示预算与取消。提取结果只生成带原句出处的候选差异，须经 [`canon.revisions`](../canon/revisions.md) 既有预览与浏览器作者确认后发布；入账失败不重写正文、不重跑写章。
12. **统一工作流目录、活态拓扑图投影与对话遥控边界。** `nbook.writing.fast`、`nbook.writing.quality` 与 `nbook.writing.refine-snapshot` 均显式声明 `capabilities: { subagent: false, tool: false }`（坚守单章无会话快路径）、补齐真实 `stages`（含 `loopKind: "reflect"` 与审尺 `actorTag`）并经 `nbook.workflow` 统一目录以 `agentAccess: "approval"` 向 Agent 开放：Agent 可经 `workflow_list` / `workflow_run` / `workflow_status` / `workflow_stop` 发现、经审批启动、追踪活态图进度与停止写作任务（以及复用 `executeToolAction` 紧凑回执）；工具、MCP 与模型均不得绕过作者确认直接落稿、代答人工门或调高预算上限。运行中发射的活态拓扑图如实呈现 L0 直出、L1 双尺并行（`fork` / `join`）、反思回环（`loop_back`、真实 `round`）与退化回滚出口，且备料与图谱预览中私密便签 0 泄漏。

### 窗口里的写作

13. **入口。** 打开一章正文时，编辑器标题的“更多”菜单与命令面板有“写这一章”。窗口里填这一章写什么、选“直出初稿”或“写完再审修”、填字数；大纲先填上这一章还没写的拍，作者动过就不再替他填；大纲空着不能开始。窗口不挡页面，填的时候能看稿子；写过大纲再关先问。这一章正在写时，“写这一章”直接打开那次运行。
14. **安静时什么都没有。** 这一章没有在写、也没有写好待采用的稿子时，稿面上没有任何生成的入口或提示。在写、停下或写好还没采用时，稿面上缘浮出一枚胶囊（[`workbench.editor`](../workbench/editor.md) 输出 84），不占正文的高度：写名字、走到哪、已用时与档位，在写时能停下，写好了能“看稿”。采用以后、点了收起、或停下超过一天，就不再出现；失败而没有稿子的一次也能收起。
15. **看稿。** 候选稿在运行图下面。还没有稿子时跟着模型出字。写好后缺省看最后一份能用的稿子和它上一稿的对照：删掉的字划掉、留在原位，补上的字标出；整句重写时先写完整的旧句再写完整的新句；没改的段折起来，有留住的原句的除外。审校时留住的原句标出来，句尾一枚“留”字印。能在各稿之间换着看；被回退的稿子写明已回退，没审完或修到上限仍有硬伤的写明要作者过目。
16. **三个动作。** “采用当前稿”按输出 9 锁定作者看着的这一稿并写进这一章，换掉的是章节属性以下的正文，属性原样留着。“再精修一轮”从这一稿另起一次运行并打开它。“撤回至初稿”只把画面换回初稿，不动正文。采用一次以后写“已采用”，不能再点。
17. **不悄悄盖掉作者的字。** 开始与采用前，先把编辑器里没保存的字存好，存不了就不继续并写原因。采用时正文和开写时不一样（或已经不知道开写时是什么样），先问；取消什么都不动，确认才换掉，换之前的在版本历史里。选定了却没写进去的运行，胶囊与“采用”留着，再点一次接着写。

## 状态与转换

```text
空闲 → 备料与受理 → 流式起草(v0) → 硬门核验 ─(L0 或无实锤硬伤)─→ 待作者采纳 ─(唯一写者落盘成功)─→ 已定稿(DraftCommitted)
                                      │                                  ▲                               │
                                      └─(L1 有实锤 blocker, ≤2轮)─→ 聚类Tune补丁 → 硬门+增量复核 ────────┘
                                                                        (退化自动回退上一合规版；随时可按所见版本早停采用)
```

时序与寿命：

- 同一章节（`writing:chapter:<chapterId>`）同一时刻至多一个未结束运行；切换到其它章节标签只解绑当前编辑器浮条显示，不取消后台运行。
- 作者在候选预览存在时直接编辑原稿正文，立即解除预览覆盖绑定并标“原稿已变，请先对照”，不吞按键、不打断输入法组字。
- 手改候选稿产生带 `lockedBy: "human"` 标记的新快照，作废旧轮未应用的补丁建议。

## 副作用与数据

- 未采纳的各轮候选正文、硬门报告与审稿结果仅存于 `<状态根>/workflow/runs.sqlite`（及服务端短期活跃热缓冲）；采纳落盘后只写入标准作品章节 Markdown 文件与 `nbook.history` 账本。
- 项目层配置（`.nbook/`）只允许保存档位开关与逻辑角色 ID（如 `main`、`fast`），具体服务商实例与模型 ID 只存本机用户层。

## 失败与恢复

| 码 | 含义 | 调用方与界面处置 |
|---|---|---|
| `role-unbound`、`no-model`、`no-credentials` | 所需模型角色未绑定或无可用凭据 | 启动前拦截，指明角色/服务商并带“去设置”，零扣费 |
| `context-insufficient` | 模型上下文或输出上限留不足 `4096` 正文空间 | 启动前拦截，提示更换模型或改用分段续写 |
| `hard-gate-failed` | 候选稿未通过 EOS、思考泄漏、`rep12` 或周期循环硬门 | 阻断送审与落稿；初稿提供显式计费重采样/续接入口，修订稿自动回退上一合规版 |
| `review-incomplete` | 任一启用审尺超时、格式无效或预算耗尽 | 标“未核全”，保留已有合规稿与已核发现供作者裁决，不自动升版 |
| `patch-conflict` | 病灶撞上 `keepSpans` / 人工锁、同句多现无法唯一消歧或保留句丢失 | 跳过该冲突补丁保留原段，在校书列表标明原因交作者手动决定 |
| `baseline-changed` | 落稿提交时章节磁盘或编辑器修订已偏离基稿 | 不写盘，保留候选稿与人工修改进入对照选择 |
| `commit-stale` | 定稿后文件又被编辑或撤回 | 写后提取/检查凭据失效，提示基于当前正文重新确认，不自动重跑 |

## 边界与兼容

- 公开接口：`nbook.writing` 远程合同 `nbook.writing/pipeline`（启动、从快照精修、按版本选稿、登记保存回执、显式触发设定候选提取及流事件），以及登记在 `nbook.workflow` 统一目录中的三条写作工作流（供 Agent 经 `workflow_list` / `workflow_run` / `workflow_status` / `workflow_stop` 受控触发）。
- 跨插件边界：只经 `nbook.workflow`、`nbook.plot`、`nbook.models`、`nbook.files`、`nbook.history`、`nbook.canon` 各自 `shared/contracts.ts` 公开合同协作，不深引内部模块。

## 验收与 Smoke

1. Given `.nbook/writing/notes-private.json` 含唯一私密哨兵词、本章设定含未揭晓马甲真名与三栏自陈模板，When 运行 Level 0 与 Level 1 写作管线，Then 写手、双尺审稿与 Tune 的全部出站请求体、流输出、缓存键与日志中私密哨兵命中数为 `0`，生成正文末尾无三栏自陈报告，且 `ChapterInvariant[]` 正确拦下马甲真名直呼。
2. Given 初稿 `v0` 分别构造为 `stopReason: "length"` 半截稿、55 轮周期循环稿、`rep12 >= 0.10` 复读稿及 `<think>` 泄漏稿，When 进入硬门，Then 四者均被 `hard-gate-failed` 拦下，不调用后续审稿模型且不写入作品文件。
3. Given `v0` 合格且第 4 段、第 5 段各有 1 处实锤病灶、第 5 段另含 1 句不重叠 `keepSpan`、第 10 段含重复出现的短句，When 执行 Level 1 精修，Then 第 4–5 段合并为单窗口逆序拼回（即使拆成 3 段也不影响后续段落坐标），`keepSpan` 逐字保留，未修改段逐字节不变；若 `Tune` 删改了 `keepSpan` 或 `v1` 增量复核引入新 `blocker`，自动回退至 `v0`。
4. Given `v0` 已出、后台正在跑第 1 轮精修且即将完成 `v1`，When 作者盯着 `v0` 点“采用初稿”或两个窗口并发抢选，Then 严格锁定 `v0` 并中止在途请求，采纳仅经唯一写者写入一次并支持一步撤回；定稿后后台发出 `0` 次自动体检请求。

5. Given 有属性的一章，When 作者从标题菜单直出一稿并采用，Then 采用前磁盘上的正文一字不变，采用后正文是候选稿、属性原样，胶囊消失。
6. Given 写手的初稿有一处硬伤与一句留住的原句，When 走完一轮审修，Then 运行图画出循环与局部修补，候选稿对照上一稿，留住的原句带印；作者在这期间改过正文时，采用先问，取消不动磁盘，确认后换掉。

Smoke：服务端与项目子进程集成测试跑通场景 1 到 4；场景 5、6 在真实浏览器与假模型端点上运行 `e2e/writing-draft.e2e.ts`。

## 证据

- 批准依据：[提案：`nb-workflow` 重构与敏捷写作管线实现方案](../../proposals/workflow-ui-and-writing-pipeline.md)（开发者 2026-12-26 接受）。
- 实现入口：[`writing/backend/pipeline.ts`](../../../packages/neuro-book/src/plugins/writing/backend/pipeline.ts)、[`writing/web/plugin.ts`](../../../packages/neuro-book/src/plugins/writing/web/plugin.ts)、[`writing/web/session.ts`](../../../packages/neuro-book/src/plugins/writing/web/session.ts)
- 合同测试：[`writing/pipeline.test.ts`](../../../packages/neuro-book/src/plugins/writing/pipeline.test.ts)（输出 1 到 12）；窗口里的写作（输出 13 到 17）为 [`web/session.test.ts`](../../../packages/neuro-book/src/plugins/writing/web/session.test.ts)、[`web/draft-view.test.ts`](../../../packages/neuro-book/src/plugins/writing/web/draft-view.test.ts)、[`writing.dom.test.ts`](../../../packages/neuro-book/src/plugins/writing/web/components/writing.dom.test.ts)
- Smoke：[`e2e/writing-draft.e2e.ts`](../../../packages/neuro-book/e2e/writing-draft.e2e.ts)（场景 5、6）
