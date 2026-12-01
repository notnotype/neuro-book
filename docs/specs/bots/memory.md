---
schema: nbook.spec/v1
kind: behavior
status: planned
capability: bots.memory
owners:
  - nbook.bots
---

# bot 的人设与记忆

## 目标与非目标

每个 bot 的目录里有人设 `persona.md` 与记忆目录 `memory/`（[`bots.md`](bots.md) 输出 5）。`nbook.bots` 把 bot 目录登记成挂载方案 `bots://`，bot 的主对话里写成单数地址 `bot://`：主对话自己写记忆不问，改人设照审批模式问，别的会话只能读。人设，加上 `memory/` 里 frontmatter 标了常驻的文件，在主对话建立、每次压缩、`/reload` 与 `/clear` 时取一次快照，经开场放进提示词。用户在资源管理器里看得到 `bots://`，在编辑器里打开、修改人设与记忆。

不承诺：

- 日记；记忆分层（私有、组织、共享知识库）、做梦整理、写入长期记忆前检查来源；从预设重置记忆。
- 新的检索工具：不常驻的记忆由模型用现有的 `read`、`grep`、`glob` 在 `bot://` 里找。
- 快照不跟着文件即时变：对话中改了人设或常驻记忆（主对话自己、用户在编辑器里、`shell`），到下一次压缩、`/reload` 或 `/clear` 才进提示词。换 Profile 之后不重取（[`harness/extensions.md`](../harness/extensions.md) 输出 30）。
- bot 视图里没有单独的记忆查看；看与改都在资源管理器与编辑器里。
- 已知限制：
  - 写授权只在文件服务的入口按调用方判：Agent 的 `shell` 直接写磁盘不受它约束；子代理的结果文字回到主对话后，主对话照样能把它写进记忆。外部内容因此可能经主对话进常驻记忆，变成长期生效的指令；第一版靠写记忆的调用在对话流里可见、用户随时能在资源管理器里看。
  - bot 目录在用户资产根下（[`bots.md`](bots.md) 的“副作用与数据”），所以 `user://bots/<bot id>/…` 与 `bots://<bot id>/…` 是同一批文件。经 `user://` 读写照 `user://` 的规则，不经输出 2 的写授权与保护：任何 Agent 会话写都按询问算、`yolo` 下不问（[`agent/permissions.md`](../agent/permissions.md) 输出 7），主对话经它写 `memory/` 也要问，`.created.json` 也看得到、写得到。资源管理器里这批文件出现两次：用户资产根下的 `bots`，与 Agent 组的“Bot”根。状态根数据的统一迁移把 bot 目录搬出 `user://` 之后这个别名消失（见“证据”）。
  - 写授权认的是会话 id：会话库里有一个不归这个 bot、id 恰好是 `bot-<bot id>` 的会话（只能手工放进状态根，`nbook.bots` 对它报 `owner-mismatch`，[`main-conversation.md`](main-conversation.md) 输出 1）时，它也能写这个 bot 的人设与记忆。
  - 超出上限的提示只出在模型直接调用的写入工具的结果里；`shell` 与代码里调用的写入工具（`eval`）改了，不提示，下一次取快照时照样截断。
  - 这个版本之前建出的主对话，开场里没有人设与记忆，到下一次压缩、`/reload` 或 `/clear` 才有。

## 术语与参与者

- **bot 目录**：`bots://<bot id>/` 对应的真实目录 `<状态根>/user/bots/<bot id>/`（[`bots.md`](bots.md) 的“副作用与数据”）；同一批文件也是 `user://bots/<bot id>/`，见已知限制。
- **人设**：bot 目录里的 `persona.md`。
- **记忆文件**：bot 目录的 `memory/` 下（含子目录）扩展名为 `.md` 的文件。
- **常驻文件**：frontmatter 里 `alwaysLoad` 为 `true` 的记忆文件。
- **常驻部分**：人设的全文加上各常驻文件去掉 frontmatter 之后的正文。
- **快照**：某一刻读到的常驻部分，经开场（[`harness/extensions.md`](../harness/extensions.md) 输出 30）进提示词，存在会话日志里。
- **主对话**、**岗位 Profile**：见 [`main-conversation.md`](main-conversation.md)、[`bots.md`](bots.md)。
- **单数地址**、**自有目录**：见 [`agent/resources.md`](../agent/resources.md) 输出 22 与 [`agent/permissions.md`](../agent/permissions.md) 输出 26。

