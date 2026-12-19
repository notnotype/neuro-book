# API 速查

完整类型定义以发布的 `dist/index.d.ts` 为准。这里列常用入口。

## Runner

```text
new WorkflowRunner(ports?, env?, options?)
  .start(definition, args, options?)  -> Promise<RunView>
  .begin(definition, args, options?)  -> { runId, done }
  .resume(runId, answers)             -> Promise<RunView>
  .rerun(runId)                       -> Promise<RunView>
  .cancel(runId)                      -> Promise<RunView>
  .signal(runId, reference, value, options?) -> Promise<RunView>
  .release(runId)                     -> void
  .view(runId) / .loadView(runId)
  .list() / .listStored()
```

- `cancel`：等待中的、以及上个进程留在 `running` 的运行，当场变成 `cancelled`；
  正在执行的先留下请求，等当前步骤返回再收尾。后者要求 Backend 声明 `processRestart`。
- `release`：把不在执行的运行移出内存，下次用到时从 Backend 重读，效果等同于进程重启。
  正在执行或处理控制命令时抛错。存盘失败过的运行要先 `release` 才能再用。
- `view` 与 `list` 只看内存里的运行，`loadView` 与 `listStored` 包括存着的。

options 包括 backend、activities、definitions、values、signals、timers、
children、events、clock、random、defaultConcurrency、maxConcurrency、
inlineValueLimitBytes。

## Workflow 上下文

Core（`WorkflowContext`）：

```text
callAction / query / now / random / isCancelled / getBudget
checkpoint / emit / waitForSignal / sleep / startChildWorkflow
map / all / ask / log / progress / chart
```

Agent（`AgentWorkflowContext`）额外提供：

```text
agents.create / acquire / invoke / profile
sessions.open
workspace.read
caller
```

## 定义

```ts
type WorkflowDefinition = {
    key: string;
    version?: string;
    manifestHash?: string;
    requires?: BackendRequirements;
    phases?: { key: string; title: string }[];
    run: (workflow, args) => Promise<result>;
};
```

`key` 和 `version` 合起来是定义身份，manifestHash 绑定具体实现。重放时
定义必须和账本记录的一致。

## 常用类型

```text
RunView / WorkflowRunState / ActivityRecord / ActivityIdentity
WorkflowValue / ValueRef / AskSpec / PendingAsk / PendingWait
BackendCapabilities / BackendRequirements
WorkflowEventEnvelope / RunStatus
```

`AskSpec.ref` 是定义给提问取的名字。引擎不检查回答的形状，坏回答一旦 `resume` 就进账本、
重跑也救不回来；宿主按 `ref` 找到 schema，校验通过再 `resume`。它算进提问的身份，
等待期间改了它，回答作废、重新等一次。

`RunView.errorCode` 是让运行失败的那个错误自带的字符串 `code`，没有就不给。程序按它区分失败，
`error` 只是给人看的诊断。再次执行时两者都清掉。

## SQLite 存储：`@notnotype/nb-workflow/bun-sqlite`

只在 Bun 里用；主入口不引用它。库由宿主打开、设 PRAGMA、关闭，几个 store 传同一个连接。
几个进程共用一个库时要设 `busy_timeout`，否则撞锁立即报存盘失败。

```text
new SqliteWorkflowBackend(db, { clock? })
  .listRunSummaries()  -> 列表用的摘要：没有输入、账本、日志与提问的说明
  .deleteRun(runId)    -> 连同定时器、信号与没人再引用的大值；先 release
  .sweepValues()       -> 清掉没人引用的大值，宿主可以在启动时调一次
new SqliteValueStore(db, { clock? })   和 Backend 放在同一个库里才会被清理
new SqliteTimerStore(db)
  .listDueTimers(now)  -> 到点的定时器，宿主逐个 rerun
new SqliteSignalStore(db)
```

- 大值存入后一分钟内不清理：另一个运行可能刚存了同一份内容、还没记进账本。
  刚写完就删除的运行，它的大值留到下一次 `deleteRun` 或 `sweepValues`。
- 表结构版本记在自己的 `workflow_schema` 表里，不占宿主的 `user_version`。
  没有版本表的旧库直接补齐；版本比认识的新时抛 `WorkflowSchemaVersionError`，不改文件。

## 错误类型

```text
WorkflowPersistenceError    持久化失败，不是业务失败
WorkflowBackendConflictError 版本号冲突
WorkflowBackendCapabilityError 能力不足
WorkflowDefinitionConflictError / NotFoundError
ActivityDefinitionNotFoundError / ExecutionConflictError
SignalConflictError / TimerConflictError / ChildWorkflowConflictError
NonJsonValueError
WorkflowSchemaVersionError  只从 bun-sqlite 子路径导出
```

除注明的以外都从顶层导出，可以用 instanceof 区分基础设施错误和业务失败。

## 教学演示

```bash
bun run demo:guide
```
