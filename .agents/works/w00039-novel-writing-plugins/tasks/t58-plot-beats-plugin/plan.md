# t58 实施计划：剧情插件第二版

## Context

t56 把 nb-canon 改成第二版（先后键、确定度与已记账、讲述主序、插件记录），剧情插件还按第一版读写：`84d6d286c` 上应用后端类型检查 382 处错误，几乎全在 `plot/`；剧情插件的诊断提供方算不出（`canon.test.ts` 为此放宽了一句），`--plot` 星瑕样本造不出来。本 Task 把剧情插件改到第二版语义，并加上拍之上的一层：一场戏、视角、标签、检查、剧情插件的写入组合与 Agent 工具。

依据：[`plot.beats`](../../../../../docs/specs/plot/beats.md)（新建，planned）；`plot/` 下 brief、checks、decisions、foreshadowing、goals、knowledge、author-ui 里的 planned 句子；[`canon.agent-tools`](../../../../../docs/specs/canon/agent-tools.md) 输出 23b、23f；[`canon.author-ui`](../../../../../docs/specs/canon/author-ui.md) 里删剧情线种类与分组的 planned 句子；ADR [0073](../../../../../docs/adr/0073-plot-beat-order-is-a-per-line-key.md)、[0074](../../../../../docs/adr/0074-plot-beat-certainty-replaces-plan-and-written.md)；[待确认清单](../../pending-confirmations.md) 2026-12-16 t55、t56 各行。

不做：因果网图（t59）；章节编排、编辑一拍与编辑视角窗口（t60）；`plot.beats` 输出 17（章与卷的增删改与活页夹成对写）与输出 22（摆放存储）随 t60、t59——它们只有界面一个调用方，撤销补偿要和界面一起定；旧格式转换命令（t61）。本轮不合入 master。

工作方式：worktree `.worktree/w00039-t56-plot-beats`、分支 `feat/w00039-t56-plot-beats`（接在 t56 后）；Spec 与 Task 记录只在主工作区改。每片交一个 Sonnet 编码子代理，主会话审 diff、复跑验证、确认提交，再派下一片。

## 技术选型

无新增通用问题。先后键的生成与校验用内核已导出的能力（`fractional-indexing` 在 nb-canon 内），插件不自己造键：写入一律给相对位置 `{after}`、`{before}`、`{edge}`。

## 关键设计

### 旧界面与旧概念（`plot/web/`、`plot/core/author/`、`canon/`）

第一版“故事编排”双树工作台整块删除，不移植：页面、组件、远程方法 `workshop`、`plotLines`、命令 `nbook.plot.open-workshop`、页面与侧栏登记、文案、Lab 场景与 dom 测试、`core/author/workshop.ts`、`causal.ts`、`lines.ts`，以及 `plot-author` e2e 里只测它的用例。剧情线降为标签：删内置种类“剧情线”、`plotline` 模块与 `PlotlineCard`、“一般”里只为它存在的部分、条目树默认展开的“剧情线”分组。取代它的两个界面在 t59、t60，这一段时间分支上没有剧情编排界面；本分支要等 t59、t60 是否一起合入由开发者定。

其余页面（伏笔账本、谁知道什么、待定与约束、目标表、人物页分页、锚定浮层）做能用的最小移植，不改版式：安放、前史、未排章、计划与兑现从读取结果、写入与文案里去掉；章的文字用内核给的“一拍的章”；伏笔节点挂在“某一拍的某条讲述”上（浮层里选拍与讲述）；知情变更写在所选读取位置上；经历分页“添加前史”改为写一拍没讲、定了、已记账、`{edge:"start"}` 的暗线拍。

带 `groups`（几组设想拍）的决策在“待定与约束”里列出、候选只读（`plot.author-ui` 的 planned 句；内核拒收同时写 `candidates`）。样本与规模脚本（`server/dev/xingxia-plot.ts`、`scripts/perf/plot-scale.ts`）里对剧情线模块与 `plotLines` 的引用随删除一起改。

### 语义移植（`plot/core/`）

- “计划”一律读作定了、没记账的拍，设想与落选的备选不算（`canon.model` 输出 40）；“本章计划”照 `plot.brief` 术语的 planned 句。`core/plans.ts`（兑现与拆分）在最后一个使用方移植后删除。
- “安放”一律换成先后键与读取位置换算出的点（`view.positionKey`、`compareKeys`、`eventKey`），不比较字符串章序。没有先后的拍不推出知情、不进经历、不参与“之后”。
- 章的归属一律按讲述（`view.tellings`）；读取位置的讲述不算正文或细纲讲述。
- 伏笔：节点挂讲述；没写的讲述上的节点是计划的节点；兑现继承、`nodeWithoutTelling` 删除。
- 目标与态度：`att` 并进 `rel.关系` 子字段（`plot.goals` 输入），删 `nbook.plot.attitude`。
- 每条改动以对应 Spec 的 planned 句为准；Spec 没写到、又必须选的做法记进交回，由主会话补 Spec 与待确认清单。