## 输入与前置条件

- bot 目录的布局（Agent 能写的只有前两项）：

  | 地址 | 是什么 |
  |---|---|
  | `bots://<bot id>/persona.md` | 人设 |
  | `bots://<bot id>/memory/` | 记忆目录，建 bot 时从预设的记忆种子复制（没有种子时是空的；缺省预设星璃没有种子，[`bots.md`](bots.md) 输出 2） |
  | `bots://<bot id>/avatar.<扩展名>`、`avatar-user.<扩展名>` | 头像（[`bots.md`](bots.md) 输出 9–12） |
  | `bots://<bot id>/.created.json` | 创建凭据，不露出（输出 2） |

- 常驻的写法：文件第一行是 `---`，到下一个单独成行的 `---` 之间是 YAML 映射，其中 `alwaysLoad: true`（布尔值）。开头的 BOM 与 CRLF 都认。`alwaysLoad` 不是布尔真值（字符串 `"true"`、`yes`、没写）的不常驻。

  ```markdown
  ---
  alwaysLoad: true
  ---
  # 关于我的契约者
  ```

- 上限：

  | 项 | 值 |
  |---|---|
  | 常驻部分合计 | 32 KiB（UTF-8 字节；frontmatter、地址与说明文字不算） |
  | 找常驻文件时看的目录项 | 至多 1,000 个（文件与目录都算） |

- 依赖：`nbook.files` 的方案注册与写入接口（[`workspace/resources.md`](../workspace/resources.md)）；`nbook.agent` 的归属插件的单数地址与自有根（[`agent/resources.md`](../agent/resources.md) 输出 22）、Profile 里的扩展（[`agent/contributions.md`](../agent/contributions.md)）；内核的开场与 `reload`、`clear`（[`harness/extensions.md`](../harness/extensions.md) 输出 30，[`harness/runtime.md`](../harness/runtime.md) 输出 131、132）。

## 输出与可观察行为

1. **方案 `bots://`。** `nbook.bots` 经 `files.schemes` 登记挂载方案 `bots`，能读、写、列出、取真实路径：
   - 根列出 bot 记录里的全部 bot：条目名是 bot id，标题是 bot 的名字；根的说明写明每个 bot 一个目录、人设在 `persona.md`、记忆在 `memory/`、bot 的主对话里也可以写成 `bot://`。
   - 挂载点 `<bot id>` 是这个 bot 的目录，只有 bot 记录里有的 bot 才有挂载点（别的名字为 `not-found`）；目录不在时不替它建。
   - 呈现：在 `agent` 组，排在临时文件之后；没有重点子目录，不标挂载点对应什么（[`workspace/resources.md`](../workspace/resources.md) 的“浏览器访问已注册的方案”）。
   - 根的变化：有人订阅根时，建出新的 bot、bot 改名之后推根的 `changed`。
2. **谁能写。** 授权按调用方（[`workspace/resources.md`](../workspace/resources.md) 的“挂载方案”：地址里的路径与解析链接之后的真实路径各判一次）：

   | 调用方 | 读、列出、取真实路径、复制的源 | 写、新建（浏览器另有删除、改名、移动） |
   |---|---|---|
   | 这个 bot 的主对话：会话 id 等于按 bot 记录里的 bot id 算出的 `bot-<bot id>` | 可以 | `persona.md` 与 `memory/` 下可以；别的位置 `permission-denied` |
   | 别的 Agent 会话（含这个 bot 派的子代理、fork 出的会话、别的 bot 的主对话） | 可以 | `permission-denied` |
   | 浏览器（用户） | 可以 | 可以 |
   | 服务端插件，不代表会话（含 `nbook.bots` 自己） | 可以 | 可以 |

   - 判断主对话只看会话 id 与 bot 记录，不读会话头的 `owner`。
   - `.created.json` 对所有调用方都是 `protected-path`，列出时不出现；名字不分大小写比。
   - Agent 写的位置按名字照字面比：`Persona.md`、`MEMORY/a.md` 这类别的写法都是 `permission-denied`。
   - 挂载点本身不能改名、移动、删除（结构性保护，同上）；`memory/` 不受结构性保护，用户在资源管理器里删了它，之后第一次写记忆时随写入建出。
