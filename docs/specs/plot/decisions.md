---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: plot.decisions
owners:
  - plot 插件
---

# 剧情：决策的守卫与检查、章的写作指示

## 目标与非目标

作者定下的“为什么这样写”与给写手的约束，要在写作时被遵守、写完后被检查；每章的写作要求要进写手的上下文。决策本身（状态、作者来源、挂的对象）由内核存（[`canon.model`](../canon/model.md) 输出 31 到 33）；作者界面里待定决策与已定约束的列表与拍板交互见 [`plot.author-ui`](author-ui.md)（planned）。本能力定义剧情插件在它上面加的守卫、决策的检查、“涉及本章的决策”，以及章的写作指示怎样被读进来、怎样检查。

不承诺：

- 写作指示的文件、版本与并发：随项目布局与写作流程另行定义；本能力只消费“章的写作指示快照”（输入）。
- 文字约束的自动判定：由窄问题问（[`plot.checks`](checks.md)）。
- 写正文前的拦截与“照写”的交互：由写作任务另行定义；本能力给出拦截所需的视图（输出 6）。

## 术语与参与者

- **守卫**：挂在已定决策上的标注，由程序检查：地址守卫（某个地址在章的范围里不准取某些值）、读者守卫（某章之前读者对某个知识点不得到某个程度）。
- **涉及本章的决策**：挂的对象与本章涉及的条目（[`canon.model`](../canon/model.md) 输出 20；planned：按在本章有讲述的拍算，同那一条）相交、挂在本章上，或范围包含本章的决策。
- **章的写作指示快照**：某一章的写作指示在某个版本上的内容。

## 输入与前置条件

| 登记 | 内容 |
|---|---|
| 标注种类 `nbook.plot.guard.address`（版本 1），挂在决策上 | `{at: 地址, notIn: 值的列表, from?: 章, to?: 章, lines?: 世界线 id 的列表}`，`refs` 是 `at.entry`（条目）与 `lines[]`（`kind: line`，世界线）；`lines` 没给时是所有存在的线 |
| 标注种类 `nbook.plot.guard.reader`（版本 1），挂在决策上 | `{point: 知识点, atMost: "unaware" | "suspects", until: 章}`：`until` 这一章之前（不含），读者对这个知识点的程度不超过 `atMost`；`refs` 是 `point`（`targets` 为“知识点”） |

本能力登记的诊断（都是版本 1，`label` 用表里的名字）：

| 诊断 | 名字 | 级别 | 稳定键 |
|---|---|---|---|
| `nbook.plot.decision.addressGuardViolated` | 违反了地址守卫 | `pending` | `objects`：[决策, 让它违反的那条变更（范围开头就违反时没有这一项）]；`line`；`detail`（这条守卫载荷的规范 JSON 的 SHA-256） |
| `nbook.plot.decision.readerGuardViolated` | 违反了读者守卫 | `pending` | `objects`：[决策]；`telling`（第一处让它超过的讲述）；`detail`（同左） |
| `nbook.plot.decision.constraintViolated` | 违反了已定的约束 | `pending` | `objects`：[决策]；`range`（那一章） |
| `nbook.plot.decision.decidedInText` | 写死了未定的事 | `pending` | `objects`：[决策]；`range`（那一章） |
| `nbook.plot.decision.overdue` | 到期没定 | `pending` | `objects`：[决策] |
| `nbook.plot.decision.dangling` | 悬空 | `hint` | `objects`：[决策] |
| `nbook.plot.instruction.povAbsent` | 视角人物不在场 | `hint` | `objects`：[视角人物]；`range`（那一章） |
| `nbook.plot.instruction.flashbackMismatch` | 补叙的安放对不上（planned：补叙的那一拍对不上） | `hint` | `range`（那一章） |
| `nbook.plot.instruction.repeated` | 写作指示反复出现 | `hint` | `range`（第一章到最后一章） |

**章的写作指示快照**（宿主给出；字段都可选）：`{chapter, version, readerChange, pov, povMode: "first" | "limited" | "omniscient", timeMode: "follow" | {parallel: 章} | {flashback: 安放}, tone, opening, ending, avoid: 文字的列表, other}`，分别是读完这一章读者该有什么变化、视角人物（条目引用；planned：与剧情插件的视角对象是两样，不并进去，没写时简报的缺省见 [`plot.brief`](brief.md) 的“视角人物”）、视角方式、章的时间方式（承接、与某章同时、补叙某处安放的事；planned：`timeMode` 的补叙改为 `{flashback: 剧情变更 id}`，补叙某一拍之前的事）、语气、开场、结尾、不写的、其他。

快照经远程合同 `nbook.plot/instructions` 进出，调用方含浏览器：`put` 按章替换整份，带 `base`（表的数据版本）时对不上回 `instructions-conflict`；`get` 给出一章的快照（没有为 null）与当时的数据版本，要改其中几项的调用方先 `get`、改了那几项再带着这个版本 `put`，别的项原样带回；`current` 只给数据版本。读不出存储时 `get` 回 `storage-unavailable`，不说成没有。

