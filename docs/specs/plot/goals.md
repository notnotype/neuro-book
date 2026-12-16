---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: plot.goals
owners:
  - plot 插件
---

# 剧情：角色的目标与态度

## 目标与非目标

作者要知道主要角色此刻想要什么、谁和谁的目标冲突、目标基于的事变了没有，以及一个人对另一个人（或物、组织）的态度怎样随剧情变。本能力定义目标条目、人物身上按对象的态度、弧光的组成，以及“前提变了”“停滞”“缺一步”的检查。

不承诺：

- 角色按自己的目标自主行动（模拟、推演）。
- 自动发现目标之间的冲突；行为与动机符不符不自动查（作者点了才由窄问题问，[`plot.checks`](checks.md)）。
- 次要角色的目标：只给作者选定的主要角色建。

## 术语与参与者

- **目标**：种类为“目标”的条目，带 `nbook.plot.goal`，在条目树里挂在持有者下面（planned：在 `canon.entry-kinds` 登记 `hiddenInTree: true`，默认条目树里不显示，统一经人物页“目标”分页与目标表管理）。**隐秘的目标**另建一个知识点（种类“知识点”，挂在持有者下面，命题写“某某想要……”），目标的 `隐秘` 指向它；这个目标条目的名字、`为什么` 与别的内容都算这个知识点的内容：谁能看到、写手能不能看到，都按这个知识点的保密档与知情算（[`plot.knowledge`](knowledge.md) 输出 9、[`plot.brief`](brief.md) 输出 4）。持有者对它有一行推出的 `knows`（不存，显式的行优先，同 [`plot.knowledge`](knowledge.md) 输出 3）。
- **态度**：原人物身上 `att.态度` 列表的一行（planned：开发期破坏性切换，删除 `nbook.plot.attitude`，合入 [`canon.author-ui`](../canon/author-ui.md) 输出 58 的 `nbook.canon.rel` 命名空间 `rel.关系` 列表的子字段 `态度`、`起因`、`称呼`，仍以对象为键、对象可指向任意条目，不提供旧 `att` 日志自动迁移）。
- **弧光**：几条计划加一条剧情线；不另建对象。（planned：几拍（多半是定了、没写的）加一个标签，[`plot.beats`](beats.md)；不另建对象）

## 输入与前置条件

| 登记 | 内容 |
|---|---|
| Component `nbook.plot.goal`，命名空间 `goal` | `状态`（enum：`active` 进行、`blocked` 受挫、`achieved` 达成、`abandoned` 放弃）；`轻重`（enum：`major`、`minor`）；`层次`（enum：`want` 想要、`need` 需要）；`为什么`（语义档 text）；`基于`（以引用为键的列表，`targets` 为“知识点”）；`冲突`（以引用为键的列表，`targets` 为“目标”）；`后继`（ref，`targets` 为“目标”）；`隐秘`（ref，`targets` 为“知识点”，可选：隐秘的目标指向说它的那个知识点） |
| Component `nbook.plot.attitude`，命名空间 `att`（planned：删除，子字段合入 `nbook.canon.rel` 的 `rel.关系` 列表） | `态度`：以引用为键的列表（对象可以是任何条目）；元素的子字段 `态度`（语义档 text，写成能演出来的样子）、`起因`（ref，`targets` 为“知识点”）、`称呼`（text：持有者怎么称呼这个对象，称谓表用它，[`plot.brief`](brief.md) 输出 7） |

本能力登记的诊断（都是版本 1，`label` 用表里的名字）：

| 诊断 | 名字 | 级别 | 稳定键 |
|---|---|---|---|
| `nbook.plot.goal.premiseChanged` | 前提变了 | `pending` | `objects`：[目标, 知识点, 让知情变了的那条变更]；`line` |
| `nbook.plot.goal.stalled` | 停滞 | `hint` | `objects`：[目标]；`line` |
| `nbook.plot.goal.skippedStep` | 缺一步 | `hint` | `objects`：[目标]；`line` |