### 内核小改：给了章里第几时顺延（`nb-canon/src/world/telling-writes.ts`）

`plot.beats` 输出 13、14 要“插在某条讲述之前，后面的顺延”，内核现在只在**没给** `order` 时顺延，给了会撞号（审查用内存世界复现）。由插件自己重排会把整章讲述写进请求，还原时多出依赖。改内核：这次请求给了 `order` 的讲述（新写的，或改了章、改了 `order` 的）与同章别的讲述撞号时，这次请求没动章里第几的讲述从撞处起依次后移、保持彼此先后，走现有的 `impact.shifted`。同步 `canon.revisions` 输出 30 的“章里第几”。S2 做。

### 记录与标注声明（`plot/shared/declarations.ts`、`plot/plugin.ts`）

`plot.beats` 输入两张表：记录种类 `nbook.plot.beatScene`、`perspective`、`label`（贡献点 `canon.records`），标注 `inScene`、`where`、`labels`、`opening`、`ending`、`tellingPerspective`、`sceneBreak`。调色板八格的格名放 `shared/`，t59、t60 与记录 schema 共用。

### 检查（`plot/core/beats/checks.ts`、`backend/plugin.ts`）

`plot.beats` 输出 19 的四种与输出 20 的九种 `hint` 诊断，一个纯函数模块算，判据与稳定键照 Spec 的表。

`causal` 筛选要改 canon 的接口：消费方是 canon 的 **server** 入口，服务键只在同一运行位置解析，且现有 `matching(kind, {line, position})` 不带作品。改成 `matching` 另收这次读取用的项目，由剧情插件的 **server** 入口提供 `canonCausalChecksKey`，经远程调剧情项目入口计算（与检查诊断同一份判断）。要有一条经真实插件装配（server 与 project 两个实例）的 `changes({causal})` 测试，现有的假实现测不出取不到服务。

### 写入组合（`plot/core/beats/`）

`plot.beats` 输出 2 到 10、12 到 15、18、21、23、25 与失败表，做成纯函数：输入是某条线的 `CanonReadView`、章表与一个命令，输出是写入请求的内容（`puts`、`adjust`）加回执项，或拒收码与参数；不做任何读写。浏览器与 Node 都能用（`core/` 不引 Node 与 DOM）。输出 6 的“接前因并调整”要反复向内核预览，组合函数收一个 `preview(request)` 参数，不自己持有连接。新对象用 `tmp:` 临时 id。内核会拒收的情形不重复判，原样转交；插件只判 `plot.beats` 失败表里自己那一列。`preview` 的回调类型要能同时读内核与远程两种结果；接前因先从失败结果里拿要挪的拍，再带 `adjust` 预览出成功结果取最终先后键，不拿失败详情里的键做跨场比较。输出 13、23 的“第一次讲到时的落点”“没讲的拍”同样经 `preview` 读。

写新的标注引用前先沿 `mergedInto` 解析、丢掉已删记录与已删条目（并进视角后在旁边讲进一章、复制带已并标签的拍、重排标签列表都会撞 `ref-invalid`）。需要的内核纯函数（`resolveRecord`、`changeLine`、`MAIN_LINE` 等）从 `@notnotype/nb-canon/schema` 导出；架构测试加一条：`plot/core/beats` 不得运行时引 nb-canon 主入口。

读取推导与写入组合放一起（t59、t60 只做界面）：拍的样子与讲 N 次、地点“跟着这一场”、分场缺省、视角与标签沿 `mergedInto` 解析及卡片色条、合成一场的提示（输出 10 的串法）。设想与待定的拍不进时间网络，“相差一天以上”对它们只看自身的时间说法。测试一律走真实内核（内存世界）：组合出的请求发布得进去，发布后的世界满足 Spec 的结果。

这一层现在没有界面调用方；t59、t60 只做界面与拖动到命令的换算。

### Agent 工具（`plot/backend/agent-plot.ts`）

`canon.agent-tools` 输出 23f：六个方法的参数、结果与说明里不出现安放、前史、未排章、计划与兑现；指定一拍写拍的 id，位置写读取位置（含某一拍之前、之后）。节点与揭示只能挂讲述：给了章而这一拍在该章没有讲述时，同一批补一条细纲讲述（原来“计划在第 N 章”的能力）；没给章又没有可挂的讲述时拒收并说明。写进 23f。Agent 读写一场戏、视角、标签走内核的插件记录（23g，t56 已做），剧情插件不加方法。

## Spec 与文档改动

