# @notnotype/nb-harness

NeuroBook 的 Agent harness：一台由会话日志驱动的状态机，Profile 与插件都是扩展（[提案](../../docs/proposals/agent-harness-event-model.md)、[ADR 0035](../../docs/adr/0035-harness-log-driven-kernel.md)）。按 Profile 与扩展装出会话、渲染交给模型的请求、跑带工具的循环，并把一切写进可以恢复的会话日志。模型目录、认证与请求经 [OMP](https://www.npmjs.com/package/@oh-my-pi/pi-ai)（`@oh-my-pi/*`）。

行为合同见 [`harness.runtime`](../../docs/specs/harness/runtime.md)、[`harness.session`](../../docs/specs/harness/session.md)、[`harness.models`](../../docs/specs/harness/models.md)；OMP 能力的调研见 [docs/omp-capabilities.md](docs/omp-capabilities.md)。

- `@notnotype/nb-harness/kernel`：会话运行时（建会话、发指令、订阅、关闭）。
- `@notnotype/nb-harness/kernel/contracts`：公开类型、码表与定义用的构造函数（`defineExtension`、`defineContract`、`defineProfile`、`slice`、`conv`、`ext`），不拖实现。
- `@notnotype/nb-harness/kernel/testing`：宿主测试用的脚本化模型与会话（`createTestModel`、`createTestSession`）。
- `@notnotype/nb-harness/prompt`：提示词模板的节点与 JSX 运行时（`jsxImportSource: "@notnotype/nb-harness/prompt"`），以及模板之外拼同样标签时用的属性转义 `escapeAttribute`。
- `@notnotype/nb-harness`（根入口）：宿主侧的模型与目录，不含会话运行时。`defineModel`、`resolveModel`、`listProviders` 得到可请求的模型；`listCatalog`、`discoverModels`、`providerKeyReady`、`suggestFromCatalog`、`clampEffort` 等给宿主画选模型的界面；`onProcessInterrupt`、`onProcessTermination` 登记进程收到中断与终止信号时的收尾；`REDACTED_KEY` 是遮盖密钥用的固定文字。合同见 [`harness/models.md`](../../docs/specs/harness/models.md) 的“宿主侧的模型与目录（根入口）”。
- `@notnotype/nb-harness/models`、`@notnotype/nb-harness/process-guard`：应用模型服务用的目录视图、在线目录与凭据库；让宿主保住自己的进程级处理。

## 宿主套件

把内核装成一个产品时用的通用件，与具体应用无关：应用专有的地址、说明文字、提示词、扩展 id、原因串与诊断消息都由宿主传入，套件不给缺省值。宿主要给的文件访问接口见 [`harness/host-kit.md`](../../docs/specs/harness/host-kit.md)；各块的行为见 `docs/specs/agent/` 下对应的 Spec。

| 子路径 | 内容 |
| --- | --- |
| `./kit/shapes` | 审批规则的 schema、工具交给审批的判定对象、写入预览的形状 |
| `./kit/files` | 宿主实现的文件访问接口 `SessionFiles` 与会话布局 `SessionLayout`、失败码、文本解码 |
| `./kit/files/local` | `localFiles`：直接读写本机目录的参考实现，给没有自己文件服务的宿主与测试用 |
| `./kit/commands` | 把 shell 命令拆成可判定的简单命令（bash 方言） |
| `./kit/tools` | 读、写、编辑、搜索、shell、提问与表单这些内置工具的声明与实现，写入预览 |
| `./kit/approval` | 规则判定、审批钩子 `createApprovalHook`、审批模型 `modelReviewer`；审批者与转问由宿主给 |
| `./kit/compaction` | 三种压缩方法与压缩后的放回 |
| `./kit/guards` | 费用与循环两个运行守卫 |
| `./kit/sessions` | 会话句柄表（空闲关闭、停止）与标题生成 |
| `./kit/requests` | 模型请求记录器（尚未稳定）：`traceModelPort` 包住模型端口，记下每次请求的内容、结果、线上事实与原始请求体，列出、读、查找、清理；`./kit/requests/types` 是两端共用的形状 |
| `./kit/testing` | `sessionFilesContract`：宿主用它检查自己的 `SessionFiles` 实现 |

浏览器只能加载 `./kit/shapes` 与 `./kit/files`：这两条导入链只值导入 `typebox`，不拖进 OMP 与 Node 内置模块。提问工具的表单用 `@notnotype/nb-form` 的核心入口检查与校验，不依赖 nb-ui 与 vue；表单怎么画由宿主定。

## 安装

```bash
bun add @notnotype/nb-harness
```

只支持 Bun 运行：包里是 TypeScript 源码，不带编译产物（[ADR 0029](../../docs/adr/0029-workspace-packages-publish-source-to-npm.md)）。 OMP 的原生模块按平台安装。

## 许可证

AGPL-3.0-only，见 [LICENSE](LICENSE)。
