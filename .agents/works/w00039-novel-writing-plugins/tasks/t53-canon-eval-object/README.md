---
schema: nbook.task/v2
taskId: t53-canon-eval-object
status: planned
updated: 2026-12-02
---

# Agent 用 eval 编辑设定条目

## 目标与范围

canon 给 eval 登记全局对象 canon：按批读、查结构、一次一条修订地改设定（不碰剧情）；现有四个工具兜底；评测台上对照两种方式

合同：[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md) 加对象 `canon`；[`canon/project.md`](../../../../../docs/specs/canon/project.md) 加读方法 `entries`；视开发者的决定改 [`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 3 与 [`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md) 输出 18。计划：[plan.md](plan.md)。

## 当前状态

2026-12-02 经 nbdev 新建。同日写出[计划](plan.md)第 1 稿；开发者定了开头三项（Agent 能给数写初值；位置与写回同作者；主创缺省开 eval），改成第 2 稿。设计审查（Sonnet，19 条：重要 10、建议 9，[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)）全部成立，按它改成第 3 稿（处理表在计划末尾）。要告知开发者的三处：主创本来就缺省带 eval（决定 3 不用改代码）；“Agent 能写初值”改用内核现有的做法，自动补“作者给的”依据，不在校验里开例外；改设定写回带原文依据的那一笔时被拒是原有缺陷（作者也会撞上），一并修。四个工具按能力必须留着（对象不做剧情里的变化），对照实验改成量好处、调说明。

实施在 `.worktree/w00039-t53`（分支 `feat/w00039-t53-canon-eval-object`）：

- S1（`19a37b767`）：`agent-tools.ts` 拆出 `agent-core.ts`（找世界、位置、名字解析、值预检、改法翻译、写入的先后 `publishEdits`），工具只留参数与给模型的文字，行为不变；引用值带名字交回时只留 `ref`（审查第 2 条），补进“字段操作的边界”用例。审查第 16 条点名的几处先后，现有用例已覆盖（重发连改过名、读后被改先回 stale-read、没有改动不发布），没另补刻画用例。验证：canon 工具与主文字测试 20 过；后端 tsc 过；变异（去掉只留 `ref`）被新断言拦住。
- S2（`10ee79bf8`、`ca3a014eb`、`743b167f5`）：Agent 经 `editEntries` 写进初值的精确档的数补依据“作者给的”（只对非作者的写入者，作者存下的数据不变）；改设定写回某一笔时数的依据一并换成作者给的（原有缺陷，作者也被拒成 basis-mismatch）；`editEntries` 发布后带读取戳（写队列里按候选世界算）；世界服务加 `entries`（树序、筛选、带字段与声明、带按块渲染、分页），远程合同带视图令牌拒收。验证：nb-canon 1005 过、类型检查过；应用侧 canon 后端与链路测试过；变异（不补依据、不换补丁依据、去掉视图拒收）都被拦住。没另做性能测量：设计审查在 2000 条合成世界上量过（取值 128 ms、渲染 262 ms），S3 接上对象后再量消息字节。S2 的实现审查交 Opus（后台）。
- S2 实现审查（Opus，8 条：重要 4、建议 4，[`evidences/impl-review-s2-opus.txt`](evidences/impl-review-s2-opus.txt)），处理提交 `159e9483f`、`b710e06f2`：
  - 改了：同值写回某一笔时依据不换（第 1 条，原来会抹掉记账的引文）；补依据只对 Agent，任务照旧要原文依据（第 6 条，决定 1 只说 Agent）；依据规则补了没改的数、同值写回、加字段带初值、任务四格（第 3 条）；`entries` 用例补了存下的先后与树序不同、按类型筛、已删除的上级（第 4 条）；`under` 可以是已删除的条目（第 8 条前一半）。五处变异（去掉树序、去掉类型筛选、没改的数也补、同值写回也换、任务也补）都拦住。
  - 不改：`entries` 照 `findEntries` 不列已删除的上级，不按计划列墓碑（第 2 条，计划已改；代码要看上级时 `get`，比墓碑的口径简单）；带主文字时减半重取记为已知限制（第 5 条）；作者改初值的数时旧依据还留着（第 7 条，原有问题，与本 Task 无关，作者改数不查依据）；位置写了不存在的章时视筛选得 `chapter-not-found` 或空结果（第 8 条后一半，窄场景）。
  - 审查者在负载 11 时看到 `tests/differential.test.ts` 种子 3 的 60 步用例超时，收口时低负载下复跑。