3. **单数地址 `bot://`。** `nbook.bots` 经 `agent.ownerRoots` 登记单数地址 `bot` → 方案 `bots`，并声明它是自有根、`persona.md` 除外（[`agent/resources.md`](../agent/resources.md) 输出 22）。所以在归属 `{plugin: "nbook.bots", id: <bot id>}` 的会话里 `bot://<路径>` 是 `bots://<bot id>/<路径>`；没有这个归属的会话（子代理、fork 出的会话、普通会话）用 `bot://` 得 `no-owner-root`，要读就写全局地址。
4. **问不问。** 主对话写 `bot://memory/` 下的文件是只写自有目录，任何 Agent 模式、任何审批模式下都不问，来源 `own`；写 `bot://persona.md` 不是自有目录，照审批模式与规则判（[`agent/permissions.md`](../agent/permissions.md) 输出 1、26）：

   | 主对话的调用 | `ask` | `allow-writes` | `auto` | `yolo` |
   |---|---|---|---|---|
   | `write bot://memory/a.md`、`edit bot://memory/a.md` | 放行 | 放行 | 放行 | 放行 |
   | `write bot://persona.md` | 询问 | 放行 | 问审批模型 | 放行 |
   | 任何 `shell` 调用，含写 `bot://` 的重定向 | 询问 | 询问 | 问审批模型 | 放行 |

   别的会话写 `bots://<bot id>/…` 不是自有目录，照审批模式判，执行时得 `permission-denied`。用户在编辑器与资源管理器里改不经审批。
5. **常驻注入。** 岗位 Profile（[`bots.md`](bots.md) 输出 3）装着本能力的开场：在 `bot://` 可用的会话里，会话建立、每次压缩之后、`reloaded` 与 `contextCleared` 之后各读一次，得到的快照作为开场的一部分（[`harness/extensions.md`](../harness/extensions.md) 输出 30）。快照依次是：
   1. 一段说明：人设在 `bot://persona.md`，记忆在 `bot://memory/`；frontmatter 写 `alwaysLoad: true` 的文件常驻，常驻部分合计上限 32 KiB；其余记忆按需用 `read`、`grep`、`glob` 找；改了要到下一次压缩、`/reload` 或 `/clear` 才进这里。
   2. 人设全文，标明它的地址 `bot://persona.md`。
   3. 每个常驻文件去掉 frontmatter 的正文，各自标明地址（`bot://memory/<路径>`），按 `memory/` 下的路径以码元顺序排。

   去掉首尾空白后为空的人设与正文不放。没有记忆文件夹或其中没有常驻文件时只有说明与人设。`bot://` 不可用的会话（没有这个归属）里这一份开场为空。一次请求不重读：两次快照之间的请求，开场逐字相同。
