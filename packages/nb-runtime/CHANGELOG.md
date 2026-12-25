# 变更记录

`@notnotype/nb-runtime` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 新增

- `./application`：`ChildInstances` 多了 `stopIdle(key)`，不等宽限期满就结束没有使用者的那一代，等它真正退出后交回状态；还有使用者的不动。自己实现 `ChildInstances` 的代码（例如测试替身）要补上它。

## [0.5.1] - 2026-12-23

### 改动

- `./remote` 链路协议拒绝与路由诊断消息统一改为英文诊断文本。

## [0.5.0] - 2026-12-15

### 新增

- `./diagnostics`：`DiagnosticsService` 多了 `observe(observer, {replay?})`，登记本机观察者，返回幂等的撤销函数。每条被接受的记录同步交给观察者一份只含统计字段的 `DiagnosticObservation`（`sequence`、`time`、`level`、`event`、`origin`、可选的 `code`，不含消息、数据与错误对象，已冻结）；`replay: true` 时先把内存里还在的记录按同一形状补交一遍，补交与实时可能交到同一条，按 `sequence` 去重。观察者抛错、返回的 Promise reject 都只计数，不写诊断；记录途中又产生的记录不再交付；实例停止中或已关闭时不交付。新增类型 `DiagnosticObservation`、`DiagnosticObserver`、`DiagnosticObserveOptions`。
- `DiagnosticsStatus` 多了 `observerFailures`（观察者失败累计次数）与 `observerReentries`（因重入而没交付的记录累计条数）。自己构造 `DiagnosticsStatus`、实现 `DiagnosticsService` 的代码（例如测试替身）要补上这两个字段与 `observe`。
- `./plugin-manifest`：插件清单的 `repository` 字段。`PluginManifest.repository` 是 `string | null`，只收 https 地址（至多 `REPOSITORY_URL_LIMIT` 个字符，不带账号口令）；别的写法（`http:`、`git+https:`、`javascript:` 等）读成 `null`，清单照常有效。导出 `repositoryUrl(value)` 与 `REPOSITORY_URL_LIMIT`；生成清单的 `build` 多了可选的 `repository`，不合格的不写进清单。自己构造 `PluginManifest` 的代码要补 `repository`。
- `./lifecycle`：失败摘要 `FailureError` 多了可选的 `code`，保留原错误上合格的错误码（例如 `EBUSY`）。合格指 1 到 64 个 ASCII 字母、数字或 `.`、`_`、`:`、`-`，字母或数字开头，按这四个符号切开的每段至多 24 个字符；不合格或没有时不带这个键。
- `./remote`：服务端插件能列出此刻在线的实例（经 `instances()` 合同），不含链路已关的成员；交出的实例描述已冻结，插件改不动路由用的那一份。

### 改动

- `./diagnostics`：错误对象写进诊断记录时保留合格的 `code`（规则同上，凭据先脱敏），不合格的丢掉。以前序列化只留 `name`、`message` 与 `stack`。
- `./remote`：服务端插件发起的订阅，在目标成员的链路断开（窗口或项目子进程退出）时以 `target-gone` 结束，不再留下永不结束的订阅。
- `provideRemote` 的合同类型只从第一个参数推导：两份合同的方法与事件相同时可以共用一个实现，实现返回类型写的是哪份合同都不影响核对。TypeScript 7 下以前会因此报 `provider` 不符。

### 修复

- `./plugins`：贡献点要求 id 带插件前缀时，前缀不合的贡献不再算重复者：它挤不掉合法的那一条，合法的一条也不会因为它而被报 `duplicate-contribution`；前缀不合的那一条仍以前缀不合被拒。