## 输出与可观察行为

1. **只查已定的。** 守卫与约束只对状态为已定的决策检查；待定、被取代、放弃的不查。
2. **地址守卫**（诊断 `nbook.plot.decision.addressGuardViolated`，级别 `pending`）：在守卫的 `lines` 里的每一条线上、各按那条线的视图（[`canon.worldlines`](../canon/worldlines.md)），在守卫的章的范围里（没给的端不限），从范围开头的值起、到范围里每一条套上的剧情变更之后，地址的值在 `notIn` 里就违反；每条线各自报。实际模式与按计划模式各算一份，按计划模式的结果在计划模式的待处理里。值不完整时不判，记“无法检查”。
3. **读者守卫**（诊断 `nbook.plot.decision.readerGuardViolated`，级别 `pending`）：`until` 之前的每个讲述位置上，读者的程度（[`plot.knowledge`](knowledge.md) 输出 6）超过 `atMost` 就违反；第一处让它超过的讲述记在键里；读者守卫不分线。试读报出的“提前泄底”附上相关的读者守卫（[`plot.checks`](checks.md)）。
4. **约束与未定的事**（诊断 `nbook.plot.decision.constraintViolated`、`nbook.plot.decision.decidedInText`，级别 `pending`）：由窄问题的写作指示层报出（[`plot.checks`](checks.md) 输出 5）：涉及本章、已定决策的文字约束被正文违反；涉及本章、待定决策的事被正文写死了。
5. **到期没定与悬空**：
   - `nbook.plot.decision.overdue`（级别 `pending`）：待定的决策 `due` 是第 N 章，活页夹里最新一章不早于第 N 章；
   - `nbook.plot.decision.dangling`（级别 `hint`）：已定的决策挂的对象全部是已删除的条目、已撤销的剧情变更、被取代或放弃的决策、不存在的对象或不在章序里的章。
6. **开写前的视图。** 给出写第 N 章之前要作者看的：`due` 不晚于第 N 章的待定决策、涉及第 N 章的 `nbook.plot.goal.premiseChanged`（[`plot.goals`](goals.md)）与本章计划（planned：读作 [`plot.brief`](brief.md) 的本章计划里的拍）会触发的地址守卫违反（按计划模式）。拦不拦、作者选“照写”怎么记，由写作任务定。
7. **涉及本章的决策。** 读取视图：第 N 章涉及的决策，已定的在前、按挂的对象排；每条带结论、理由（没给时“作者没说理由”）、约束与守卫。泄底、穿帮、违反写作指示的诊断，都附上挂在同一个知识点、条目或本章上的决策。
8. **写作指示的检查**（级别 `hint`）：
   - `nbook.plot.instruction.povAbsent`：指示的视角人物在本章没有任何一条剧情变更里在场（本章没有变更、或有没记参与者的变更时无从判断，不报）（planned：“本章的剧情变更”是在本章有正文或细纲讲述的拍）；
   - `nbook.plot.instruction.flashbackMismatch`：时间方式是补叙某处安放，而安放在本章或在本章讲述的剧情变更不在那处安放附近（不在同一章、也不在前史里它的前后）；（planned：改为“时间方式是补叙某一拍 X，而本章的补叙讲述（[`canon.model`](../canon/model.md) 输出 43）所讲的拍里，没有一拍是 X、与 X 同属一场戏或与 X 同时；X 不存在或没有先后时也报”）
   - `nbook.plot.instruction.repeated`：同一句“不写的”或“其他”连续出现在 3 章以上的快照里，建议升成决策。
9. **剧情线上的写作指示。**（planned：删除；剧情线降为标签，剧情变更不再有 `lines`，挂在种类为“剧情线”的条目上的决策按“涉及本章的决策”的一般规则算）挂在剧情线条目上的已定决策，对这条剧情线上有剧情变更的每一章都算“涉及本章的决策”。
10. **快照的版本。** 简报与窄问题记下它们用的写作指示快照的版本（[`plot.brief`](brief.md)）；快照变了以后，用旧版本做的检查结果随输入摘要过期，按过期处理（`nbook.plot.check.stale`，[`plot.checks`](checks.md)）。

## 状态与转换

- 守卫是决策上的标注，随决策的状态生效与失效（输出 1）；检查与视图在读取时算出。

## 副作用与数据

- 守卫存在决策的标注里；写作指示快照不存进世界。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `nbook.plot.decision.addressGuardViolated`、`nbook.plot.decision.readerGuardViolated` | 待处理：违反了已定决策的守卫 | 改记录或正文；或作者带来源改、重新打开这条决策 |
| `nbook.plot.decision.constraintViolated`、`nbook.plot.decision.decidedInText` | 待处理：正文违反了文字约束、写死了未定的事 | 改正文，或请作者定 |
| `nbook.plot.decision.overdue` | 待处理：到期没定 | 请作者定，或改到期章 |
| `nbook.plot.decision.dangling`、`nbook.plot.instruction.*` | 提示 | 看提示 |