6. **找常驻文件。** 按路径的码元顺序一层层列 `memory/`：名字以 `.` 开头的文件与目录跳过；只看 `.md` 文件（扩展名不分大小写）；看过 1,000 个目录项就停，写诊断 `bots.memory-scan-truncated`（带 bot id），已经找到的照用。列出与读都经文件服务、按 `bots://` 的授权：经链接指到挂载点外、受保护的位置读不到，跳过。
7. **超出上限。** 常驻部分按输出 5 的顺序累计：合计不超过 32 KiB 时全部放进去；超过时，放到 32 KiB 为止（截在完整的字符上），跨过上限的那一份只放开头，之后的不放；快照末尾另起一行写明哪一份只放了开头、哪几份没放进来（按地址），并说全文用 `read` 读。磁盘上的文件不动。人设排在最前，记忆挤不掉人设。
8. **写入时提示超出。** 主对话里模型直接调用的写入工具（内置的 `write`、`edit`）在这个 bot 的 `persona.md` 或 `memory/` 下写成功一个文件之后，按此刻磁盘上的内容重算常驻部分：超过上限时，这次工具结果的文字末尾多一段提示，写明常驻部分合计多少、上限 32 KiB、下一次取快照时哪些放不全，建议把不必常驻的文件的 `alwaysLoad` 去掉或改短；没超过时结果不变。重算失败（读不到）时不加提示。
9. **读不到。** 人设不在时快照里没有人设，不写诊断。记忆目录或某个记忆文件读不了（不是文本、太大、经链接出界、权限）时跳过它，写诊断 `bots.memory-unreadable`（带地址与码）；frontmatter 读不懂（不是 YAML 映射）的按不常驻算，写诊断 `bots.memory-frontmatter-invalid`（带地址）。整次读取出了意外的错时，这一份开场保持上一份快照（[`harness/extensions.md`](../harness/extensions.md) 输出 13 的 `extensionFailed`），会话照常。
10. **用户怎么看与改。** `bots://` 出现在资源管理器的 Agent 组（[`workbench/files-explorer.md`](../workbench/files-explorer.md) 的“挂载方案的根”），根名“Bot”，挂载点行显示 bot 的名字；人设与记忆文件在编辑器里打开、保存（[`workspace/resources.md`](../workspace/resources.md) 的“浏览器访问已注册的方案”）。对话里 `bot://` 的改动标签与链接在编辑器里打开（[`agent/conversation.md`](../agent/conversation.md) 输出 58）。设置窗口“Bot”页的“人设与记忆”一组见 [`bots.md`](bots.md) 输出 18。

## 状态与转换

快照只在下面几个时刻取，别的时候开场不变：

| 事件 | 取不取 |
|---|---|
| 主对话建立（`sessionCreated`） | 取 |
| 压缩（`compaction`，含溢出与手动） | 取 |
| `/reload`（`reloaded`）、`/clear`（`contextCleared`） | 取 |
| 普通的轮、重开会话、`fork`、回退、换 Profile | 不取，用日志里存下的 |

时序与寿命：

- 建立、压缩之后取的快照在下一次模型请求之前写进日志（[`harness/extensions.md`](../harness/extensions.md) 输出 14）；`/reload`、`/clear` 交回时新快照已经写下（[`harness/runtime.md`](../harness/runtime.md) 输出 131、132）。
- 快照与新值相同时不写；重开、`fork` 与回退按日志归约，算出的开场与写下时相同，不再读磁盘。
- 写授权每次请求按此刻的 bot 记录判。`nbook.bots` 的后台任务读到 bot 记录之前（[`bots.md`](bots.md) 的“时序与寿命”），`bots://` 的根是空的、挂载点为 `not-found`。
- `nbook.bots` 停止时 `bots://` 随登记撤回：之后的请求为 `unknown-scheme`，订阅以 `unknown-scheme` 结束；单数地址的登记也随之撤回。
- 输出 8 的重算在工具结果交回模型之前做完；同一批里几个写入各自按自己写完那一刻的磁盘算。

## 副作用与数据

- 不新增文件与记录：人设与记忆就是 bot 目录里的文件（[`bots.md`](bots.md) 的“副作用与数据”）；快照存在主对话的会话日志里（开场的片），随日志的寿命。
- 诊断：`bots.memory-unreadable`、`bots.memory-frontmatter-invalid`、`bots.memory-scan-truncated`（都是 warning，带 bot id）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `no-owner-root` | 会话没有登记了 `bot://` 的归属（[`agent/resources.md`](../agent/resources.md) 输出 22） | 改用全局地址 `bots://<bot id>/…` 读 |
| `permission-denied` | 不是这个 bot 的主对话却写它的目录，或主对话写 `persona.md` 与 `memory/` 以外的位置 | 不重试；主对话把记忆写进 `bot://memory/` |
| `protected-path` | `.created.json` | 不重试 |
| `not-found` | bot 记录里没有这个 bot，或文件不在 | 重新列出 |
| `bots.memory-unreadable`（诊断） | 记忆目录或某个文件读不了，跳过 | 按地址与码查文件 |
| `bots.memory-frontmatter-invalid`（诊断） | frontmatter 读不懂，按不常驻算 | 改 frontmatter |
| `bots.memory-scan-truncated`（诊断） | `memory/` 下的目录项超过 1,000 个，后面的没看 | 减少文件或分开放 |

