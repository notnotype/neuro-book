# 现状调查：nb-workflow、cosmos 接法与主应用的衔接点

2026-12-19，基于提交 `a64795c2d`。标“实测”的来自 [`probe.txt`](probe.txt)，其余从代码读出。路径省略 `packages/` 前缀。

## 1. nb-workflow 今天能做什么、缺什么

| 能力 | 现状 | 依据 |
|---|---|---|
| 持久化 | 引擎定好了端口，自带的只有内存实现。每完成一步就整份保存一次，带版本比较 | `nb-workflow/src/backend.ts`、`runner-run-store.ts` |
| 重启恢复 | 能恢复。做完的步骤不重跑；进程被杀时正在跑的那一步会重跑一次（实测 A：调用 2 次） | `runtime.ts` 的 `activity` |
| 谁来恢复 | 引擎不会自己恢复。重启后运行仍写着 `running`，要宿主认出它并调 `rerun` | 实测 A |
| 人工确认 | 有 `ask` 与 `resume`。等待时不占进程，可以跨重启（实测 C） | `runtime.ts` 的 `askActivity` |
| 回答的校验 | 没有。回答的形状不对时先记进账本再失败，之后每次重跑都失败，这次运行就废了（实测 E） | `runner.ts` 的 `resume` |
| 重来 | 没有专门的接口。在定义里写循环就能重来，旧稿留在账本里（实测 C） | — |
| 取消 | 等待中的立即取消；在跑的要等当前步骤返回（实测 I）。取消是终态，不能接着做 | `runner.ts` 的 `cancel` |
| 取消重启前留下的运行 | 缺陷：只记下“请求取消”，状态一直是 `running`，再调一次 `rerun` 才变成已取消（实测 B） | 同上 |
| 暂停 | 没有 | — |
| 失败重试 | 没有自动重试。失败后 `rerun` 只重跑失败的那步（实测 F）。失败只留一句文字，没有错误码 | `runner-execution.ts` 的 `reduceExecutionError` |
| 超时 | 有 `timeoutMs` 参数，但引擎不执行（实测 H：20 毫秒的时限跑了 217 毫秒仍算成功） | `workflow-activities.ts` |
| 并发 | 一次运行里的分支并发有上限；几次运行之间没有协调，同一次运行的两条控制命令同时到会直接抛错 | `runner.ts` 的 `withControl` |
| 成本上限 | 只有一个传进去就不变的 `budget` 值，引擎不计数、不拦 | `workflow-activities.ts` 的 `getBudget` |
| 大段内容 | 超过 64 KiB 要接大值存储。没接时，产出在步骤跑完以后才被拒：钱花了，结果丢了（实测 G） | `values.ts` |
| 应用升级 | 运行绑定定义的内容标识。升级改了定义，等确认的运行就打不开：`WorkflowDefinitionNotFoundError`（实测 D） | `definitions.ts` |
| 内存 | 读过的运行一直留在内存里，没有释放的接口；保存失败过的运行要重启进程才能再用 | `runner-run-store.ts` 的 `records`、`persistencePoisoned` |
| 内置的步骤执行器 | 注释写明只供测试：每一步的结果都缓存在内存、从不清理 | `activities.ts` 的 `MemoryActivityExecutor` |

`packages/nb-workflow/PROJECT-STATUS.md` 说主应用已经在用它，这指的是旧应用。新应用没有引用它。

## 2. cosmos 的接法

`cosmos/src/plugins/workflows/` 一共约 460 行，加一个 76 行的辅助文件 `cosmos/src/shared/workflow-jobs.ts`。

**能照搬**

- `backend/sqlite-stores.ts` 的 SQLite 后端：通过了引擎自带的全部合同用例，含版本比较、身份字段不可改、重启后恢复信号与定时器。
- 插件外形：一个服务端入口，交出运行器与一份远程合同。

**不适用**

| cosmos 的做法 | 为什么不能照搬 |
|---|---|
| 启动时什么也不恢复，全目录没有 `rerun` 或 `resume` 的调用 | 它的工作流都只有一步、几秒做完，丢了下次定时再跑；我们的要等作者几小时到几天 |
| 没有一条带人工确认的工作流 | 这次的重点正是确认 |
| 用只供测试的内存执行器 | 结果留在内存里不清理，也不管重试、超时与费用 |
| 没接大值存储，却声明支持大值 | 一章正文容易超过 64 KiB |
| 定义的内容标识写死成 `<名字>-v1` | 改了代码、标识不变时，旧运行按新代码重放，会走岔 |
| 运行记录只增不减 | 作者的草稿会一直攒着 |
| 表结构没有版本号 | 以后改表没有依据 |
| 远程方法只有列出与取消，没有界面在用 | 我们要有确认、重来、停下与接着做 |