## 输出与可观察行为

1. **按安放折叠。**（planned：按先后折叠，读取位置先换算成先后上的点，[`canon.model`](../canon/model.md) 输出 44）目标与态度和别的状态一样按安放折叠（[`canon.model`](../canon/model.md) 输出 5）；某人在某个位置上的目标 = 挂在他下面、在这个位置上已出场、状态为进行或受挫的目标。
2. **冲突是对称的读取。** 读一个目标的冲突时，列出它 `冲突` 里的目标，加上 `冲突` 里有它的别的目标；存下来的只有写下的那一边。
3. **前提变了**（诊断 `nbook.plot.goal.premiseChanged`，级别 `pending`）：目标 G 的持有者 H 在某条变更里，对 G 的 `基于` 里某个知识点的有效知情（[`plot.knowledge`](knowledge.md) 输出 3）变了：`程度` 或 `他以为的` 不同了（`怎么知道`、`谁告诉的`、`备注` 的变化不算）；而这条变更本身与之后都没有剧情变更的补丁改过 G 的 `goal` 命名空间里的字段。同一对目标与知识点只看最后一次变化。G 之后被改过，诊断消失。按世界线视图算。
4. **只提示的检查**（级别 `hint`）：
   - `nbook.plot.goal.stalled`：状态为进行的目标，从最后一次被改（没有被改过时从出场）到读取位置所在的章超过 30 章（缺省值，用样本书量过以后再定）；
   - `nbook.plot.goal.skippedStep`：目标从进行直接变成达成，中间没有一条涉及它的剧情变更（`involves` 或补丁地址里没有它）。
5. **目标表。** 读取视图：某个位置上每个主要角色的目标（状态、轻重、层次、为什么、基于、冲突）、每个人的态度表（对象、态度、起因；planned：改读 `rel.关系` 子字段），可以按持有者、状态筛。
6. **目标动过与主要角色（作者用）**（planned）。“动过”只算改到目标 `goal` 命名空间、在读取位置与模式下真正计入且补丁套上的剧情变更（已兑现、被取代、失效的计划不算；planned：改为“只算这个模式的成员，[`canon.model`](../canon/model.md) 输出 40”；只改名字、正文或别的 Component 不算）；一个目标在读取位置上给出最近一次动过的章（没有时为空）与没动过的章数（从最近一次动过、没有时从出场，到读取位置所在的章），输出 4 的停滞用同一个算法。已知的近似（读取视图只给实际模式的套用结论）：按计划模式读时，计入的计划套不上也算动过；只在按计划模式下才套得上的已写变更不算。（planned：“计划”读作定了、没记账的拍，“已写变更”读作已记账的拍；“动过的章”取那条变更在讲述主序上讲到的章，暗线拍取读取位置换算时它落进的那一章）主要角色：读取位置上持有进行或受挫目标、在作者用的人群里（[`plot.knowledge`](knowledge.md) 输出 13）的人或组织（只持有达成、放弃目标的不算；输出 5 的目标表持有者口径不变）。作者用的目标表按主要角色分组，可以按持有者筛、选是否列出达成与放弃的；人物页经附加分页“目标”按人读、写他的目标（各状态），态度合入“关系”分页，态度的语义档未归纳时写明“还没归纳”（只那几行，见 [`canon.components`](../canon/components.md) 输出 20）。

## 状态与转换

- 目标的状态只由剧情变更的补丁改变；检查与目标表在读取时算出。

## 副作用与数据

- 目标条目与态度存在世界里；检查与目标表不存。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `nbook.plot.goal.premiseChanged` | 待处理：目标基于的事变了，目标还没跟着改 | 改目标的状态或为什么，或标“有意为之” |
| `nbook.plot.goal.stalled`、`nbook.plot.goal.skippedStep` | 提示 | 看提示 |

## 边界与兼容