## 边界与兼容

- 公开接口：方案名 `bots` 与 bot 目录里 Agent 能写的两项（`persona.md`、`memory/`）；单数地址 `bot://`；常驻的写法 `alwaysLoad: true`；常驻部分的上限。
- 信任边界：`bot://` 的改写按会话头的 `owner`，`owner.plugin` 由 `nbook.agent` 按调用方盖章，别的插件建不出归属 `nbook.bots` 的会话（[`agent/sessions.md`](../agent/sessions.md) 输出 23）；写授权另按会话 id 与 bot 记录判，两者都不看模型或会话自报的身份。写授权只在 `bots://` 上判：同一批文件经 `user://bots/…` 写时照 `user://` 的规则（总要问），不经这里的授权，见已知限制。浏览器是用户本人。读不设限：任何会话都能读任何 bot 的人设与记忆（会话能读别的会话的日志是有意的设计，这里同样）。
- 本机进程照旧可信（`shell` 能改 bot 目录的真实文件），见“目标与非目标”的已知限制。

## 验收与 Smoke

1. 真实内核与真实 `nbook.agent`：bot `lyra` 的 `memory/` 里有带 `alwaysLoad: true` 的 `INDEX.md` 与不带的 `01-origin.md`。`ensureMain` 建出主对话，第一次请求的开场有说明、人设与 `INDEX.md` 的正文（没有 frontmatter），没有 `01-origin.md`。审批模式 `ask` 下主对话 `write bot://memory/note.md` 不问，`toolStarted.approval` 的来源是 `own`；`write bot://persona.md` 询问；`write bot://avatar.webp` 执行得 `permission-denied`。主对话派的子代理 `read bot://persona.md` 得 `no-owner-root`，`read bots://lyra/persona.md` 成功，`write bots://lyra/memory/x.md` 得 `permission-denied`；任何会话读 `bots://lyra/.created.json` 得 `protected-path`。
2. 快照的时刻：上一条之后，对话中改 `INDEX.md`：下一次请求的开场逐字不变；手动压缩之后的请求是新内容；重开会话、`fork` 之后算出的开场与日志一致、没有再读磁盘；`/reload` 之后的请求是磁盘上的最新内容。
3. 超出上限：常驻部分合计 40 KiB（人设 4 KiB，三个常驻文件）：开场里人设完整，跨过 32 KiB 的那一份只有开头，之后的没有，末尾一行按地址列出两者；主对话再 `edit` 一个常驻文件，工具结果末尾有超出的提示；删掉一个常驻文件的 `alwaysLoad` 降到上限以内后再写，结果里没有提示。磁盘上的文件字节不变。
4. 链接与坏文件：`memory/leak.md` 是指向 bot 目录外一个带 `alwaysLoad: true` 文件的链接，`memory/bad.md` 的 frontmatter 不是映射：开场里两者都没有，有 `bots.memory-unreadable` 与 `bots.memory-frontmatter-invalid`；主对话经 `leak.md` 写被拒。
5. 真实浏览器：资源管理器的 Agent 组里有“Bot”根，展开是“星璃”，下面有 `persona.md` 与 `memory/`，没有 `.created.json`；在编辑器里打开 `persona.md` 改一句并保存，在 bot 的对话里打 `/reload`，下一次请求的开场带这一句；bot 写记忆之后，对话里的改动标签在编辑器里打开 `bots://lyra/memory/…`。

Smoke：`packages/neuro-book/src/plugins/bots/` 的插件测试（真实内核、真实 `nbook.agent`、本机假端点）；验收 5 在 `packages/neuro-book/e2e/bots-chat.e2e.ts`。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 9、10、13 小节与 2026-11-30 的决策记录（资源管理器加编辑器、`/reload` 与 `/clear`）；[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”（含开发者 2026-12-01 定的：星璃的预设不带记忆种子、常驻上限 32 KiB；bot 目录不在本能力里搬，`user://bots/…` 的别名记为已知限制，搬迁交给状态根数据的统一迁移 [w00043 t27](../../../.agents/works/w00043-neurobot/tasks/t27-state-migrations/README.md)）。
