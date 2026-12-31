# NeuroBook 规范编程

`docs/specs/` 是 NeuroBook 产品、模块和组件规范的唯一落点。Spec 用受约束的自然语言写出现在或下一次实现必须成立的行为：人类不必阅读全部实现，Agent 也不能只凭一句需求猜测输入、状态、副作用或失败语义。本文件只放规则、成熟度、机检项与注册表；怎么写（定位能力、先列假设、写合同、补证据）与模板见 [`writing-specs`](../../.agents/skills/writing-specs/SKILL.md)。

每项功能只有一个当前真相源。本分支按 [NeuroBook v2：并排重建应用](../proposals/neuro-book-v2-rebuild.md) 重建应用：标为“实现迁移中”的 `implemented` Spec，实现仍在旧应用 `packages/neuro-book-legacy`，迁入新应用并重新通过验收后证据改指新代码；标为“内核已迁入 `packages/nb-runtime`”的，内核部分的实现与合同测试已改指新包，宿主部分与 smoke 仍在旧应用；旧应用的其它规范与 Reference 见[旧应用的规范与 Reference](#旧应用的规范与-reference只作参照)。Monorepo / Module 的唯一正文仍在 [docs/modules/monorepo-boundaries.md](https://github.com/notnotype/neuro-book/blob/master/docs/modules/monorepo-boundaries.md)，不得另建 `docs/specs/architecture/monorepo-boundaries.md`。

## 文档分工与寿命

| 文档 | 回答什么 | 寿命 |
|---|---|---|
| 提案 | 为什么做、有哪些备选、怎么取舍 | `accepted` 后正文冻结；之后的变化写进 Spec 或新的提案、ADR，原提案只在 frontmatter 记 `superseded-by` 或在决策记录追加一行（[提案规则](../proposals/README.md)） |
| ADR | 一个难以逆转的架构决定和它的理由 | 不改，只能被新的 ADR 取代（[ADR 规则](../adr/README.md)） |
| Spec | 现在或下一次实现必须成立的行为 | 行为变化时原地改；唯一的当前合同 |
| 计划（`plan.md`） | 这一次怎么做：内部设计、切片、验收映射、验证 | 实施中随事实修订；Task 完成后留作历程 |
| Work、Task README 与证据 | 切片怎么推进、做到哪了、证据在哪 | 随工作推进，完成后冻结 |
| 代码注释、模块头、包 `AGENTS.md` | 代码里看不出来的原因与约束、目录约定 | 随代码改 |
| 测试 | Spec 条目与场景的可执行版本 | 随 Spec 改 |
| Skill | 怎么写、怎么审、怎么做 | 随方法改进 |

同一件事只在一处写正文，其它地方链接。计划的验收映射写 Spec 编号，不复述内容；计划里的内部设计在完成后仍需要知道的，进代码注释或模块头，不回写 Spec。

## 两种成熟度，一个文件

每个可独立验收的能力只有一个稳定 Spec 文件，使用 `status` 表示成熟度：

| 状态 | 含义 | 权威边界 |
|---|---|---|
| `planned` | 已批准、尚无代码完整支持的目标合同 | 规定下一次实现必须达到的行为；不能用来宣称当前产品已有该能力 |
| `implemented` | 已由代码和验证证据支持的当前合同 | 规定当前产品行为；与代码或测试冲突时视为缺陷并停止猜测，核实后修正错误的一侧 |

不创建 `*-draft.md` 与 `*-current.md` 两份正文。能力实现后，原文件从 `planned` 原地晋升为 `implemented`。

- **已实现的 Spec 加新行为**：整块新能力另起一份 Spec；在已有能力上加几条行为时，新条目末尾标“（planned）”，实现并验证后去掉标记，不写 Task 编号。已实现的条目要被新合同取代、实现时去掉的，标“（planned：删除）”并写由哪条取代，实现后改成“（已删除）”、留号。标记的范围：标在条目标题后面的是整条，标在一句话后面的只有那一句，同一条里别的话是当前行为。去掉标记要这一句有测试的断言守着（断言能区分成立与否，只对上测试名、只靠自动等待的不算）。
- **已实现、待晋升**：`planned` 的 Spec 实现后照常写三条证据标签（见[实现合同与证据](#实现合同与证据)）；注册表“说明”列只写一句范围并加“待晋升”，不写实施历程。晋升为 `implemented` 不需要开发者批准（开发者 2026-11-17 定）：证据写全、逐条核对通过后由实施者自行晋升，并在交付说明里写明晋升了哪些。

提案的 `draft`、`reviewing` 表示方案尚未批准；Spec 的 `planned` 表示目标行为已经批准。未批准需求不能进入 `planned` Spec。

## 共同行为合同

所有 `kind: behavior` 的 Spec，无论成熟度，都用黑盒语言写下面九节。九个名称是固定二级标题，供机器稳定提取；不适用的写一行“无”，不改名或合并章节。

1. **目标与非目标**：解决什么问题，明确不承诺什么；已知限制也写在这里。
2. **术语与参与者**：只定义本 Spec 新引入或含义不同的词；共用的词链接[术语表](#术语表)或定义它的 Spec。
3. **输入与前置条件**：触发方式、数据形状、权限、有效范围与约束。
4. **输出与可观察行为**：编号条目，每条一个可判定的行为。
5. **状态与转换**：初始状态、事件、下一状态、幂等与并发语义，以及交互合同（见下节）。
6. **副作用与数据**：持久化、文件、事件、网络、缓存和清理责任。
7. **失败与恢复**：失败码、部分失败、重试、回滚和 fail-closed 边界。
8. **边界与兼容**：只写公开接口、版本与兼容、信任边界。owner 已在 frontmatter，依赖方向写在实现合同。
9. **验收与 Smoke**：只写跨多条规则的组合场景与特殊环境（多进程、多窗口、重启、真实浏览器）；单条规则由“输出”条目本身验收。最后一行写 Smoke 入口。

`planned` Spec 把实现当作黑盒，不指定类名、函数名、算法、目录布局、框架技巧或逐文件改法。它允许约束公开接口、持久化格式和必须维持的架构边界，因为这些本身就是外部合同。

## Spec 写什么、不写什么

**必须写：**

- 对外可观察的行为：输入、输出、状态与转换、失败码与恢复。
- **交互合同**：调用方能依赖的先后与寿命——什么时候可用、什么时候作废、谁先谁后、断线或重启后会怎样。写在“状态与转换”；跨两个能力的写在提供方的 Spec，使用方链接过去。
- 对外的格式与兼容：只写兼容所需的部分（例如“库格式版本 1，不认识的版本不改写”），不写表结构。
- 编号的条目与验收场景。

**不写：**

- 实现做法：去代码与注释。
- 取舍理由与备选：去提案与 ADR。
- 历程（“随 tNN 实现”、某日改写、审查结论）：去 Task 与 git。
- 证据叙述：证据只留固定几行。

**两条判据**，逐句检查：

1. 换一种实现、行为不变，这句话要不要改？要改，就不属于 Spec。
2. 这句话能写成测试或审查判据吗？不能，就删掉或改写到能。

## 编号

输出条目、失败码与验收场景都编号。编号稳定：只在末尾追加，删除时保留空号并写“（已删除）”。测试名引用编号（例如 `Spec storage.persistence 输出 4`、`场景 7`），中间插入会让测试名对不上。

## 实现合同与证据

`implemented` 的 behavior Spec 在“验收与 Smoke”与“证据”之间加“实现合同”短节，只写三样：

- 公开入口：包入口与公开符号，不列内部文件；
- owner 与依赖方向；
- 不超过五条维护者必须知道、且有测试锁定的内部不变量。

逐函数控制流、缓存键、内部诊断原因、文件清单与实施过程属于代码注释、模块头或 Task；难以逆转且需要解释原因的内部取舍进入 ADR。这样重构内部实现时，只要行为和关键不变量不变，Spec 无需跟随文件结构改写。

“证据”一节只留固定几行：

- `批准依据：` 提案、ADR 或开发者决定的链接；
- `implemented` 另有 `实现入口：`（源码）、`合同测试：`（测试文件）、`Smoke：`（可执行脚本或测试；确实没有时写“不适用——<理由>”）三行，各链接仓库里存在的文件。

## 术语表

运行时 Spec 共用的术语收在 [运行时术语表](runtime/glossary.md)（`kind: glossary`），每个词一两句并链接定义它的 Spec。各 Spec 只定义自己新引入的词；新词被第二份 Spec 用到时移入术语表。

## architecture 与 glossary

`architecture` 只写跨能力的归属规则：哪类数据或职责归哪个能力、能力之间的依赖方向与边界。与某一个 behavior Spec 重叠的内容并入那份 Spec，architecture 只链接过去。`architecture` 和 `glossary` 可使用与内容匹配的章节，但同样必须登记成熟度、稳定 capability 和 owner。

## 文件格式

文件名和目录使用英文 kebab-case。除 `README.md` 和 `AGENTS.md` 外，每个 Markdown Spec 都必须包含：

```yaml
---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: editor.html-mode
owners:
  - markdown-studio
---
```

- `kind`：`behavior`、`architecture` 或 `glossary`。
- `status`：只允许 `planned` 或 `implemented`。
- `capability`：仓库内唯一、稳定的点分标识；文件移动时不改变。
- `owners`：对行为与数据边界负责的一个或多个模块，必须使用 YAML 列表，不写临时执行人。

## 流水线

### 开发方式：规格驱动、验收先行

1. **探明**：拿不准的技术点先做小实验实测，结论进 Task 证据，不进 Spec。
2. **决定**：有长期取舍时写[提案](../proposals/README.md)，开发者接受后冻结。
3. **写合同**：按 [`writing-specs`](../../.agents/skills/writing-specs/SKILL.md) 更新 `planned` Spec。
4. **计划**：`plan.md` 写内部设计、切片与验收映射（Spec 编号 → 测试），见 [`implementation-planning`](../../.agents/skills/implementation-planning/SKILL.md)。
5. **验收先行**：每片先写这片对应条目的合同测试并看它失败，再实现到通过；交付前做变异检查。
6. **审查**：按 [`reviewing`](../../.agents/skills/reviewing/SKILL.md) 审查设计与实现。
7. **收口**：按固定标签写证据；全部有证据、逐条核对通过后自行晋升 `implemented`，不等开发者批准（开发者 2026-11-17 定）。

单元层面不要求严格的 TDD；测试覆盖 Spec 条目与失败方式（[测试写法](../testing/README.md#测试写法)）。界面类改动另由 Component Lab 场景验收。Work/Task 引用提案与 Spec，记录实现、验证和交接，不复制正文。

### Bug

- 代码偏离 `implemented` Spec：Spec 保持目标不变，Task 修复代码并验证回归。
- Spec 与代码、测试和稳定用户文档共同证明的当前行为不符：这是规范事实失真；Task 修正规范并记录依据。原 Spec 已被对外承诺或测试锁定时，请开发者确认，不能由实现者单方改写。
- 现有材料能推出唯一行为、但 Spec 没写：在 Task 内补齐合同。
- 存在两个以上合理的可观察结果，或涉及跨模块、数据所有权、公开接口、安全与兼容取舍：这是产品歧义，回到提案或开发者决策，不把诊断结论伪装成当前规范。

### Code-first 与重构

Code-first 只调整已授权 Task 内的修改顺序，不绕过开发者授权、Task 范围或提案门禁。紧急修复或既有未记录行为可以先修代码，但同一 Task 完成前必须补齐或更新 `implemented` Spec；修复中出现产品歧义时先采用现有合同可推出的 fail-closed 行为，无法推出则停止请求决策。纯内部重构若不改变可观察行为，只核对现有 Spec 仍成立并在 Task 中记录行为基线；行为章节发生变化时不再属于纯重构，必须按行为变化流程处理。

## 已实现规范

| 功能域 | 当前规范 | 说明 |
|---|---|---|
| Theme | [`theme/system.md`](theme/system.md) | 主题变量和消费规则 |
| UI 设计系统与组件规范 | [nb-ui 设计与组件规范](../../packages/nb-ui/docs/README.md) | 设计语言、组件开发与滚动槽位规范、主题指南 |
| Monorepo / Module | [Monorepo 边界](https://github.com/notnotype/neuro-book/blob/master/docs/modules/monorepo-boundaries.md) | 包布局、唯一文档真相源、包级继承与覆盖、依赖方向和 worktree 根边界 |
| 测试与验收 | [`../testing/README.md`](../testing/README.md) | 测试组织、临时根、验收和证据合同 |
| 贡献与交付 | [CONTRIBUTING](https://github.com/notnotype/neuro-book/blob/master/CONTRIBUTING.md) | Issue、开发、Git、PR 与维护者交付流程 |
| Component Lab | [`ui/component-lab.md`](ui/component-lab.md) | Source Dev-only 的确定性 fixture、组件导航、检视面板、响应式容器、偏好与 Product 排除；**实现迁移中** |
| Workbench 命令系统 | [`workbench/commands.md`](workbench/commands.md) | 命令登记、`when` 求值、执行管线、暴露策略与审计；**实现迁移中** |
| Workbench 快速打开 | [`workbench/quick-open.md`](workbench/quick-open.md) | 命令搜索与行号跳转两种模式、会话 MRU、浮层键盘与焦点交接；**实现迁移中** |
| 运行时术语表 | [`runtime/glossary.md`](runtime/glossary.md) | 运行时 Spec 共用的术语，含义以出处 Spec 为准 |
| 资源生命周期 | [`runtime/lifecycle.md`](runtime/lifecycle.md) | 作用域、资源 owner、操作接纳与取消、终止、关闭尝试与显式恢复；**内核已迁入 `packages/nb-runtime`，宿主与 smoke 迁移中** |
| 显式服务装配 | [`runtime/services.md`](runtime/services.md) | 唯一提供者、依赖与寿命检查、并发初始化共享与失败稳定、调用方身份、按调用方门面与委托；**内核已迁入 `packages/nb-runtime`，宿主与 smoke 迁移中** |
| 插件描述与激活 | [`runtime/plugins.md`](runtime/plugins.md) | 描述目录、入口与代次、贡献事务、局部失败与普通关闭、按调用方提供项、委托与远程提供项，不含热卸载；**内核已迁入 `packages/nb-runtime`，宿主与 smoke 迁移中** |
| 环境适配与应用门禁 | [`runtime/application.md`](runtime/application.md) | 浏览器与后端环境适配、启动门禁、接纳、有界停止、实例身份、子实例与租约；**内核已迁入 `packages/nb-runtime`，宿主与 smoke 迁移中** |
| 运行时诊断 | [`runtime/diagnostics.md`](runtime/diagnostics.md) | 有界记录与查询、脱敏、早期缓冲补写、日志位置授予与冲突降级、关闭未完成与显式恢复；**组合 smoke 仍是旧应用的 `--services`** |
| 服务端宿主 | [`runtime/server-host.md`](runtime/server-host.md) | 内核拥有进程、启动与停止序列、停止来源汇合、退出码、开发模式重启与停止、内核 RPC 端口与项目子进程、HTTP 端口的 `Host` 与写请求来源核对；看门狗属 `runtime.stall-watchdog` |
| `nbook` 命令行 | [`runtime/cli.md`](runtime/cli.md) | 随应用发布的命令行：前台 `start`、已有实例时打开它、状态根缺省；离线的插件管理子命令。服务端的认领与停止属 `runtime.server-host`，安装语义属 `runtime.plugin-install` |
| 状态根数据的统一迁移 | [`runtime/state-migrations.md`](runtime/state-migrations.md) | 认领之后、启动序列之前按清单整理状态根；账本的形状与读取规则、先记 `running` 再记 `applied`；失败不启动（退出码 78）、账本里有不认识的迁移拒绝启动（79）；迁移要守的规则；迁移期间的停止与信号；0001：bot 目录从 `user/bots/` 搬到 `bots/`；0002：插件登记表 v1 升 v2；不启动服务端的 `nbook migrate --state` |
| 作品数据的统一迁移 | [`runtime/project-migrations.md`](runtime/project-migrations.md) | 作品目录里的迁移账本与清单、由数据判定要不要做、查看与预演不改盘、执行的次序与互斥、账本读不懂与装回旧版本；0001 是世界日志格式 2 换 3 |
| 插件包、安装来源与检查更新 | [`runtime/plugin-sources.md`](runtime/plugin-sources.md) | `nbooke pack` 的插件包与包说明；从插件包、GitHub Release 与 git 安装；来源记录、选版本、下载与镜像、解包规则；每天检查更新、固定与一键更新 |
| 插件市场客户端 | [`runtime/plugin-marketplace.md`](runtime/plugin-marketplace.md) | 市场索引格式、第三方市场与官方市场、索引签名、从市场安装与更新、封禁与下架、搜索 |
| 平台文件 | [`platform/files.md`](platform/files.md) | 受根约束的 I/O、授予隔离、watch 与锁、关闭门禁，不是业务文件树服务；**实现迁移中** |
| SQLite 机制 | [`platform/sqlite.md`](platform/sqlite.md) | 具名资源 owner、连接借用、单库事务、代次与关闭，不自动迁移；**实现迁移中** |
| Storage 插件记录 | [`storage/persistence.md`](storage/persistence.md) | `nbook.storage` 的记录定义、user 与 project 分区、读取分类、条件保存与订阅 |
| 配置 | [`settings/configuration.md`](settings/configuration.md) | 配置项声明（含给设置窗口用的字段）、默认值与用户层、项目层的合成、外部改文件即时生效、只写自己声明的项、用户编辑的写入路径、跨实例分发与就绪；密钥与本机层只定合同 |
| 设置窗口 | [`settings/settings-window.md`](settings/settings-window.md) | 分区贡献点 `settings.sections`（list）、`settings.pages`（page）与 page 的交付状态、通用控件、“用户 \| 本作品”两个标签、已修改与覆盖提示、层状态与写入失败、打开命令与窗口尺寸、给页面用的 `SettingsRow` 与 `SettingsPageList` |
| 模型服务 | [`models/service.md`](models/service.md) | `nbook.models`：服务商与模型的配置、凭据库与 `env:`、模型角色与解析、写入只经服务端、检测与发现、远程合同 |
| 模型服务的设置页 | [`models/settings-pages.md`](models/settings-pages.md) | “服务商与模型”“模型角色”两页：服务商列表与详情、连接与请求头、模型列表与检测、编辑与管理模型、删除确认、角色表 |
| 网络出口与代理 | [`network/egress.md`](network/egress.md) | `nbook.network` 与 nb-host 的网络出口：跟随系统、自定义、直连的选路，环境变量与各平台系统代理的读法，选不出路的失败，服务商自己的代理，“网络代理”页（测试代理、模型目录的现在更新） |
| Agent 的贡献点 | [`agent/contributions.md`](agent/contributions.md) | `nbook.agent` 的 `agent.extensions`、`agent.tools`、`agent.profiles`：声明形状、激活事件、工具集的合成、Profile 目录与用户级 Profile 的打包与重载、提供方停止的影响 |
| Agent 的会话服务 | [`agent/sessions.md`](agent/sessions.md) | 会话存放与句柄寿命、远程合同与失败码、帧的合并与补齐、大小上限、`startTask` 的幂等、停止的收口；交给后台任务清单的会话行（输出 30） |
| 外部 Agent 调用工具 | [`agent/external.md`](agent/external.md) | 终端里的外部 Agent 经 `nbook` 调用开放工具：外部会话的 id 与归属、远程合同 `nbook.agent/external` 的五个方法、调用号与调用标识、开放工具的判据、读写锁、大结果成产物、重发不重复写、设置 `externalCalls`、写入的审批与审批卡、失败码 |
| 外部 Agent 经 MCP 使用工具 | [`agent/mcp-server.md`](agent/mcp-server.md) | 应用端口上的 MCP 入口与 `nbook mcp` 转发，连接的身份与绑定、工具清单与结果在 MCP 里的样子、网页拦截、会话凭据的位置、设置页 |
| 外部对话（Codex 与 Antigravity） | [`agent/external-sessions.md`](agent/external-sessions.md) | 在 NeuroBook 里和本机的 Codex 或 Antigravity 对话：按引擎托管进程与会话、自己的记录与统一列表、停止与续聊、工具卡与审批的作用域、额度读取与出错的说法 |
| Agent 的运行保护 | [`agent/run-guards.md`](agent/run-guards.md) | `nbook.agent` 默认装上的扩展：费用告警与上限、重复工具调用的提醒与停止；重发次数与卡死超时的设置、设置分区 |
| Agent 的内置工具 | [`agent/builtin-tools.md`](agent/builtin-tools.md) | `nbook.agent` 交出的 `read`、`write`、`edit`（hashline 与 replace）、`grep`、`glob`、`shell`、`ask`：参数、输出、上限、失败码、全局地址、`shell` 的地址替换与全文、审批预览 |
| Agent 的对话界面 | [`agent/conversation.md`](agent/conversation.md) | 对话视图接新内核：工作台位置、会话面板、发送与运行控制、审批与提问向导、状态栏、新建会话先选 Profile 的次序 |
| Agent 对话视图 | [`ui/agent-conversation-view.md`](ui/agent-conversation-view.md) | `nb-agent-ui` 包：分轮与过程时间线、工具渲染、输入框、注册表扩展点、宿主注入的 Markdown 与编辑器；2026-10-22 从归档搬回 |
| Agent 模式 | [`agent/modes.md`](agent/modes.md) | `normal`、`discuss`、`plan`：闸门、提示、切换、退出计划的向导 |
| Agent 的权限规则 | [`agent/permissions.md`](agent/permissions.md) | 规则的三层与合并、判定流水线、判定对象（含设定工具的 `project`）、`bash` 方言与只读清单、本会话批准的规则 |
| Agent 的上下文压缩 | [`agent/compaction.md`](agent/compaction.md) | 三种压缩方法与缺省顺序、放回的内容、贡献点 `agent.compactionMethods` |
| Agent 的代码执行 | [`agent/eval.md`](agent/eval.md) | `nbook.agent.eval`：常驻 JS 内核、代码里调工具与全局对象、时限与重置、审批 |
| Agent 看懂并引导界面 | [`agent/page-agent.md`](agent/page-agent.md) | eval 对象 `ui`：选当前窗口、文字快照与引用、稳定名、界面目录、截图、高亮引导与等用户 |
| Agent 的内置 Profile | [`agent/builtin-profiles.md`](agent/builtin-profiles.md) | 主创与会话标题：工具、规则文件进开场与按需交出、标题和说明的生成时机与兜底 |
| Agent 的资源地址 | [`agent/resources.md`](agent/resources.md) | 单数地址的改写与分类、`sessions://`、`profiles://`、`temps://`、`docs://`、`skills://` 的内容与权限、按需建目录、临时目录的分区与启动清理 |
| Agent Skill | [`agent/skills.md`](agent/skills.md) | Skill 包与目录、无效的隔离、就绪与初始化（三个入口、锁、标记、后台任务）、认 `$` 标签与白名单、这一轮带上与压缩后放回、`skills://`、命令行、`$` 菜单与确认框、设置里的 Skill 页 |
| Profile 设置页 | [`agent/profile-settings.md`](agent/profile-settings.md) | 看和改 Profile：列表、模型与审批、工具绑定、用户级 Profile 的新建打开删除 |
| 表情包 | [`agent/stickers.md`](agent/stickers.md) | 表情包与清单、来源与目录、`:包/名字:` 写法（nb-markdown 内置方言，经宿主端口查表情）、`stickers://`、取图路由、Profile 白名单与提示词槽、设置里的表情包一节、设置里的表情包页（新建、编辑、导入导出） |
| 子代理 | [`agent/subagents.md`](agent/subagents.md) | `agent_spawn`、`agent_send`、`agent_answer`：派发检查与白名单、子会话的会话头与身份、等待与结果、审批与提问的去处、中止连带、上限、`tree` 远程 |
| 任务中心 | [`agent/jobs.md`](agent/jobs.md) | `wait`、`kill`、`jobs`：任务的登记、归属、寿命与全局上限，`shell` 的后台命令与输出文件，`jobs` 远程；交给后台任务清单的行（输出 20）与停不下来的 `stop-failed` |
| 模型请求记录 | [`agent/request-trace.md`](agent/request-trace.md) | 每次模型请求的记录：相同内容只存一份、按天保留、响应头与请求头的过滤、进程中断；编辑区的“模型请求”页：按会话与轮分组、常驻筛选、全文查找、消息大纲、和上一次比较、窄时切换；`#N`、按角色筛选、逐行差异等几项 planned |
| 菜单项 | [`workbench/menus.md`](workbench/menus.md) | 插件把命令放进别的插件拥有的菜单位置：菜单项的形状、显示与可用、排序与分隔、勾选、按后缀过滤与参数；四处位置（标题栏菜单、视图标题、资源管理器右键、编辑区标题） |
| 项目与项目实例 | [`runtime/projects.md`](runtime/projects.md) | 项目身份与登记表、项目子进程与进程间链路、宽限期与崩溃、客户端绑定、`projectsKey` 与租约、`{project}` 访问规则 |
| 主应用账号登录 | [`runtime/account-login.md`](runtime/account-login.md) | 可选、可跳过的官方站登录：公开客户端的授权码加 PKCE、回环回调、id_token 与用户信息验证、持久化会话与过期、退出撤销、跳过、账号状态远程合同与额度预留位 |
| 星河开书 | [`writing/book-opening.md`](writing/book-opening.md) | `nbook.book-opening`：书架上的全屏开书，题材星海、题名、世界、人物四幕与手填，手定不被盖掉，没有模型也走得通，最后一步经书架的新建流程落盘 |
| 把节拍对上正文 | [`writing/record.md`](writing/record.md) | `nbook.writing.record`：收下一稿后认出写到了哪几条节拍、写在哪一句，一次写入、一步能退；正文再改节拍跟着走；作者手写的章点“对上正文” |
| 应用首次引导 | [`onboarding/first-run.md`](onboarding/first-run.md) | 五步首次引导（外观与语言、可选登录、写作偏好、连接 AI、准备好了）：自动出现条件与记录、固定大小的框、桌面项与遥测告知的插槽、写作偏好对工作台的缺省、书架头像 |
| 书架页 | [`workbench/bookshelf.md`](workbench/bookshelf.md) | 没有项目时的首页：案头（统计、最近写到、看板娘）、卡片与列表、封面、新建与打开已有作品、修改信息与移出书架、新鲜度与刷新 |
| 工作台通知 | [`workbench/notifications.md`](workbench/notifications.md) | 提示的三个去处、本窗口的通知服务与右下角视口、常驻与时长、进度与动作、通知中心与铃铛 |
| 后台任务 | [`workbench/background-tasks.md`](workbench/background-tasks.md) | 插件服务端登记的长任务：句柄、取消与重试、发起方停止时中断、内存里的清单与上限、远程与推送，底部面板的“后台任务”视图、状态栏条目与结束时的通知；别的插件作提供方交出的行（输出 18–24）与按归属分组的视图（输出 26–28） |
| 公开状态 | [`state/public-state.md`](state/public-state.md) | 公开键的声明与校验、激活时绑定与停止时撤回、本实例内的同步读取与未就绪、响应式失效 |
| 插件状态 store | [`state/store.md`](state/store.md) | `defineStore` 的 setup 写法、只读视图与 action、持久化字段的已确认值与显示、保存队列、停止时的结算 |
| 主题皮肤 | [`theme/skins.md`](theme/skins.md) | 插件提供的整套外观：配色、字体、活动栏与场景图在各位置的裁切，主题列表与退回 |
| 主题编辑器 | [`theme/editor.md`](theme/editor.md) | 在界面里做主题：我的主题库、实时预览、推导配色、场景取景、对比度提示、导出为插件与导入 |
| 工作台布局 | [`ui/workbench-layout.md`](ui/workbench-layout.md) | 一棵树：骨架、面板与条、规范形、尺寸与放不下、内容层上的位移、落点规则与接受矩阵、活动栏、布局记录 |
| 可拖动排序的分组列表 | [`ui/sortable-list.md`](ui/sortable-list.md) | `nb-layout` 的 `useSortable` 与 `SortableList`：实时布局的拖动排序、跨组、空组落点、键盘与读屏、放下后等宿主写完 |
| 工作台与插件嵌套 grid | [`ui/nested-grid.md`](ui/nested-grid.md) | 二维原语、原子手势、共享测量与宿主、scope 仲裁与绝对指针跟随、按矩形摆放与 Tab 顺序 |
| 布局拖动 | [`ui/layout-drag.md`](ui/layout-drag.md) | `nb-layout` 的手势会话：起拖门槛、指针与键盘、取消、放下规则、边缘滚动、跨插件的落点登记，以及实时布局的编排与会话 |
| 共用树 | [`ui/virtual-tree.md`](ui/virtual-tree.md) | `nb-tree` 的 `VirtualTree`：虚拟窗口、焦点、按键交给宿主、拖动的目标与落点反馈、拖影、动画；资源管理器与设定树共用 |
| 工作台外壳 | [`ui/workbench-shell.md`](ui/workbench-shell.md) | 标题栏、状态栏与条目贡献点；无项目首页、卡片还是平铺、活动栏底部条目与页面浮层 |
| 工作台视图 | [`workbench/views.md`](workbench/views.md) | 视图贡献点、声明与实现、交付状态、加载门禁、三种失败与撤回、标题动作；输出 7（声明消失时清理布局项）随插件热插拔落地，标 `(planned)` |
| 文件资源管理器 | [`workbench/files-explorer.md`](workbench/files-explorer.md) | 三类文件夹呈现、浏览与基础操作、拖放、命令化、持久化、与编辑器的 dirty 结算；跨机器基础操作为已知限制 |
| 编辑器区 | [`workbench/editor.md`](workbench/editor.md) | 编辑组与标签、文档模型（保存、冲突、外部修改）、Markdown 与源码编辑器、资源管理器的 dirty 结算、编辑器与语言贡献点、选择顺序、字节标签、预览的打开方式 |
| Markdown 编辑命令与菜单 | [`workbench/markdown-editing.md`](workbench/markdown-editing.md) | 编辑命令与公开键、固定工具栏、选区菜单、斜杠菜单、块按钮与块菜单、正文右键、正文上方的属性面板与插件按属性名贡献的图标、显示名与类型、链接卡片、插图卡片与粘贴图片 |
| 正文标记 | [`workbench/prose-marks.md`](workbench/prose-marks.md) | 写正文时自动标出设定名词与引号里的对话、停在名字上的小卡片、标记的贡献点 `markdown.annotations`、随手开关与设置 |
| 稿纸上的 AI 改稿与续写 | [`workbench/inline-ai.md`](workbench/inline-ai.md) | 选区改写、续写与按拍起稿，正文里的草稿与逐字对照，协助程度三档，批注转入改写，写作助手已落盘改稿的撤回标记 |
| 图片查看器 | [`workbench/image-viewer.md`](workbench/image-viewer.md) | 图片的字节编辑器：适应与缩放、棋盘格底、尺寸与大小、随文件更新 |
| HTML 预览 | [`workbench/html-preview.md`](workbench/html-preview.md) | 沙箱里的预览编辑器：令牌限定的只读文件访问、相对引用、默认联网可关、随正文更新 |
| 工作区文件访问与操作 | [`workspace/files.md`](workspace/files.md) | 文件读写、目录与批量操作、无覆盖冲突、逐项失败与取消；跨机器访问与非 Linux 平台的排他改名验证为已知限制；按地址读取字节与预览的受限读取 |
| 资源寻址与文件服务 | [`workspace/resources.md`](workspace/resources.md) | `方案://路径` 寻址、`project://`/`user://` 两个真实目录型提供者的读写列出监视与订阅、写入来源与变更事件；方案注册与挂载方案、服务端文件服务、`projects://`、写入接口（读、暂存与提交、文件操作、操作分组、记账槽）；浏览器访问已注册方案、第三方注册标 `(planned)` |
| 文件夹类型与清单 | [`workspace/folder-kinds.md`](workspace/folder-kinds.md) | 普通、内容、活页夹三类文件夹，后缀识别、XML 清单、未列入与缺失处理、渲染贡献点 |
| Markdown 方言 | [`workspace/markdown-dialect.md`](workspace/markdown-dialect.md) | 作品 Markdown 的读写规则：CommonMark 与 GFM 之上的中文规则、项目方言、认不出的语法原样保留、以块为单位写回与读回校验 |
| Markdown 方言的贡献 | [`workspace/markdown-syntaxes.md`](workspace/markdown-syntaxes.md) | 方言的声明与实现两个贡献点、生效条件与冲突、视图在建立时取定语言、字数按声明 |
| Markdown 展示器 | [`ui/markdown-display.md`](ui/markdown-display.md) | `nb-markdown` 包：只读显示、与编辑器一致的方言外观、交互出口、流式更新与释放、长对话性能、宿主接口 |
| 写给 Agent 的编辑组件 | [`ui/prompt-editor.md`](ui/prompt-editor.md) | `nb-markdown` 包：Composer 的编辑组件与已发送消息的静态显示：文字写法、小块、触发菜单、粘贴分档、附件、输入历史 |
| 浏览器宿主 | [`runtime/browser-host.md`](runtime/browser-host.md) | 挂载前建立窗口运行实例、引导接口、RPC 首连与断线重连、多窗口隔离、项目绑定与可分离边界；按需激活、插件集合订阅与热插拔联动、鉴权与第三方浏览器入口标 `(planned)` |
| 桌面壳 | [`runtime/desktop-shell.md`](runtime/desktop-shell.md) | Windows 桌面版：桌面锁与开窗转交、连接服务端、窗口与导航、关闭前询问（壳一侧）、三态停止、异常、便携版的状态根 |
| 桌面版的更新 | [`runtime/desktop-update.md`](runtime/desktop-update.md) | 检查、只升不降、提示与下载、下次启动换上与安装级排他、便携版只提示 |
| 远程服务与 RPC 协议 | [`runtime/plugin-channel.md`](runtime/plugin-channel.md) | 跨实例的远程服务合同、内核路由、请求阶段与失败码、两层版本、订阅、按需激活与等待环、进程间链路 |
| 剧情图谱：内置问答 | [`story/qa.md`](story/qa.md) | 一问一个 Agent、查询工具、作答工具的校验与退回、`nbstory ask` 与问答记录、`nbstory config`、回归门槛 |
| 剧情图谱：导入原文并抽取 | [`story/ingest.md`](story/ingest.md) | TXT 切章、逐章抽取、随抽随看、停止与接着抽、追加新章、进度 |
| 剧情图谱：书库与查询 | [`story/queries.md`](story/queries.md) | 书库与导入、按阅读位置与视角的查询、接口合同与独立服务的 HTTP、数值对账、阅读状态 |
| 剧情图谱：查看器 | [`story/viewer.md`](story/viewer.md) | 网页查看器的外壳、阅读位置、各页、关系图与全书图、出处与地址、宽度三档、书架上的导入与抽取进度；输出 25 的点与名字互不重叠标 `(planned)` |
| 剧情图谱：命令行与 Skill | [`story/cli-skill.md`](story/cli-skill.md) | `nbstory` 命令与查询方法一一对应、`serve`、给外部 Agent 的 Skill |
| 界面文字 | [`ui/i18n.md`](ui/i18n.md) | 文字值的三种形态、翻译端口、回退链、参数约束；nb-ui 的纯数据层、缺省端口与最小实现，宿主引擎 |
| 世界引擎：Component 与字段声明 | [`canon/components.md`](canon/components.md) | Component 类型经 `canon.components` 登记、命名空间撞名、字段声明与 id、各种类的值与补丁、精确与语义两档、启用、实例的加去与实例字段、版本对不上与类型不在时只读；引用与以引用为键的列表、列表元素的语义档、标注种类经 `canon.marks` 登记 |
| 世界引擎：条目、剧情变更与状态 | [`canon/model.md`](canon/model.md) | 六种对象的形状、地址、位置与先后、某个位置上的状态、补丁的执行、套不上与不完整、语义档、核对点与嫌疑区间、计划进展、出场与删除、来历、待处理；讲述的发生点与失联、标注、参与者与在场、叙述、决策与作者来源、诊断经 `canon.diagnostics` 登记与作者的处理 |
| 世界引擎：修订、发布与还原 | [`canon/revisions.md`](canon/revisions.md) | 写入请求与修订、写入时校验、预览与带来的变化、版本冲突、就地改、记一笔、文字替换、补偿式还原与依赖、章序调整、改动记录、作者来源的校验 |
| 世界引擎：渲染与带值写法 | [`canon/rendering.md`](canon/rendering.md) | 主文字的写法与白名单、切块与按块解析、给作者的渲染、给 Agent 的带值写法与装饰、交回时去值（换成标签写法：planned） |
| 世界引擎：登记的标签 | [`canon/tags.md`](canon/tags.md) | 插件经 `canon.tags`、`canon.tag-views` 登记主文字里的展示标签：声明的形状与校验、撞名、描述模板与参数、世界交出登记表、内置的进度条与次数点 |
| 世界引擎：作品里的世界 | [`canon/project.md`](canon/project.md) | 分段的世界日志、打开与写一半的恢复、单写者与跨进程锁、世界服务的方法与事件、独占写入、归纳的补算与缓存、三百万字的速度要求、绑定线与位置上限的视图、正文变了的通知 |
| 世界引擎：旧格式世界的转换 | [`canon/conversion.md`](canon/conversion.md) | 作品迁移 0001（`nbook migrate`）：把 0.13 到 0.20 写的世界日志换成这一版的格式，备份、兑现链合并、先后与讲述换算、报告、核对后换上、中途失败与重跑 |
| 世界引擎：世界线 | [`canon/worldlines.md`](canon/worldlines.md) | 分叉与线的存在、每条线一份线性视图、越界、计划跨线、带过去的值、写入以后与从头重建一致、常驻与淘汰、章讲的线、改分叉的波及面与跨线的还原依赖 |
| 世界引擎：故事时间 | [`canon/time.md`](canon/time.md) | `nb-time` 的历法与模糊词表、时间说法、按线的约束网络、打架与局部降级、安放与时间对不上、回溯的时间下界、查询 |
| 世界引擎：作者界面（设定侧） | [`canon/author-ui.md`](canon/author-ui.md) | 条目树、条目页（位置与按计划、文字与数据分页、来历、情节）、数据分页的贡献点、就地改与记一笔、新建与删除、回执页、变更详情页、待处理与改动记录、状态栏计数、读取的新鲜度与失败的呈现 |
| 剧情：知识点与知情 | [`plot/knowledge.md`](plot/knowledge.md) | 知识点与保密分档、记在人物身上的知情、在场推出的知情与覆盖、回溯带过去的知情、传话链、读者的知情、经历、按视角过滤的只读视图 |
| 剧情：伏笔 | [`plot/foreshadowing.md`](plot/foreshadowing.md) | 伏笔条目与讲述上的节点、由节点算出的阶段、悬念连答案、计划的节点与兑现的继承、进待处理与只提示的检查、账本 |
| 剧情：角色的目标与态度 | [`plot/goals.md`](plot/goals.md) | 目标条目与按对象的态度、冲突的对称读取、前提变了、停滞与缺一步、目标表 |
| 剧情：决策的守卫与检查、章的写作指示 | [`plot/decisions.md`](plot/decisions.md) | 地址守卫与读者守卫、约束与未定的事、到期没定与悬空、开写前的视图、涉及本章的决策、写作指示快照与它的检查 |
| 剧情：故事时间轴、历法与世界线 | [`plot/timeline-worldlines-ui.md`](plot/timeline-worldlines-ui.md) | 按历法缩放的时间轴与六种时间状态、角色年龄、四类时间诊断与修正、改一拍的时间，历法、第 1 天与模糊词表的编辑和保存前的影响，底下的世界线、重来的一天几遍并排、被抹掉的那段、建与改分叉、换线与章讲哪条线 |
| 剧情：写完以后的检查 | [`plot/checks.md`](plot/checks.md) | 本章涉及的知识点、窄问题的各层与问法、固定的一次调用、试读与判一致、预算与优先、引文核对、检查记录与过期、成为待处理、账本视图、费用记录 |
| 剧情：粗纲拆成节拍 | [`plot/split.md`](plot/split.md) | 开始、停下与后台任务里的那次运行、给模型看什么、核对回话、再拆时谁不动、插在哪、一步撤回、单独去掉一处设定、底栏的几句话与各种没拆成 |
| 剧情：写手的上下文 | [`plot/brief.md`](plot/brief.md) | 上下文的组成与顺序、这一场的秘密与绝密、在场的人、场景条件、称谓表、伏笔与决策段、本章允许新增什么与自陈、体积预算与裁剪、回溯与补叙章、确定与记录、名字的关卡 |
| Harness 宿主套件 | [`harness/host-kit.md`](harness/host-kit.md) | 宿主给套件的按会话文件访问：地址改写与写入分类、本机读路径、带基线与取消的读写、列出与虚拟根、按工具调用绑定、宿主写全文；套件其余块的宿主无关条目以后补 |
| 网页工具 | [`web/tools.md`](web/tools.md) | `nbook.web` 的 `web_search`、`web_fetch`：DeepSeek 与 Tavily 的搜索与读取、一次几条查询、结果与结构值、截止与重试、内容标记、密钥文件与远程合同 |
| 网页工具的设置页 | [`web/settings-page.md`](web/settings-page.md) | 设置窗口“本领与联网”页的“上网查资料”：选用哪家，密钥的写入、清除与检测 |
| bot 与预设 | [`bots/bots.md`](bots/bots.md) | `nbook.bots`：预设贡献点与缺省预设、岗位 Profile（星璃岗位：系统块各节、书里的会话、bot 主对话的 fork、同 key 升版本）、首次启动建 bot、bot 记录与目录、远程服务；改名、换头像与设置里的“Bot”页（输出 10–19）；新建与删除 bot、置顶、预设头像路由（输出 20–26） |
| bot 的主对话 | [`bots/main-conversation.md`](bots/main-conversation.md) | 主对话的 id 与 `ensureMain`、持有与状态、Profile 解析不到、同 key 的 Profile 升版本不算换 Profile、归属的后果、打开耗时的指标、未读与看到 |
| bot 在消息视图里 | [`bots/view.md`](bots/view.md) | `nbook.bots` 当消息视图的归属插件：联系人、第二行、打开主对话、看到与未读计数；名字与头像跟着变（输出 6） |
| bot 的几场聊天与委托单 | [`bots/delegates.md`](bots/delegates.md) | 名单里联系人下面的三层（主聊天与副聊天、派出去的活、人设与记忆），盖在聊天上的委托单：清单、看一件、确认卡、停掉与追问；交办单实体、三类写作确认卡、撤回与 bot 设置页是 planned |
| bot 的人设与记忆 | [`bots/memory.md`](bots/memory.md) | `nbook.bots`：`bots://` 方案与写授权、单数地址 `bot://` 与自有根、frontmatter 常驻的快照与上限、超出时的提示、给岗位 Profile 读的读取导出、资源管理器与编辑器里看和改 |
| 官方站：运行与部署 | [`site/operations.md`](site/operations.md) | 进程入口的四个命令、环境变量配置、迁移先于服务、两个健康检查、相邻版本可互换、备份；部署侧的几条要求是 planned |
| 官方站：统计的写入 | [`site/telemetry-ingest.md`](site/telemetry-ingest.md) | 三个写入口的服务端行为、原始上报留 7 天、聚合、不留来源地址、限流 |
| 官方站：账号 | [`site/accounts.md`](site/accounts.md) | 凭注册码注册、密码登录、会话与失效、同意门槛、资料、会话列表与邀请码、限流、“问身份”端点、Google 与 GitHub 的登录、注册、关联与解绑；导入码的次数与注册页预填邀请码是 planned |
| 官方站：账号管理 | [`site/admin.md`](site/admin.md) | 管理员对账号的封禁、改角色、重置密码，注册码的发放与停用，审计记录 |
| 官方站：对外 OAuth 服务 | [`site/oauth-provider.md`](site/oauth-provider.md) | 可达端点的清单、客户端登记、授权码加 PKCE、授权确认、不透明访问令牌与用户信息 |
| 官方站：旧站数据导入 | [`site/legacy-import.md`](site/legacy-import.md) | 两个命令：预检与导入；账号与注册码逐项的去向、全有或全无、导入后的可登录性；GitHub 身份与邀请码不导入 |
| 官方站：统计看板 | [`site/telemetry-dashboard.md`](site/telemetry-dashboard.md) | 给管理员的只读查询：活跃数的算法、新增与留存、在线、分维度与小格子、错误码 |
| 本机统计 | [`stats/local.md`](stats/local.md) | 指标的声明与记数服务（耗时分布与里程碑待实现）、归日、字数与模型用量与错误码的来源、仪表盘与清除、从不联网 |
| 遥测：应用一侧 | [`telemetry/client.md`](telemetry/client.md) | 告知与再次告知、三个开关的层次、每天至多一份与重试、心跳、立即事件、查看将要发送的内容、清单变更、只有发行构建发 |
| 遥测：上报协议与收集清单 | [`telemetry/protocol.md`](telemetry/protocol.md) | 每日上报、在线心跳、立即事件的字段与取值，重发去重，清单按档的版本 |
| 反馈：收件协议 | [`feedback/protocol.md`](feedback/protocol.md) | 取问卷与交答卷两个地址、问卷与题型的格式、邀请条件、重发去重、问卷结束与收满；报告与反馈两个地址 |
| 反馈：应用里的问卷 | [`feedback/surveys.md`](feedback/surveys.md) | 自动与手动取清单、本机判断邀请谁、邀请的频率、作答与看将要发送的内容、确认即定下、重发与只交一次 |
| 官方站：反馈模块 | [`site/feedback.md`](site/feedback.md) | 出题、发布与关闭、汇总与逐份答卷、答卷在问卷结束后留 180 天、份数上限、不留来源地址；报告与反馈的收件、上限、不自动删除与后台两页 |
| 反馈：用户的反馈与 Agent 代写的草稿 | [`feedback/messages.md`](feedback/messages.md) | 帮助菜单的“发送反馈…”、反馈窗口、草稿的归属与版本、工具 `feedback_draft` 与卡片、确认即定下、不过期的重发与取消发送 |
| 反馈：Agent 报告遇到的问题 | [`feedback/issue-reports.md`](feedback/issue-reports.md) | 工具 `report_issue`、会话限额、只做一次的脱敏、本机记录、前提同问卷、询问一次与再问、自动上传与 7 天过期、常驻通知的先后 |
| 官方站：小说站（发布、导入与阅读） | [`site/novels.md`](site/novels.md) | OIDC BFF 登录与派生撤权复核、作品与封面管理、目录版本重排、草稿乐观并发与不可变修订回滚、`unlisted` 票据兑换、两步 `.txt`/`.md` 导入、方言发布净化、轻量 SEO/OG 与管理员下架审计 |
| 官方站：小说站评论与段评迁移 | [`site/novels-comments.md`](site/novels-comments.md) | 作品/章节/段落三类统一评论、两层扁平回复、发段评绑定修订、三态独立软删除与脱敏占位计数、改稿高置信迁移与歧义脱离兜底、回滚按原文本哈希重锚 |
| 官方站：插件市场 | [`site/market.md`](site/market.md) | 发布者名与仓库登记、来源钉住、拉取 Release 收录与自动检查、首发与来源变更的人工批准、撤下下架封禁、外链与副本两种下载模式、索引与签名文件、应急命令行 |
| 官方站：插件市场网页 | [`site/market-web.md`](site/market-web.md) | 公开浏览（精选、分类、搜索筛选、详情、作者主页与 `nbook://` 安装入口）、作者控制台、管理区（待批准、精选槽位板、封禁与处置）、会话六态与失败呈现、含点插件 id 的两段路径 |
| 扮演：实验版 | [`roleplay/trial.md`](roleplay/trial.md) | 先上线试用的一版：导入文字卡、开局与一回合、按触发词带设定、重来改写分叉、存档读档、整理成章或设定；没有自动记账与世界线 |
| 作品导出与格式扩展 | [`export/export.md`](export/export.md) | `nbook.export` 的 `export.formats` 开放格式扩展点、书稿顺序与批注私密便签零泄漏净化、内置 EPUB 3 / Markdown / TXT（单文件与分章 ZIP）、四处入口与动态导出对话框 |
| 扫榜情报：可扩展数据源、三模采集与整榜版本切片时序库 | [`radar/data-layer.md`](radar/data-layer.md) | 公开 SDK 子路径 `@notnotype/nb-plugin-sdk/radar` 与贡献点 `radar.sources`、逐榜 `RadarBoardDescriptor` 与声明式 `MetricDescriptor`（含周期重置与安全派生比率）、三模受控路由与动态 `0` 端口托管 Chrome CDP（配单站熔断与 `TaskProvider` 等待行）、无模型确定性定时直采、整榜版本切片 `BoardSlice` 原子发布与增量回收 SQLite 时序库 |
| 扫榜情报：一等章节正文、观测可见性、三级评论脱敏与 StyleLab 语料契约 | [`radar/content-comments-and-corpus.md`](radar/content-comments-and-corpus.md) | 付费残页前置拦截与 `author_ps_text` 作话物理剥离、零冗余偏移段落索引与抗改稿 `paraId`、五部位独立观测可见性与真零/平滑突刺信号、加固版入库级零 PII 脱敏、三层内容权限与真实 Git 忽略护栏、`nb-stylelab-corpus-v1` 全量段落四表幂等导出，以及 `nb-reader` / `nb-story` 安全桥接不变量 |
| 扫榜情报：确定性统计聚合引擎与 Agent / MCP 工具契约 | [`radar/analytics-and-tools.md`](radar/analytics-and-tools.md) | 双轨新书友好度（热度中位比与新锐席位渗透率）与诚实长篇集中提示、周期重置榜跨期防假暴跌与同书换样分离、二元组合词热度溢价与同龄章节可见互动对比，以及「五读三写」`operationKey` 幂等工具集、防整章外泄双限、内置 Skill 与 `/radar` 扩展命令 |
| 扫榜情报：融合采风看板、黄金三章对照与立项交接 | [`radar/dashboard-ui.md`](radar/dashboard-ui.md) | 四大 `< 1 MiB` 有界看板读合同与零静默联网护栏、「甲底 + 丙 + 乙」融合一尺一图布局与四项减法、合并涨跌迷你走势列与三档防挤压容器、七组边界降级态、个人盯盘池与历史日期回拨、2–4 本黄金三章并排对照及零竞品污染的立项开书与 `notes-private.json` 隔离交接 |
| 工作流宿主 | [`workflow/host.md`](workflow/host.md) | `nbook.workflow`：分步或流式流程的持久受理与瘦回执去重、`(project, concurrencyKey)` 互斥、串行调用预占与花费记账、UTF-8 有界流推送、按快照身份抢占选稿、未决写围栏与后台任务同步投影 |
| 全书多域查找与安全替换 | [`search/search.md`](search/search.md) | `nbook.search`：多域检索扩展点 `search.providers`、正文卷章阅读序/设定别名/剧情伏笔三域检索、可见散文跨度与宽容折叠、单段引号分段过滤、热力分布与断档直跳、设定别名联动豁免、逐章条件替换与讲述影响预检、按组撤回、居中双栏光学浮窗与侧边对照分屏页 |

## 待实现规范

以下已获批准但尚未实现的目标合同必须在代码切换前满足；实现和验证闭合后原地晋升为 `implemented`。

| 功能域 | 当前规范 | 说明 |
|---|---|---|
| 接上模型 | [`models/connect.md`](models/connect.md) | 还没有模型时在右边栏里接上一家：选一家、填密钥与“更多”、选模型、七种接不上的说法、拿密钥的资料与人民币估价；与新手引导共用的接入流程；待晋升 |
| Storage 架构边界 | [`storage/boundaries.md`](storage/boundaries.md) | Config、Storage、内存与领域数据的归属，插件与 grid 的消费边界 |
| 世界引擎：给 Agent 的设定工具 | [`canon/agent-tools.md`](canon/agent-tools.md) | `canon_lookup`、`canon_tree`、`canon_read`、`canon_write`：按会话的作品取租约调世界、名字与地址的解析、版本串与读取戳、写入者与请求 id、失败的回话；可选参数 `project`（写作品的短名读写别的书）：找不到书的回话、作品标注、审批对象；`canon_tags`、`changes`、`writeChanges`、剧情插件追加的方法、插件记录的读写与读取位置的“某一拍之前、之后”；整份 planned、不逐句标，已有实现的是四个工具、`canon` 对象的六个方法与 `project` 参数，`canon_tags` 与按剧情侧第二版写的几项还没有 |
| 插件清单、入口与服务依赖 | [`runtime/plugin-manifest.md`](runtime/plugin-manifest.md) | 清单格式、按入口声明的服务依赖、同一运行位置解析、受阻推导与启停顺序 |
| 端点收集与 API 文档 | [`runtime/api-docs.md`](runtime/api-docs.md) | 对外 HTTP 路由的收集、OpenAPI 生成与展示，不含远程服务合同 |
| 插件运行期启用与禁用 | [`runtime/plugin-hot-plug.md`](runtime/plugin-hot-plug.md) | 热插拔三档、引用账本与转发器、三步停止、在途调用结算 |
| 插件安装与升级 | [`runtime/plugin-install.md`](runtime/plugin-install.md) | 本地文件夹安装、卸载、重启生效的升级、兼容与安全模式；操作在下一次启动生效 |
| 插件代码的装载与回收 | [`runtime/plugin-code-loading.md`](runtime/plugin-code-loading.md) | 服务端装载与缓存回收、浏览器宿主模块表、纯度检查、插件文件端点 |
| 改动记账与撤回 | [`workspace/history.md`](workspace/history.md) | `nbook.history`：每本书的账本、按轮或按组撤回 AI 与批量操作的改动（支持超千章按组撤回与跳过冲突部分撤回）、三方合并与预检、撤回前结算编辑器文档 |
| 插件公开 API | [`runtime/plugin-api.md`](runtime/plugin-api.md) | 远程形态约束、激活上下文、错误码、worker 池、私有存储、配置与密钥 |
| 主线程卡死看门狗 | [`runtime/stall-watchdog.md`](runtime/stall-watchdog.md) | 卡死检测、报告、退出码 76、Manager 自动重启与桌面呈现、提示禁用与自动安全模式 |
| Component Lab 时间线回放 | [`ui/component-lab-timeline.md`](ui/component-lab-timeline.md) | fixture 声明时间线、虚拟时钟、可复现定位与播放控件 |
| Harness 会话 | [`harness/session.md`](harness/session.md) | 新内核的会话日志：会话目录与 JSONL、写入批、大块内容、锁、修复与校验、恢复、指令幂等、索引与 fork |
| Harness 扩展 | [`harness/extensions.md`](harness/extensions.md) | 新内核的扩展（骨架）：定义与装配、id 规则、片与归约、反应与写入批、`mount`、各入口读的状态、插件装卸 |
| Harness 视图 | [`harness/profile.md`](harness/profile.md) | 新内核由状态算请求：模板节点与文字拼法、缺省布局、轮的渲染与 `render`、纯函数提交与提交缓存、槽、请求校验、块的来源、开发检查 |
| Harness 运行 | [`harness/runtime.md`](harness/runtime.md) | 新内核的指令、运行循环与运行结果（逐步补齐）：输入缓冲区、受理批、followup、失败与中止的收口、位置章、帧、`waitRun` |
| Harness 模型端口 | [`harness/models.md`](harness/models.md) | 模型端口与 OMP 适配器：失败归类、密钥遮盖、相邻 user 合并、工具名换算、思考签名、用量与停止原因 |
| Schema 表单 | [`ui/forms.md`](ui/forms.md) | 按数据 schema 画表单：支持的写法与控件选择、受控值与缺失、校验与问题的显示、选项、条件显示、草稿与提交、展示态、列表编辑、自定义控件、Agent 策略、终端退回；nb-ui 表单控件的合同 |
| 剧情图谱：图的修订 | [`story/revisions.md`](story/revisions.md) | 确认或驳回候选身份、手动连两个对象、改对象种类、挪称呼；修订按书单独保存、套用后查询、不剧透、可撤销、重抽后按锚对应 |
| 图像提示词 | [`images/prompt.md`](images/prompt.md) | 项与数值权重、NovelAI 与 SD 两种读法、规范写法与原文的保留、随机项与图中文字、按空行切段、语法检查与一键改 |
| 图像配方 | [`images/recipes.md`](images/recipes.md) | 配方、预设、片段、风格组合四种文件；节与角色框；预设的引用加差异、更新与换预设；本书默认；我的预设库与官方预设；展开、内容快照与恢复；id 索引与重复 id |
| 剧情：作者界面（剧情侧） | [`plot/author-ui.md`](plot/author-ui.md) | 侧栏“剧情”、谁知道什么、伏笔账本、目标表，人物与秘密条目页的知道什么、目标与态度、经历、谁知道；按窗口在看的线读（第二批第一期）。待晋升 |
| 剧情：拍、一场戏、视角与标签 | [`plot/beats.md`](plot/beats.md) | 拍的样子、一场戏、视角与标签三种插件记录、拍与讲述上的标注、剧情插件写入的组合与拒收（接前因并调整、同时、合成与拿出、讲进与挪讲述、章与卷、视角的并进）、因果网的检查与插件不变量的检查 |
| 剧情：一章的细纲与作者注释 | [`plot/outline.md`](plot/outline.md) | 从节拍与设定现算的细纲：分场、每场每拍写什么、怎么接上一章；写在整章、一场、一拍上的注释与它的归处、没处挂；进写前简报与不能给写手的整条扣下。待晋升 |
| 剧情：两个标签共用的选中、撤销与编辑窗口 | [`plot/beat-editor.md`](plot/beat-editor.md) | 因果网图与章节编排共用的状态、选中与撤销栈，编辑一拍与编辑视角两个窗口、时间栏 |
| 剧情：因果网图 | [`plot/causal-net.md`](plot/causal-net.md) | 一条线里按先后排开的拍与前因线、一场戏的竖排块、引用节点、标尺、查找与侧栏、检查与修正、全书轨与落点、换线、画布上的编辑与拖动改先后、键盘与窄版、长书速度 |
| 剧情：章节编排 | [`plot/chapter-arrange.md`](plot/chapter-arrange.md) | 每章一列的讲述卡、写没写与补叙、分场、拖动讲进与挪讲述、因果浮条、侧栏的还没讲的拍与视角、多视角与视角线、按标签穿线、章与卷、章号条、长书速度 |
| 一个 bot 的几场聊天 | [`bots/chats.md`](bots/chats.md) | 主聊天与副聊天的身份、聊天记录、新开（中途被杀接着做）、收起、打开与空闲关闭、按索引数的未读与各自的“看到”、删除、bot 一层的合计、写记忆的授权、与删除 bot 的先后；待晋升 |
| 日程与周期任务 | [`bots/schedule.md`](bots/schedule.md) | `nbook.schedule`：条目与 cron（croner，夏令时规则）、三种排法与确认、到点发宿主消息、快照与幂等、目标忙时跳过、守卫停着不发、发送失败、错过与补发、日程抽屉 |
| 敏捷章节写作管线 | [`writing/pipeline.md`](writing/pipeline.md) | `nbook.writing`：5 大领域合同、默认单写手预览直出与有界 1–2 轮双尺局部精修、共同确定性硬门、邻段聚类逆序补丁与 `keepSpans` 核验、末版复核回滚、单一写者落稿、窄投影零出站私密便签与定稿后显式 `Write-After-Verify` |
| 工作流运行视图 | [`ui/workflow-view.md`](ui/workflow-view.md) | `@notnotype/nb-workflow-ui`：只认图快照的活态拓扑图、耗时时间线、节点检视器、胶囊与对话卡片，领域内容由宿主放进插槽；待晋升 |
| 扮演：导入酒馆卡 | [`roleplay/card-import.md`](roleplay/card-import.md) | 三种载体与上限、动态成分的识别、检查报告、内容的去处与“触发”模块、常驻放不下时的说明、导成一部新作品 |
| 扮演：一轮 | [`roleplay/rounds.md`](roleplay/rounds.md) | 开局、主持收到的设定与状态、按触发词带设定与上限、每轮自动记账与核对、新出现的人和物、看得见随时能改、说下一句才写进世界、花费 |
| 扮演：重来、存档与读档 | [`roleplay/saves.md`](roleplay/saves.md) | 重来最后一轮不动世界、走向的末尾与分叉、存档与读档、局的列表、对话不在本机时 |
| 扮演：整理成章 | [`roleplay/chapters.md`](roleplay/chapters.md) | 选几轮变成一章：原文版与改写版、先看草稿、确认后建章与讲述、失败与撤销 |
| 扮演：不可信文字的隔离 | [`roleplay/untrusted-text.md`](roleplay/untrusted-text.md) | 卡里的文字只是数据：导入不经模型不联网，主持只有一个只读工具、只看得到这一局，记账与改写写到哪由程序定，未成年人底线 |

## 旧应用的规范与 Reference（只作参照）

以下是旧应用 `packages/neuro-book-legacy` 时期的规范与 Reference，不是新应用的当前合同。功能迁回新应用时，按 [提案流程](../proposals/README.md) 重新确认后写入本目录。

| 功能域 | 参照 | 说明 |
|---|---|---|
| 基础术语 | [`../packages/neuro-book/docs/specs/foundation/terminology.md`](../../packages/neuro-book-legacy/docs/specs/foundation/terminology.md) | State Root、Cache Root、Workspace、Product、Agent 与安装等稳定领域语言 |
| Agent Runtime 与 Profile | [Reference: Agent](../../packages/neuro-book-legacy/assets/reference/agent/README.md) | Session、Profile、Workflow、Skill、Job、Project Workspace 与 Agent 协作协议 |
| 内容与 Project Workspace | [Reference: Content](../../packages/neuro-book-legacy/assets/reference/content/README.md) | 内容节点、正文、素材、检索、引用与 Workspace 术语 |
| World Engine | [Reference: World Engine](../../packages/neuro-book-legacy/assets/reference/world-engine/README.md) | 时间线、slice、subject、schema、calendar 与写作协作 |
| Plot | [Reference: Plot](../../packages/neuro-book-legacy/assets/reference/plot/README.md) | Story、Thread、Scene、Writer Brief、Agent 与前端合同 |
| Character | [模块需求](https://github.com/notnotype/neuro-book/blob/master/docs/modules/character/requirements.md) | 当前需求与界面字段；尚待补齐状态和失败语义 |
| 数据迁移 | [`../packages/neuro-book/docs/migrations/README.md`](../../packages/neuro-book-legacy/docs/migrations/README.md) | 有状态升级、备份和回滚入口 |
| 归档的 Spec | [`../archived/specs/`](../archived/README.md) | Agent、媒体、Agent 相关界面、模型角色选择等不在新应用壳子范围的 Spec |

## 完成条件

一次 Spec 改动在两组检查都通过后才算完成。

**机检**（`bun run docs:check`）：

- 失败：frontmatter 的取值、模板占位、behavior Spec 九个固定章节与实义内容、成熟度登记与 frontmatter 一致、capability 精确唯一、`implemented` 证据的「实现入口／合同测试／Smoke」三条标签行及链接类型、活跃文档的相对链接与锚点、受管组件文档缺失；提案与 ADR 的 frontmatter 规则见各自 README。
- 警告：Spec 正文（“证据”一节除外）出现 Task 引用（`tNN`、`wNNNNN`）；“证据”一节出现固定标签与批准依据之外的行；current Work/Task 快照的链接问题。警告默认只逐条列出未提交改动涉及的文件，其余合成一行计数（参数见 [测试规范](../testing/README.md#验证门禁)）。

**需人工核对**：

- 每项输入、输出、状态、副作用和失败语义之间没有冲突，与相邻 Spec 的术语和失败码一致；
- 每句话过得了两条判据，交互合同写在提供方；
- `planned` 没有泄漏实现步骤，且有真实批准依据；
- `implemented` 的代码、测试和 smoke 证据覆盖正文；
- owner 真实，没有两个近义 capability 重叠；
- Task 和 PR 链接具体 Spec，或明确说明行为合同未变。