## 边界与兼容

- 公开接口：两种守卫标注的声明、写作指示快照的输入形状、诊断的 id 与键、视图的结果形状。
- 插件停用时，守卫照常存在决策上、只读，检查不可用；决策本身照常可用（内核）。

## 验收与 Smoke

1. **地址守卫。** 已定决策“第 30 章之前星瑕的身份不暴露”带地址守卫：`{at: 星瑕.身份.公开, notIn: [true], to: 第 30 章}`。第 18 章一条计划把它设成真：按计划模式的待处理里有一条违反，实际模式里没有；记账写成已写变更以后，实际模式里也有。（planned：“一条计划”读作第 18 章细纲讲到的、定了没记账的一拍，“记账写成已写变更”读作记账以后同一拍已记账）
2. **读者守卫。** 已定决策带读者守卫：`{point: 管家是凶手, atMost: suspects, until: 第 20 章}`。第 12 章一处 `explicit` 揭示：违反，键指向那处讲述；改成 `hint` 后消失。
3. **到期没定。** 待定决策“哥哥的秘密在哪一章揭开”到期第 15 章：活页夹到第 15 章时进待处理，开写第 15 章的视图里有它。
4. **写作指示。** 第 6 章指示的视角人物是星瑾，本章的剧情变更里她都不在场：提示 `nbook.plot.instruction.povAbsent`。

Smoke：不适用——由剧情插件的包测试覆盖。

## 实现合同

- **公开入口**：插件 `nbook.plot`（描述符 `nbook/plugins/plot/plugin`；项目入口 `plotProjectPlugin`；服务端入口 `plotServerPlugin`）；声明在 `nbook/plugins/plot/shared/declarations`；写作指示快照的合同 `plotInstructionsContract`（`nbook.plot/instructions`）；`plotWorldContract` 的 `decisionsFor`、`beforeWriting`。
- **owner 与依赖方向**：决策本身由 canon 内核存；插件持有守卫标注的检查、涉及本章的决策、开写前的视图与写作指示的检查，读时算。写作指示快照由项目入口落盘（插件的项目记录），不进世界。 依赖 `@notnotype/nb-canon/schema`；内核不依赖本插件。
- **关键不变量**：
  - 地址守卫在每条线上各按那条线的视图判，实际与按计划各算一份（输出 2）：[`guards.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/guards.test.ts)“回溯线上才违反：子线的视图里有、主线的视图里没有；守卫没写 lines 时每条线各按自己的视图”。
  - 守卫只看读取位置为止（输出 2、3）：[`guards.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/guards.test.ts)“读较早的位置不报还没写到的违反：地址守卫（第 18 章的违反，读第 10 章末尾不报）、读者守卫（第 12 章的揭示，读第 5 章末尾不报）”。
  - 读者守卫的键指向第一处超过的讲述，`until` 当章不算（输出 3）：[`guards.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/guards.test.ts)“`until` 之前读者对知识点超过 atMost 就违反，键指向第一处超过的讲述；改成暗示（atMost 是 suspects）后消失；until 当章不算”。
  - 到期没定按读取位置所在章判（输出 5）：[`decisions.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/decisions.test.ts)“待定的决策到期章不晚于读取位置所在章：报；读到到期章之前不报；定下来以后不报”。
  - 穿帮、泄底、违反写作指示附上挂在同一处的决策（输出 7）：[`run.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/checks/run.test.ts)“决策 输出 7：穿帮附上挂在这个知识点、这个人或本章上的决策；挂在别处的不附”。

## 证据

- 批准依据：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 11 节；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）；开发者 2026-11-04 定决策与章级写作指示五条。开发者 2026-11-06 批准晋升为 `implemented`。
- 实现入口：[`decisions.ts`](../../../packages/neuro-book/src/plugins/plot/core/decisions.ts)、[`guards.ts`](../../../packages/neuro-book/src/plugins/plot/core/guards.ts)、[`before-writing.ts`](../../../packages/neuro-book/src/plugins/plot/core/before-writing.ts)、[`instruction-checks.ts`](../../../packages/neuro-book/src/plugins/plot/core/instruction-checks.ts)、[`store.ts`](../../../packages/neuro-book/src/plugins/plot/backend/store.ts)
- 合同测试：[`decisions.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/decisions.test.ts)（真实 `World` 与只读视图）、[`guards.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/guards.test.ts)、[`instruction-checks.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/instruction-checks.test.ts)、[`store.test.ts`](../../../packages/neuro-book/src/plugins/plot/backend/store.test.ts)（真实存储服务）、[`plot.test.ts`](../../../packages/neuro-book/src/plugins/plot/plot.test.ts)
- Smoke：不适用——由剧情插件的包测试覆盖。