- 公开接口：两个 Component 的声明、诊断的 id 与键、目标表的结果形状。
- 插件停用时，目标与态度照常存着、只读，检查不可用。

## 验收与 Smoke

1. **前提变了。** 星瑾的目标“查出哥哥在瞒什么”基于知识点“哥哥最近总是晚归”。第 12 章星瑾得知真相（她对“哥哥能回溯”从 `unaware` 到 `knows`；目标也基于这个知识点）：之后没有改这个目标的变更，第 12 章末尾有一条 `nbook.plot.goal.premiseChanged`；第 13 章把目标改成达成，诊断消失。
2. **态度。** 星瑾对哥哥的态度第 1 章“不接话、不看他，但会夹他做的菜”，第 5 章一句事件：第 5 章末尾的态度是归纳后的那句（或“未归纳”的写法），起因是知识点“哥哥瞒着她”。
3. **冲突。** 哥哥的目标“不让妹妹卷进来”的冲突里写了星瑾的目标：读星瑾的目标，冲突里也有哥哥的。

Smoke：不适用——由剧情插件的包测试覆盖。

## 实现合同

- **公开入口**：插件 `nbook.plot`（描述符 `nbook/plugins/plot/plugin`；项目入口 `plotProjectPlugin`；服务端入口 `plotServerPlugin`）；声明在 `nbook/plugins/plot/shared/declarations`；远程合同 `plotWorldContract` 的 `goals`、`conflicts`。
- **owner 与依赖方向**：`core/` 下是只读 `CanonReadView` 上的纯函数，读时算、不存；项目入口持有句柄与诊断的登记。依赖 `@notnotype/nb-canon/schema` 与 `canonProjectKey`；内核不依赖本插件，声明经贡献点交给内核。 被简报依赖。
- **关键不变量**：
  - 某人在一个位置上的目标：挂在他下面、已出场、进行或受挫（输出 1）：[`goals.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goals.test.ts)“挂在他下面、已出场、状态为进行或受挫的；出场之前不算，改成达成以后不算，别人的不算”。
  - 冲突是对称的读取，两边都只列已出场的目标（输出 2）：[`goals.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goals.test.ts)“哥哥的目标写了星瑾的：读星瑾的目标，冲突里也有哥哥的；两边都写了的只列一次；还没出场的目标两边都不列”。
  - 前提变了只看读取位置为止的改动（输出 3）：[`goal-checks.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goal-checks.test.ts)“读第 35 章末尾时，第 40 章才写的改动不能让该报的停滞和前提变了消失”。
  - 缺一步只在进行直接变达成、中间没有涉及它的变更时报（输出 4）：[`goal-checks.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goal-checks.test.ts)“目标从进行直接变成达成、中间没有别的涉及它的变更：报；中间有一条涉及它的变更不报；同一条变更先后改两次不报”。

## 证据

- 批准依据：作者视角的世界引擎：剧情侧（第一版）（`docs/proposals/world-engine-plot-side.md`）第四部分第 10 节；ADR 0041（`docs/adr/0041-world-engine-kernel-mechanisms-plot-plugin-semantics.md`）；开发者 2026-11-04 定角色目标“先这样，没问题”（态度做成按对象的列表）。开发者 2026-11-06 批准晋升为 `implemented`。
- 实现入口：[`goals.ts`](../../../packages/neuro-book/src/plugins/plot/core/goals.ts)、[`goal-checks.ts`](../../../packages/neuro-book/src/plugins/plot/core/goal-checks.ts)、[`plugin.ts`](../../../packages/neuro-book/src/plugins/plot/backend/plugin.ts)
- 合同测试：[`goals.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goals.test.ts)（真实 `World` 与只读视图）、[`goal-checks.test.ts`](../../../packages/neuro-book/src/plugins/plot/core/goal-checks.test.ts)、[`plot.test.ts`](../../../packages/neuro-book/src/plugins/plot/plot.test.ts)
- Smoke：不适用——由剧情插件的包测试覆盖。