实现时只补必须补的合同（字段名、漏掉的判据）。本 Task 全部实现的 planned 句去掉标记，按 `docs/specs/README.md` 晋升；界面部分（causal-net、chapter-arrange、beat-editor、`plot.author-ui` 整份里依赖新界面的句子、`plot.beats` 输出 17、22）留 planned。注册表与 `CHANGELOG.md` 的 `[Unreleased]` 在收口时补。

## 切片

每片结束时本片范围内的类型错误清零、相关测试全过；范围外的错误数只减不增。

| 片 | 内容 | 验证 |
|---|---|---|
| S1 | 删旧故事编排与剧情线概念（“旧界面与旧概念”第一段），连同样本与规模脚本里的引用 | `bun test src/plugins/plot src/plugins/canon`、`bun run test:vitest src/plugins/canon src/plugins/plot`（未移植的允许红，列名单） |
| S2 | 内核顺延小改；记录与标注声明（`canon/shared/contracts.ts` 导出记录贡献点）；`core/` 里知识、目标与态度、决策与守卫、写作指示、伏笔、视角人物、变更索引的移植；`testing/` 世界与生成器 | `cd ../nb-canon && bun test && bun run typecheck`；`bun test src/plugins/plot/core`（本片文件全过） |
| S3 | 简报与检查：`core/brief`、`core/checks`、`before-writing`、`backend/checks`、`results` | `bun test src/plugins/plot/core src/plugins/plot/backend` |
| S4 | 作者读取、远程合同、后端服务、页面与浮层（含决策候选只读）、Agent 工具（23f），删 `plans.ts` | `bun test src/plugins/plot`、`bun run test:vitest src/plugins/plot`、类型检查三段 |
| S5 | 检查与不变量诊断、`canonCausalChecksKey`、`canon.test.ts` 恢复 `page.complete === true`、`xingxia-plot.ts` 样本带一场戏、视角与标签、`xingxia.test.ts` 的 `--plot` 转绿、`scripts/perf/plot-scale.ts` 跟上 | `bun test src/plugins/plot src/plugins/canon src/server`、类型检查三段清零 |
| S6 | 读取推导与写入组合 `core/beats/`，`nb-canon/schema` 导出与架构测试 | `bun test src/plugins/plot` |
| S7 | 收口：e2e、门禁、Spec 晋升、变更记录 | 见“验证” |

## 验收映射

| Spec | 覆盖 |
|---|---|
| `plot.beats` 输出 2–15、18、21、23、25，失败表（删章两码除外），验收 2–5、7、8，验收 9 的“不讲了”与跨章拒收 | `core/beats/` 的推导与写入组合测试（真实内核） |
| `plot.beats` 输出 19、20，验收 7 | `core/beats/checks.test.ts`；后端集成测试经项目接口读诊断 |
| `plot.beats` 输出 1、11、24，验收 1 | 同上（读与组合两侧）；界面部分随 t59、t60 |
| `plot.beats` 输出 16、17、22，验收 6、验收 9 的删章，`chapter-not-empty`、`volume-not-empty` | 16 由内核 t56 已覆盖；其余随 t60、t59 |
| brief、checks、decisions、foreshadowing、goals、knowledge 的 planned 句 | 各自现有测试改成新语义，验收场景编号照旧 |
| `canon.agent-tools` 输出 23b（`causal`）、23f，场景 6 | `backend/agent-plot.test.ts`；真实装配的 `causal` 筛选测试 |
| `canon.revisions` 输出 30 的顺延 | `nb-canon` 的讲述写入测试 |

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
cd ../neuro-book && bun test src/plugins/plot src/plugins/canon src/server
bun run test:vitest src/plugins/plot src/plugins/canon
bun run typecheck                      # 三段清零
bun scripts/perf/plot-scale.ts         # 简报、账本与检查的规模
cd ../.. && bun run test:affected && bun run governance:check && bun run docs:check
```

e2e 收口跑一次：`plot-author canon-author canon-character canon-modules canon-layouts canon-tags canon-world-kinds lab-scenes`（`NB_E2E_WIDE`：t56、t58 换了剧情数据形状并删了故事编排页，确认两侧页面与 Lab 在新形状上照常）。t56 第 8c 段记下的原有失败按行号对照，不重跑；`plot-author` 失败时在 `a0196a8d0` 上对照。实施中改动后只重跑覆盖改动的文件与失败项。跑前看负载，不与别的大测试同时跑。

## 不做与风险

- 分支上没有剧情编排界面，直到 t59、t60（见“旧界面与旧概念”）。
- t55 审查记下的 4 条内核问题（同时组里撤销拍、组内因果算不算环、读写之间没有读依赖、例子措辞）不在本 Task 改内核；写入组合按 `plot.beats` 自己挡，撞到别的内核缺陷时停下记录。
- 写入组合没有界面调用方，形状到 t59、t60 可能要调；以 Spec 的命令与结果为准，不为界面预留参数。