- S3（`3688f467b`、`3f7afb3dd`）：插件描述登记对象 `canon`（文档在 `shared/agent-object-docs.ts`），服务端入口另贡献六个带 `global` 的方法（`backend/agent-object.ts`）。`publishEdits` 交回各操作的路由、发布后的读取戳，并能只预览。失败提示按调用者分两套（`agent-text.ts` 的 `Voice`）。改法清单 `canon_write` 与 `canon.edit` 共用一份（`WRITE_OPS`）。工具与方法的测试共用场地 `testing/agent-scene.ts`。
  - 与计划不同：语义档的字段值不改成 `{anchor, events, reduced}`，值照读到的给，另列 `unreduced`（起点与没归纳的条数），读到的值原样写回的约定才对所有字段成立；改前改后只在“带来的变化”里有这一处时给（按最新一章末尾算，改初值而值由后面某一笔给出时没有）。
  - 验证：`agent-object.test.ts` 6 条（每个方法交回的值按 `returns`、失败按 `errors` 校验），canon 工具与后端测试 27 条，后端 tsc。变异（键不避撞名、改写的回话用工具的措辞、不写写回到哪一笔、只取一页）都拦住。
  - 没测：`ask` 下 `canon.edit` 要审批、文档地址与 eval 内核里的调用（放进 S4 的 e2e）；`details` 的问题至多 20 条与 `busy`。
- S4（Spec `2908af956` 在 master；e2e `4fd441185`）：agent-tools 输出 15 到 26 与验收 4、5，project 的 `entries` 与 `editEntries` 的读取戳，revisions 输出 25 的依据，builtin-profiles 输出 18 写明可选工具缺省带上（主创本来就带 eval，代码不用改）。e2e `canon-write.e2e.ts` 加一条：真实会话里脚本化的模型发一段代码，读 `docs://eval/canon.md`、连着三次 `canon.edit`（建学院、建三个带数值初值的人物、按 `query` 挑出的加别名），eval 与三次写入各批准一次，树、条目页与卡片输出核对。整个文件 12 过 1 挂，挂的是新用例的定位（数值模块的 `data-edit` 在“改”按钮上），改后单独重跑过。
- S1、S3 实现审查（Sonnet，13 条：重要 3、建议 10，[`evidences/impl-review-s1-s3-sonnet.txt`](evidences/impl-review-s1-s3-sonnet.txt)），处理提交 `fa03e13e7`：
  - 改了：`validation-failed` 的问题按 `op` 或路径 `ops[N]` 带第几项，`errors` 补 `result-mismatch` 等码（第 1、11 条；发布前校验里内核对不回项的问题本来不带）；显示名是空的、两头有空白、含 `.`、`[`、`]` 时键写 id（第 2 条，审查用真实 `resolveField` 证实写不回）；模块的键按整张登记表避撞，`get`、`query`、`schema` 一致（第 5 条）；对象一侧整段写一块不受 8000 字限制，说明去掉那句（第 4 条）；新建条目的 id 取写入结果，修订读不到时在 `notes` 写明（第 7 条）；引用写成 `{ref: "$代号"}` 也认（第 12 条）；工具一侧 `bad-version` 的文字复原（第 6 条）；文档写明一次至多 50 项（第 13 条）；补用例（第 3 条：问题带第几项、带点号的显示名、没改动与写了的项混在一批、`#第几项`、重发、用 `query` 的版本改、对象里的代号）。四处变异（按下标对号、问题不带第几项、带点号的显示名当键、对象里的代号不认）都拦住。
  - 不改：`query` 的版本取第一页的读取戳（第 8 条：位置在这之前按章表定，两者之间章表变了的窗口极窄）；预览也按写入审批（第 9 条，记已知限制）；`wroteTo.chapter` 是给人看的写法（第 10 条，变更 id 在 `change` 里）；`json()` 的断言与 `inputDigest` 的类型（第 11 条后半，读到的本来就是 JSON，不影响行为）；`get` 不交回去掉过的字段（第 13 条，要恢复时用 `canon_read`）。

- S5（开发者 2026-12-02 定：只做一次真实模型冒烟，不做 96 次的对照；提交 `6b18fcd97`、`eecba0a7d`）：`canon-object.llm.test.ts` 用 deepseek-flash 开书（宗门与五个带修为的弟子，按修为加别名），三次都过，模型请求 10、6、8 次，[`evidences/llm-smoke.txt`](evidences/llm-smoke.txt)。按失败改了两处：declare 的 `precision` 写错时预检说清能写什么（canon_write 说明升到 3），文档写明代号只在同一次 `edit` 里有效。

## 下一步

S6：新 Spec 条目逐句晋升核对，合入前跑受影响的测试与 e2e，合入。