## 3. 主应用的衔接点

**进程。** 模型服务、会话服务与后台任务清单只在服务端进程；设定、剧情与作品文件的服务在每本书自己的项目进程。项目进程在最后一个使用者离开约 5 分钟后退出（`neuro-book/src/server/config.ts:58`）。这几份远程合同都允许服务端调用：`nbook.canon/world`、`nbook.plot/beats`、`nbook.plot/world`、`nbook.files/project`。服务端插件先取作品的租约再调，现成的例子是 `neuro-book/src/plugins/canon/backend/agent-core.ts:66`。

**设定。** `editEntries` 一次最多 50 项操作，新建条目时能同时给简介、字段组与主文字，整批是一次修订。写入带请求 id，重发同一请求不会写两遍；能预览，能整次还原（`nb-canon/src/service/service.ts:1423`、`:1477`、`:1669`）。写入者可以写成 `{kind: "task", name}`。

**大纲。** 没有单独的“大纲”文件。现有模型是“拍”：一件发生的事，分“设想”与“定了”，排在哪一章靠细纲讲述（`nb-canon/src/core/schema.ts` 的 `StoryChangeSchema`、`TellingSchema`）。作者在“章节编排”和“因果网”里看到、改的就是它们。新拍可以写“排在某拍之后”，先后由内核算。

**稿件。** 建章走剧情插件的 `createChapter`，它没有请求 id，重发会多建一章（`neuro-book/src/plugins/plot/backend/binder.ts:421`）。写正文走作品文件服务的 `write`，带基线，正文被别人改过时拒绝。章节没有历史版本：`nb-history` 没接进主应用。

**写手的上下文。** `nbook.plot/world` 的 `brief` 已经能由程序拼出一章的写作材料：本章计划、在场的人、秘密、称谓、涉及条目的样子。只缺“拿它去生成正文”这一步。

**不开会话直接调模型。** 已有先例：剧情检查经模型端口发请求，用强制工具调用取回结构化答案（`neuro-book/src/plugins/plot/backend/server.ts:49-83`）。这类调用不受 Agent 的费用上限管（`nb-harness/src/kit/guards/cost-guard.ts`）。

**后台任务清单。** 别的服务端插件可以作为提供方交出行，行有“等你处理”的状态，能停止、能点开（[`workbench.background-tasks`](../../../../../../docs/specs/workbench/background-tasks.md)）。每次启动由提供方重新交出，所以清单自己不存也没关系。

**对话里的卡片。** 内置插件能给自己的工具画卡片，卡片里可以有按钮（先例 `neuro-book/src/plugins/canon/web/tool-cards.ts`）。

**通知。** 只有网页一侧能发，服务端没有入口。

**工具审批。** 等审批时应用重启，这次调用按“没有批准”收口，不会接着等（`nb-harness/src/kernel/run/recover.ts`）。所以跨天的确认不能做成工具审批。

**三档协助程度。** 设置 `nbook.onboarding/aiAssist` 今天只管一件事：新作品里助手浮窗是展开、收成胶囊还是不显示（`neuro-book/src/plugins/workbench/web/plugin.ts:280`）。

## 4. 已有的相关决定

- 2026-11-23 开发者：写手、检查、记账是程序跑的后台任务，不带工具；写手第一版只按细纲写（[工具地图](../../../../w00039-novel-writing-plugins/tasks/t20-agent-tools/tool-map.md)）。当时“写手任务先不考虑”，w00070 的目标重新启用了它。
- 2026-11-26 开发者：记账管线等工作流的接入口做好再做（[w00039](../../../../w00039-novel-writing-plugins/README.md)）。
- 2026-11-18 起：主对话在服务端重启后不自动接着跑，等用户点继续（[`bots.main-conversation`](../../../../../../docs/specs/bots/main-conversation.md)）。
- [w00032 t24](../../../../w00032-agent-integration/tasks/t24-workflow-integration/README.md)（工作流与 Agent 的对接）搁置中。它问的是“工作流里开 Agent 会话时提问交给谁”。本方案不开会话，所以不碰这个问题。
