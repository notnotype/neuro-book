---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: bots.memory
owners:
  - nbook.bots
---

# bot 的人设与记忆

## 目标与非目标

每个 bot 的目录里有人设 `persona.md` 与记忆目录 `memory/`（[`bots.md`](bots.md) 输出 5）。`nbook.bots` 把 bot 目录登记成挂载方案 `bots://`，bot 的主对话里写成单数地址 `bot://`：没有规则拦着时，主对话写已有目录里的记忆不问，改人设照审批模式问，别的会话只能读。人设，加上 `memory/` 里 frontmatter 标了常驻的文件，在主对话建立、每次压缩、`/reload` 与 `/clear` 时取一次快照，交给两个官方槽位 `persona` 与 `memory`；摆在提示词的哪里由 Profile 定（输出 5）。用户在资源管理器里看得到 `bots://`，在编辑器里打开、修改人设与记忆。

不承诺：

- 日记；记忆分层（私有、组织、共享知识库）、做梦整理、写入长期记忆前检查来源；从预设重置记忆。
- 新的检索工具：不常驻的记忆由模型用现有的 `read`、`grep`、`glob` 在 `bot://` 里找。
- 快照不跟着文件即时变：对话中改了人设或常驻记忆（主对话自己、用户在编辑器里、`shell`），到下一次压缩、`/reload` 或 `/clear` 才进提示词。换 Profile 之后不重取。
- 不保证每个 Profile 都把人设与记忆放进提示词：两个槽摆在哪、摆不摆由 Profile 作者定。内置岗位 Profile 两个都摆（[`bots.md`](bots.md) 输出 3）；不写模板的 Profile 经缺省布局收进系统块（输出 5）；自写模板没摆、写了 `drop`，或经 `pluginExtensions` 不装 `nbook.bots` 的扩展的，这个 bot 的主对话里就没有那一项。这是 Profile 作者的选择，bot 照样可用：bot 能不能用只看它的 Profile 能否解析与装配（[`main-conversation.md`](main-conversation.md) 输出 10）。换岗位（[`bots.md`](bots.md) 输出 33）不动人设与记忆，新岗位摆不摆它们照上面看。
- bot 视图里没有单独的记忆查看；名单里能列出并打开记忆文件（[`delegates.md`](delegates.md) 输出 5），看与改都在资源管理器与编辑器里。经资源管理器不能换头像：头像只经“Bot”页（[`bots.md`](bots.md) 输出 15、16）。
- 已知限制：
  - 写授权只在文件服务的入口按调用方判：Agent 的 `shell` 直接写磁盘不受它约束；子代理的结果文字回到主对话后，主对话照样能把它写进记忆。外部内容因此可能经主对话进常驻记忆，变成长期生效的指令（见“边界与兼容”的信任边界）；第一版靠写记忆的调用在对话流里可见、用户随时能在资源管理器里看。
  - bot 目录搬出 `user://`、到状态根下的 `bots/` 之后，`user://bots/<bot id>/…` 不再是这批文件的别名，资源管理器里它们只出现在 Agent 组的“Bot”根下，墓碑 `.removed-<bot id>/` 也不再出现在用户资产根下。搬迁之前按 `user://bots/…` 记下的引用会静默失效：资源管理器的展开记录、用户写的 `user://bots/**` 权限规则、编辑器里开着的标签（`bots://` 的写授权照常），要用户自己改成 `bots://…`（已知限制，迁移见 [`runtime/state-migrations.md`](../runtime/state-migrations.md)）。
  - 写授权认的是会话 id：会话库里有一个不归这个 bot、id 恰好是 `bot-<bot id>` 的会话（手工放进状态根，或另一个内置插件经 `agentKey` 指定这个 id 建出；`nbook.bots` 对它报 `owner-mismatch`，[`main-conversation.md`](main-conversation.md) 输出 1）时，它也能写这个 bot 的人设与记忆。
  - 要写的目录还不在时，那一次写照审批模式问（输出 4）：在 `memory/` 下建新子目录的那一次；用户删了 `memory/` 之后的第一次；本能力之前的版本建出、没有记忆种子的 bot（那时不建空的 `memory/`）第一次写记忆。写成之后目录已在，之后不再因此问。
  - `auto` 下的免问写只看地址（[`agent/permissions.md`](../agent/permissions.md) 输出 19）：`memory/` 里有一个指向 `persona.md`（或指回 bot 目录）的链接时，主对话经它写人设，`auto` 下不交审批模型。执行时文件服务照样按真实位置授权，主对话本来就能写人设，所以少的只是这一次询问。
  - 用户在资源管理器里把一个目录复制或移到 `persona.md` 这个名字上时，文件服务只按最外层授权、照样完成；之后人设读不出，两个槽都取不到新快照（同 bot 目录读不到），把那个目录挪走即恢复。
  - `/reload`、`/clear` 时 bot 目录读不到（输出 9），两个槽仍是上一份快照，对话里照样画“已重新读取人设与记忆”的线；原因在诊断里，也以记忆提醒出现（输出 11），状态以提醒为准。
  - `memory/` 里单层目录项很多时，文件服务仍整层列出那一层（输出 6 的 1,000 项只限制看多少项，不限制这一层的列出）。
  - 这个版本之前建出的主对话，提示词里没有人设与记忆，到下一次压缩、`/reload` 或 `/clear` 才有。
  - 两个扩展（输出 5、8）装在每个会话里：普通会话里每次建立、压缩、`/reload`、`/clear` 与每次写入工具调用，各多一次单数地址的改写判断，不读盘、不写日志、不写诊断。装上它们的这个版本第一次打开每个已有会话时，日志里多一条装配变化（`profileChanged`，原因 `code-updated`）。之后 `nbook.bots` 单独停止、重启或更新时，每个打开着的会话都重新装配，日志各多一条 `profileChanged`（`plugin-removed`，回来时 `plugin-added`），`nbook.bots` 的停止要等正在跑的运行结束（[`harness/runtime.md`](../harness/runtime.md) 输出 57）。
  - 几场聊天同写时，经 `shell` 写的既不核对（输出 13）也不提醒别的聊天（输出 12），用户在编辑器里改的不提醒。
  - 聊天空闲关闭之后重新打开的，之前读过的不算：覆盖已有文件前要再读一次，文件其实没变时也一样（输出 13）。

## 术语与参与者

- **bot 目录**：`bots://<bot id>/` 对应的真实目录 `<状态根>/bots/<bot id>/`（[`bots.md`](bots.md) 的“副作用与数据”）。本 Spec 里所有 `<状态根>/bots/…` 的路径（含不带 `<状态根>/` 前缀的写法）在迁移 0001 之前的版本里都是 `<状态根>/user/bots/…`，同一批文件也是 `user://bots/<bot id>/`（见已知限制）；现在搬出了 `user://`，旧位置的数据由迁移 0001 在启动时搬过来（[`runtime/state-migrations.md`](../runtime/state-migrations.md) 输出 10、11）。
- **人设**：bot 目录里的 `persona.md`。
- **记忆文件**：bot 目录的 `memory/` 下（含子目录）扩展名为 `.md` 的文件。
- **常驻文件**：frontmatter 里 `alwaysLoad` 为 `true` 的记忆文件。
- **正文**：人设的全文；常驻文件去掉 frontmatter 之后的部分。
- **常驻部分**：人设与各常驻文件的正文。
- **快照**：某一刻读到的常驻部分，存在会话日志里，交给槽 `persona` 与 `memory`（输出 5）。
- **槽**：扩展交内容、Profile 的模板摆放的具名位置（[`harness/profile.md`](../harness/profile.md)）；`persona`、`memory` 是 NeuroBook 的官方槽位（[`agent/contributions.md`](../agent/contributions.md) 的“官方槽位”）。
- **主对话**、**岗位 Profile**：见 [`main-conversation.md`](main-conversation.md)、[`bots.md`](bots.md)。
- **单数地址**、**自有目录**：见 [`agent/resources.md`](../agent/resources.md) 输出 22 与 [`agent/permissions.md`](../agent/permissions.md) 输出 26。

## 输入与前置条件

- bot 目录的布局（Agent 与浏览器能写的只有前两项）：

  | 地址 | 是什么 |
  |---|---|
  | `bots://<bot id>/persona.md` | 人设 |
  | `bots://<bot id>/memory/` | 记忆目录，建 bot 时从预设的记忆种子复制，没有种子时是空目录（缺省预设星璃没有种子，[`bots.md`](bots.md) 输出 2、5） |
  | `bots://<bot id>/avatar.<扩展名>`、`avatar-user.<扩展名>` | 头像（[`bots.md`](bots.md) 输出 9–12），只读 |
  | `bots://<bot id>/.created.json` | 创建凭据，不露出（输出 2） |

- 常驻的写法：文件第一行是 `---`，到下一个只有 `---` 的行之间是 YAML 映射，其中 `alwaysLoad: true`（布尔值）。结束的那一行要以换行结束，或就是文件的最后一行。开头的 BOM 与 CRLF 都认。`alwaysLoad` 不是布尔真值（字符串 `"true"`、`yes`、没写）的不常驻。

  ```markdown
  ---
  alwaysLoad: true
  ---
  # 关于我的契约者
  ```

- 上限：

  | 项 | 值 |
  |---|---|
  | 常驻部分合计 | 32 KiB（正文在磁盘上的 UTF-8 字节；frontmatter、地址与说明文字不算） |
  | 放进来的常驻文件的标签（含地址，按转义后的字节）合计，不含人设 | 8 KiB |
  | 末行列出的地址合计（输出 7、8） | 2 KiB |
  | 找常驻文件时看的目录项 | 至多 1,000 个（文件、目录与链接都算，以 `.` 开头的不算） |
  | 每个文件先读的开头 | 8 KiB：记忆文件的 frontmatter 要在这之内结束；正文是否为空也只按这一段判（输出 5） |

- 依赖：`nbook.files` 的方案注册与写入接口（[`workspace/resources.md`](../workspace/resources.md)；经链接写到还不存在的位置按真实落点授权，见那里的“挂载方案”）；`nbook.agent` 的归属插件的单数地址与自有根（[`agent/resources.md`](../agent/resources.md) 输出 22）、插件贡献的扩展与它们的激活（[`agent/contributions.md`](../agent/contributions.md) 输出 1、2；自动装上的规则在 [`harness/extensions.md`](../harness/extensions.md) 输出 32）、官方槽位（[`agent/contributions.md`](../agent/contributions.md) 的“官方槽位”）；内核的槽与缺省布局（[`harness/profile.md`](../harness/profile.md) 输出 1、15、16）与 `reload`、`clear`（[`harness/runtime.md`](../harness/runtime.md) 输出 131、132、134）。

## 输出与可观察行为

1. **方案 `bots://`。** `nbook.bots` 经 `files.schemes` 登记挂载方案 `bots`，能读、写、列出、取真实路径：
   - 根列出 bot 记录里的全部 bot：条目名是 bot id，标题是 bot 的名字；根的说明写明每个 bot 一个目录、人设在 `persona.md`、记忆在 `memory/`、bot 的主对话里也可以写成 `bot://`。
   - 挂载点 `<bot id>` 是这个 bot 的目录，只有 bot 记录里有的 bot 才有挂载点（别的名字为 `not-found`）；目录不在时不替它建。
   - 呈现：在 `agent` 组，排在临时文件之后；没有重点子目录，不标挂载点对应什么（[`workspace/resources.md`](../workspace/resources.md) 的“浏览器访问已注册的方案”）。
   - 根的变化：有人订阅根时，根列出的 bot 集合或名字变了就推根的 `changed`：后台任务读到 bot 记录（启动时，含读不到记录而清空）、建出新的 bot、bot 改名之后；删除 bot 之后（[`bots.md`](bots.md) 输出 23 第 5 步），被删的 bot 的挂载点随即是 `not-found`。未读、主对话状态、头像这些变化不推。
2. **谁能写。** 授权按调用方（[`workspace/resources.md`](../workspace/resources.md) 的“挂载方案”：地址里的路径与真实落点各判一次）：

   | 调用方 | 读、列出、取真实路径、复制的源 | 写、新建（浏览器另有删除、改名、移动） |
   |---|---|---|
   | 这个 bot 在用的聊天（[`chats.md`](chats.md)）：主对话，会话 id 等于按 bot 记录里的 bot id 算出的 `bot-<bot id>`；与在用的副聊天，会话 id 以聊天记录为准；与它的外部对话（[`agent/external-sessions.md`](../agent/external-sessions.md) 输出 28），由 `nbook.agent` 按那场对话的记录告知 | 可以 | `persona.md` 与 `memory/` 下可以；别的位置 `permission-denied` |
   | 别的 Agent 会话（含这个 bot 派的子代理、fork 出的会话、别的 bot 的聊天，与这个 bot 正在新开的、删除了的、不能用的副聊天） | 可以 | `permission-denied` |
   | 浏览器（用户）、服务端插件（不代表会话） | 可以 | `persona.md` 与 `memory/` 下可以；别的位置 `permission-denied` |

   - 判断只看会话 id、bot 记录、聊天记录与外部对话的归属，不读会话头的 `owner`。
   - “别的位置”包括头像文件、在 bot 目录根下新建的任何名字，以及改名或移动成这些名字：头像只经“Bot”页换（`nbook.bots` 自己写头像与建 bot 不经这个方案）。
   - `.created.json` 对所有调用方都是 `protected-path`，列出时不出现。挂载点内第一段按自有目录的段名规则比（[`agent/permissions.md`](../agent/permissions.md) 输出 26）：与 `.created.json` 大写、小写两个方向比相同的，以及在 Windows 上可能是别名的段（像短名的、以点或空格结尾的、含 `:` 的），都按它处理。
   - 能写的两项按名字照字面比：`Persona.md`、`MEMORY/a.md` 这类别的写法都是 `permission-denied`。
   - 挂载点本身不能改名、移动、删除（结构性保护，同上），得 `permission-denied`；`memory/` 不受结构性保护，用户在资源管理器里能删它。
3. **单数地址 `bot://`。** `nbook.bots` 经 `agent.ownerRoots` 登记单数地址 `bot` → 方案 `bots`，并声明它是自有根、`persona.md` 除外（[`agent/resources.md`](../agent/resources.md) 输出 22）。所以在归属 `{plugin: "nbook.bots", id: <bot id>}` 的会话里 `bot://<路径>` 是 `bots://<bot id>/<路径>`；没有这个归属的会话（子代理、fork 出的会话、普通会话）用 `bot://` 得 `no-owner-root`，要读就写全局地址。
4. **问不问。** 主对话写 `bot://memory/` 下的文件，要写的目录已在时是只写自有目录：没有规则命中时，任何 Agent 模式、任何审批模式下都不问，来源 `own`。规则先于它判（[`agent/permissions.md`](../agent/permissions.md) 输出 1、26）：命中拒绝规则得 `rule-denied`，命中询问或放行规则按规则，作品的规则文件坏了时询问。要写的目录还不在（新子目录、被删掉的 `memory/`）时不算只写自有目录，照审批模式判。写 `bot://persona.md` 不是自有目录，照审批模式与规则判。

   | 主对话的调用（普通模式，没有规则命中） | `ask` | `allow-writes` | `auto` | `yolo` |
   |---|---|---|---|---|
   | `write bot://memory/a.md`、`edit bot://memory/a.md`（`memory/` 已在） | 放行 | 放行 | 放行 | 放行 |
   | `write bot://memory/people/a.md`（`people/` 还不在） | 询问 | 放行 | 放行（`auto-writes`，不是 `own`；[`agent/permissions.md`](../agent/permissions.md) 输出 19） | 放行 |
   | `write bot://persona.md` | 询问 | 放行 | 问审批模型 | 放行 |
   | 任何 `shell` 调用，含写 `bot://` 的重定向 | 询问 | 询问 | 问审批模型 | 放行 |

   别的会话写 `bots://<bot id>/…` 不是自有目录，照审批模式判，执行时得 `permission-denied`。用户在编辑器与资源管理器里改不经审批。
5. **两个槽。** `nbook.bots` 交两个官方槽位，都是稳定的槽：`persona`（人设）与 `memory`（说明与常驻文件）。交槽的是 `nbook.bots` 贡献的自动扩展 `nbook.bots.memory`（不写 `install`、不带标签，[`harness/extensions.md`](../harness/extensions.md) 输出 32）。
   - 只在 `bot://` 可用的会话（归属某个 bot 的会话，输出 3）里有内容。这样的会话里，会话建立、每次压缩之后、`reloaded` 与 `contextCleared` 之后各读一次，得到快照。别的会话里两个槽没有内容：不读盘，不写日志，也不因为模板没摆而诊断（没有内容的槽不算，[`harness/profile.md`](../harness/profile.md) 输出 15、16）。
   - `persona` 的内容：`<persona source="bot://persona.md">` 包着的人设正文。人设不在或为空时没有内容。
   - `memory` 的内容依次是：
     1. 一段说明：人设在 `bot://persona.md`，记忆在 `bot://memory/`；frontmatter 写 `alwaysLoad: true` 的文件常驻，常驻部分合计上限 32 KiB；其余记忆按需用 `read`、`grep`、`glob` 找；改了要到下一次压缩、`/reload` 或 `/clear` 才进提示词；几场聊天共用这些文件，改已有的用 `edit`。
     2. 每个常驻文件一个 `<memory source="bot://memory/<路径>">` 包着的正文（经链接找到的写链接的地址），按 `memory/` 下的路径以码元顺序排。`source` 的值按提示词标签的属性规则转义（[`harness/profile.md`](../harness/profile.md) 输出 3），`persona` 同样。
     3. 超出上限时的末行（输出 7）。

     `bot://` 可用的会话里 `memory` 总有内容（至少有说明）。
   - 读取导出：扩展 `nbook.bots.memory` 另交两个给 Profile 读的布尔值 `persona`、`memory`，表示对应的槽此刻有没有内容，与槽的内容出自同一份快照，所以恒一致；没有快照（没有归属的会话）时两个都是假。它们不进日志，也不改扩展的版本。岗位 Profile 靠它们决定要不要自带人设与记忆说明（[`bots.md`](bots.md) 输出 3），按槽的内容、不按会话有没有归属。
   - 为空：人设或常驻文件的正文全部落在开头 8 KiB 之内、去掉首尾空白后为空时不放，也不占额度；正文伸到 8 KiB 之外的按不空算。
   - 摆放：Profile 的模板决定（[`harness/profile.md`](../harness/profile.md) 输出 16）。不写模板的 Profile 用缺省布局：两个槽与别的稳定槽一起收进系统块，排在 Profile 的 `system` 之后（同一份输出 1）；内置岗位 Profile 的摆法见 [`bots.md`](bots.md) 输出 3。模板既没按名字摆、也没有稳定的通配槽时，内容丢弃，每个槽各一条诊断 `slot-unplaced`；写了 `<Slot name="memory" drop>` 的不放也不诊断；Profile 经 `pluginExtensions` 不装这个扩展时两个槽都没有内容。
   - 一次请求不重读：两次快照之间的请求，两个槽逐字相同。fork 出的会话沿用 fork 时日志里的快照（其中的 `bot://` 在 fork 里得 `no-owner-root`）；到它第一次压缩、`/reload` 或 `/clear` 时两个槽清空。星璃岗位照槽的内容决定人设与记忆说明（[`bots.md`](bots.md) 输出 3）：fork 里仍是 fork 时的快照那一份，槽清空之后换成岗位自带的人设。
6. **找常驻文件。** 先列 bot 目录：其中的 `memory` 是真目录时才找；`memory` 不在时没有常驻文件；`memory` 是链接（不论指向哪里，含指到 bot 目录外、列出时看不到的）或文件时也没有，写诊断 `bots.memory-unreadable`（码 `not-a-directory`）。找的时候深度优先地列 `memory/`，每一层按名字的码元顺序，遇到子目录先进去看完再看同层后面的：名字以 `.` 开头的文件与目录跳过；只看 `.md` 文件（扩展名不分大小写）；看过 1,000 个目录项就停，写诊断 `bots.memory-scan-truncated`（带 bot id），已经找到的照用。列出与读都经文件服务、按 `bots://` 的读授权；每个 `.md` 只读开头 8 KiB 判断常驻，正文只按剩余额度读。`memory/` 下的链接：
   - 经链接指到挂载点外的条目列不出来（[`workspace/resources.md`](../workspace/resources.md) 的“挂载方案”），不进快照，不写诊断；
   - 指向挂载点内文件的链接按文件看，指向挂载点内目录的不进去；
   - 同一个真实文件经几个地址找到时只算第一次；
   - 悬空的链接按读不到处理（输出 9）。
7. **超出上限。** 常驻部分按人设在前、常驻文件按输出 5 的顺序累计，每一份按正文在磁盘上的字节数算：合计不超过 32 KiB 时全部放进去；超过时，放到 32 KiB 为止（截在完整的字符上），跨过上限的那一份只放开头，之后的不放。放进来的文件的标签（含地址）合计超过 8 KiB 时，从放不下标签的那一份起不放。`memory` 的末尾另起一行写明哪一份只放了开头、哪几份没放进来（按地址，合计至多 2 KiB，其余写“另有 N 份”），并说全文用 `read` 读。磁盘上的文件不动。人设排在最前，记忆挤不掉人设；人设只放了开头时，末行同样列出它。
8. **写入时提示超出。** `nbook.bots` 另贡献一个自动扩展 `nbook.bots.memory-limit`（同样不写 `install`、不带标签）。`bot://` 可用的会话里，写入工具（内置的 `write`、`edit`；模型直接调用的与代码里经 `eval` 调用的都算）在这个 bot 的 `persona.md` 或 `memory/` 下写成功一个文件之后（只认工具结果里这个文件是 `written` 的，写失败的不提示），按此刻磁盘上的内容重算常驻部分的大小（同输出 6 的找法与输出 5、7 的算法；只读每个文件的开头 8 KiB 与大小，不读正文）：超过上限时，这次工具结果的文字末尾多一段提示，写明常驻部分合计多少、上限 32 KiB、下一次取快照时哪些放不全（地址同输出 7 至多 2 KiB），建议把不必常驻的文件的 `alwaysLoad` 去掉或改短；没超过时结果不变。代码里调用时，提示出现在交给代码的结果文字里。`shell` 写的不提示。重算至多 3 秒；失败、超时或被取消时不加提示，结果的其余部分（状态、`details`）任何时候都不变。提示只看文件，与 Profile 摆不摆两个槽无关。
9. **读不到。** 区分文件不在与 bot 目录读不到：
   - 人设不在（`not-found`）时没有人设，不写诊断。
   - 取 bot 目录本身失败（bot 记录还在、目录却不在时也是这样；方案不在、目录被换掉、读写出错、取消）、列 bot 目录失败，或读人设得 `not-found` 以外的失败时，这一次不取：两个槽保持上一份快照，写 `extensionFailed`（[`harness/extensions.md`](../harness/extensions.md) 输出 13），会话照常。
   - `memory/` 下某个目录列不出来，或某个记忆文件读不了（读失败、悬空链接、正文不是合法的 UTF-8）时跳过它，写诊断 `bots.memory-unreadable`（带地址与码）。frontmatter 读不懂的按不常驻算，写诊断 `bots.memory-frontmatter-invalid`（带地址）：开头 8 KiB 内没有结束的那一行（结束行后面的换行也要在 8 KiB 之内，除非文件就在那里结束）、frontmatter 不是合法的 UTF-8，或不是 YAML 映射。
   - 这几种读不到的原因，除写诊断外也以对话里的提醒出现（输出 11）。
10. **用户怎么看与改。** `bots://` 出现在资源管理器的 Agent 组（[`workbench/files-explorer.md`](../workbench/files-explorer.md) 的“挂载方案的根”），根名“Bot”，挂载点行显示 bot 的名字；人设与记忆文件在编辑器里打开、保存（[`workspace/resources.md`](../workspace/resources.md) 的“浏览器访问已注册的方案”）；头像文件看得到，改名、删除、覆盖得 `permission-denied`。对话里 `bot://` 的改动标签与链接在编辑器里打开（[`agent/conversation.md`](../agent/conversation.md) 输出 58）；只在有编辑器的窗口（绑定作品的窗口）里打得开，书房里同别的文件链接，按编辑器命令的结果。设置窗口“Bot”页的“人设与记忆”一行见 [`bots.md`](bots.md) 输出 18。
11. **人设与记忆的提醒。** bot 的主对话的状态栏上出现下面两种提醒（没事时不出现，主对话没被持有时也没有；人设为空或缺不算问题，回落岗位默认是设计）：
    - **人设已变**（文字“人设改过了”）：磁盘上的人设文件渲染出的内容与这个会话的快照不同。带动作“应用”，等价 `/reload`（[`agent/conversation.md`](../agent/conversation.md) 输出 65、74）。只看人设，不看记忆：bot 自己写记忆，不催用户重新载入（重载让提示词缓存失效）。人设读不了（成了目录、正文不是合法的 UTF-8）时不报“已变”，只报下一条的“读不了”。
    - **记忆有问题**：人设或记忆读不到（含不是合法的 UTF-8）、frontmatter 写坏没加载、常驻部分放不全（超出输出 7 的上限或标签上限）、或扫描被截断。没有动作（重新读取也修不好），文件修好之后状态变了才消失。只有一种问题时写具体的（“记忆或人设读不了”“记忆文件头写坏了”“常驻记忆放不全”），几种同时有时合成一块写“记忆有问题”。
    两种可以同时有。状态由服务端现读磁盘算出，回答“现在重新读取会发生什么”。检查读到的问题不另写诊断（取快照时已经写过）；检查自己失败（读盘出了意外的错误）写诊断 `bots.health-check-failed`，监视 bot 目录失败写 `bots.health-watch-failed`（都是 warning，带 bot id），检查失败时提醒保持上一次的状态。同一场聊天的检查不并发：触发之后等约 0.2 秒再读盘，这段时间里的触发并成一次；检查在途时又来的触发，在这次结束后重查一次。`/reload`、`/clear`、压缩、一轮结束与 bot 目录里人设与 `memory/` 下的文件变动（头像等不算）之后刷新。会话的人设指纹在取快照时登记；重启进程后打开已有的主对话，按这个会话日志里的快照补登记，不看打开时的磁盘，所以进程停着时改的人设也提醒，重启后再改同样提醒。回退与分叉的会话，人设指纹跟最近一次取快照。
    副聊天同样有这两种提醒，各按自己取快照时的人设比，互不影响：在一场里“应用”只重取那一场。副聊天开着时才检查，关着时没有提醒；它的状态在 `chats` 那一项的 `health` 里（[`chats.md`](chats.md) 输出 2）。
12. **别的聊天改了记忆。** 一场聊天用 `write`、`edit`（`eval` 里调的同样算）写成功 `memory/` 下的文件之后，同一个 bot 其余在用的聊天各收到一条提醒：`聊天「<标题>」改了记忆：<地址>`，每个文件一行，地址写 `bot://memory/<路径>`。
    - 按真实位置判：用全局地址写的、经链接写的都算，地址写真实位置的那个；经 `memory/` 里的链接改到人设的不算，那由输出 11 提醒。
    - 标题没有时写“未命名”，主聊天写“主聊天”；标题超过 80 个字符的只写开头。
    - 提醒由宿主发，不唤起（[`harness/runtime.md`](../harness/runtime.md) 输出 112、113）：开着的聊天下一次请求的末尾带上它，之前的提示词不变，在被取走之前再改的并进同一条，同一行不重复。至多列 50 行、合计 16 KiB，更多的写“另有改动没有列出”。
    - 没打开的聊天不为它打开，这几行记进 `nbook.bots` 的存储，下一次打开后的第一次请求带上；进程重启之间不丢。聊天删除后不再记。
    - 还没建出主对话的 bot 不记：它建出时取的快照就是新的。
    - 提醒发不出去不影响写记忆的那次调用，写诊断 `bots.memory-news-failed`。
13. **不盖掉别的聊天刚写的。** bot 目录是几个会话共用的根（[`agent/resources.md`](../agent/resources.md) 输出 22 的 `shared`）：聊天用 `write` 覆盖 `persona.md` 或 `memory/` 下已有的文件时，内容要与它上一次见到的一样，否则得 `stale-write`、不写（[`agent/builtin-tools.md`](../agent/builtin-tools.md) 输出 9）。别的聊天写的、用户在编辑器里改的都算改过。`edit` 照旧自己核对（同一份输出 11、12）。

## 状态与转换

快照只在下面几个时刻取，别的时候两个槽不变：

| 事件 | 取不取 |
|---|---|
| 主对话建立（`sessionCreated`） | 取 |
| 压缩（`compaction`，含溢出与手动） | 取 |
| `/reload`（`reloaded`）、`/clear`（`contextCleared`） | 取 |
| 普通的轮、重开会话、`fork`、回退、换 Profile | 不取，用日志里存下的 |

时序与寿命：

- 建立、压缩之后取的快照在下一次模型请求之前写进日志（[`harness/extensions.md`](../harness/extensions.md) 输出 14）；`/reload`、`/clear` 交回时这一次读取已结算：读到了就是新快照，bot 目录读不到时仍是上一份（输出 9，[`harness/runtime.md`](../harness/runtime.md) 输出 131、132、134）。
- 快照与上一份相同时不写；重开、`fork` 与回退按日志归约，算出的两个槽与写下时相同，不再读磁盘。
- 扩展在建或打开第一个会话之前已经交给内核：`nbook.bots` 的服务端入口在 `onAgentSession:open` 上激活（[`agent/contributions.md`](../agent/contributions.md) 输出 2）。
- 写授权每次请求按此刻的 bot 记录判。`nbook.bots` 的后台任务读到 bot 记录之前（[`bots.md`](bots.md) 的“时序与寿命”），`bots://` 的根是空的、挂载点为 `not-found`；读到之后推根的 `changed`（输出 1）。
- `bot://` 的登记是 `nbook.bots` 描述里的声明，进程生命期内不变（[`agent/resources.md`](../agent/resources.md) 输出 22）。`nbook.bots` 的服务端入口没有激活、受阻或已停止时 `bots://` 没有实现：请求为 `unknown-scheme`，订阅以 `unknown-scheme` 结束；`bot://` 照样改写成 `bots://<bot id>/…`，所以同样得 `unknown-scheme`。
- 输出 8 的重算在工具结果交回之前做完；同一批里几个写入各自按自己写完那一刻的磁盘算。

## 副作用与数据

- 不新增文件与记录：人设与记忆就是 bot 目录里的文件（[`bots.md`](bots.md) 的“副作用与数据”）；快照存在主对话的会话日志里（扩展的 path 片），随日志的寿命。
- 没打开的聊天要补发的提醒存在 `nbook.bots` 插件存储的 `bot-memory-news` 里，补发之后删掉（输出 12）。
- 诊断：`bots.memory-unreadable`、`bots.memory-frontmatter-invalid`、`bots.memory-scan-truncated`（都是 warning，带 bot id）；（planned）另有 `bots.health-check-failed`、`bots.health-watch-failed`（输出 11）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `no-owner-root` | 会话没有登记了 `bot://` 的归属（[`agent/resources.md`](../agent/resources.md) 输出 22） | 改用全局地址 `bots://<bot id>/…` 读 |
| `permission-denied` | 不是这个 bot 的主对话却写它的目录；或主对话、浏览器写 `persona.md` 与 `memory/` 以外的位置 | 不重试；主对话把记忆写进 `bot://memory/`；换头像用“Bot”页 |
| `protected-path` | `.created.json`，或在 bot 目录根下可能是它的别名的名字 | 不重试 |
| `not-found` | bot 记录里没有这个 bot，或文件不在 | 重新列出 |
| `unknown-scheme` | `nbook.bots` 的服务端入口不在（时序与寿命） | 等它恢复 |
| `root-gone` | bot 的容器目录（`<状态根>/bots/`）建不出或不是目录 | 按诊断修好容器目录 |
| `bots.container-failed`（诊断） | 激活时建不出容器目录；入口照常激活，`bots://` 的请求得 `root-gone` | 按诊断里的路径与码查 |
| `bots.memory-unreadable`（诊断） | 记忆目录或某个文件读不了，或 `memory` 不是真目录，跳过 | 按地址与码查文件 |
| `bots.memory-frontmatter-invalid`（诊断） | frontmatter 读不懂，按不常驻算 | 改 frontmatter |
| `bots.memory-scan-truncated`（诊断） | `memory/` 下的目录项超过 1,000 个，后面的没看 | 减少文件或分开放 |
| `bots.health-check-failed`（诊断） | 检查人设与记忆的状态时出了意外的错误（输出 11），状态栏的提醒保持上一次的样子 | 按诊断里的原因查，下一次触发会重查 |
| `bots.health-watch-failed`（诊断） | 监视 bot 目录失败（目录不在或平台不支持），提醒只靠别的触发刷新（`/reload`、一轮结束等） | 按诊断里的原因查 |
| `stale-write` | 要整份覆盖的人设或记忆在别处改过了，或这一场还没读过它现在的内容（输出 13） | 先 `read` 再写，或用 `edit` |
| `bots.memory-news-failed`（诊断） | 记忆改动的提醒没发出去或没存下（输出 12） | 按诊断里的聊天与原因查；记忆文件本身不受影响 |
| `slot-unplaced`（内核诊断） | Profile 的模板没摆 `persona` 或 `memory` | Profile 作者摆上，或写 `drop` 表示不要 |
| `extensionFailed`（日志事件） | bot 目录读不到，这一次没有取快照；或写入后重算超过 3 秒、重算出错，这一次不提示（工具结果照原样） | 按诊断查 bot 目录，再 `/reload` |

## 边界与兼容

- 公开接口：方案名 `bots` 与 bot 目录里能写的两项（`persona.md`、`memory/`）；单数地址 `bot://`；官方槽位 `persona`、`memory` 与它们的内容形状（`<persona source>`、`<memory source>` 两种标签、说明与末行）；扩展 id `nbook.bots.memory`、`nbook.bots.memory-limit`（自动装上、不带标签）；扩展 `nbook.bots.memory` 的两个读取导出 `persona`、`memory`（布尔，输出 5）；常驻的写法 `alwaysLoad: true`；输入与前置条件里的上限。
- 信任边界：`bot://` 的改写按会话头的 `owner`，`owner.plugin` 由 `nbook.agent` 按调用方盖章，别的插件建不出归属 `nbook.bots` 的会话（[`agent/sessions.md`](../agent/sessions.md) 输出 23）；写授权另按会话 id 与 bot 记录判，两者都不看模型或会话自报的身份。写授权只在 `bots://` 上判。bot 目录不在 `user://` 之下，没有别的方案的地址能指到这批文件；`bots://` 上判的授权是它们唯一的入口（`shell` 直接写磁盘除外，见已知限制）。浏览器是用户本人。读不设限：任何会话都能读任何 bot 的人设与记忆（会话能读别的会话的日志是有意的设计，这里同样）。
- 常驻记忆与人设效力相同，都不受审批保护：主对话写一个带 `alwaysLoad: true` 的记忆文件不问，下一次取快照起它与人设并列常驻。改人设要问只防误改人设，不是防注入的边界（开发者 2026-12-01 定照旧不问）；用户在资源管理器里随时看得到、改得了全部常驻内容。
- 本机进程照旧可信（`shell` 能改 bot 目录的真实文件），见“目标与非目标”的已知限制。

## 验收与 Smoke

1. 真实内核与真实 `nbook.agent`：bot `lyra`（岗位 Profile `nbook.bots.companion`）的 `memory/` 里有带 `alwaysLoad: true` 的 `INDEX.md` 与不带的 `01-origin.md`。`ensureMain` 建出主对话，第一次请求里：系统块在岗位说明之后有人设（`outline()` 的 `system` 行有 `slot:persona@nbook.bots.memory`），历史之前的那条 user 消息有说明与 `INDEX.md` 的正文（`slot:memory@nbook.bots.memory`，没有 frontmatter），没有 `01-origin.md`，没有 `slot-unplaced`。审批模式 `ask`、没有规则时，主对话 `write bot://memory/note.md` 不问，`toolStarted.approval` 的来源是 `own`；`write bot://memory/people/a.md`（`people/` 还不在）询问；用户层一条对 `bot://memory/**` 写的询问规则时 `write bot://memory/note.md` 询问；`write bot://persona.md` 询问；`write bot://avatar.webp` 执行得 `permission-denied`。主对话派的子代理（先按岗位 Profile 的说明开子代理白名单）`read bot://persona.md` 得 `no-owner-root`，`read bots://lyra/persona.md` 成功，`write bots://lyra/memory/x.md` 得 `permission-denied`；任何会话读 `bots://lyra/.created.json` 与 `bots://lyra/.CREATED.JSON` 得 `protected-path`。全新状态根建出的 `lyra` 目录里有空的 `memory/`。
2. 快照的时刻：上一条之后，对话中改 `INDEX.md`：下一次请求两个槽逐字不变；手动压缩之后的请求是新内容；重开会话、`fork` 之后算出的两个槽与日志一致、没有再读磁盘；`/reload` 之后的请求是磁盘上的最新内容。在旧对话里放一句只出现在那一轮的标记，改人设与 `INDEX.md` 后 `/clear`：下一次模型请求里有新的人设与正文，没有 `/clear` 之前的对话与压缩摘要（标记不在），会话 id 不变，旧日志照样读得到。保留 bot 记录、把 bot 目录暂时挪走后手动压缩：两个槽仍是上一份，有 `extensionFailed`；放回后 `/reload` 是磁盘上的内容。
3. 超出上限：常驻部分合计 40 KiB（人设 4 KiB，三个常驻文件）：人设完整，跨过 32 KiB 的那一份只有开头，之后的没有，`memory` 末尾一行按地址列出两者；主对话再 `edit` 一个常驻文件，工具结果末尾有超出的提示；`eval` 里调 `write` 写一个常驻文件，交给代码的结果文字末尾也有提示；删掉一个常驻文件的 `alwaysLoad` 降到上限以内后再写，结果里没有提示。注入时钟让重算超过 3 秒：写入结果照常是成功、没有提示。磁盘上的文件字节不变。另一例：990 个正文只有一个字、地址很长的常驻文件，标签合计不超过 8 KiB、末行不超过 2 KiB 并写“另有 N 份”。再一例：一个常驻文件的正文只有空白、整个文件在 8 KiB 之内，它不进快照、不占额度，写入时的提示与快照算出的合计相同。
4. 链接与坏文件：`memory/leak.md` 是指向 bot 目录外一个带 `alwaysLoad: true` 文件的链接，`memory/up` 是指回 bot 目录根的链接，`memory/alias.md` 是指向 `memory/INDEX.md` 的链接，`memory/bad.md` 的 frontmatter 不是映射，`memory/edge.md` 的开头 8 KiB 恰好截在一行 `---x` 的 `---` 之后：快照里没有 `leak.md` 的内容、没有关于它的诊断，`INDEX.md` 的正文只出现一次，没有经 `up` 找到的文件，`bad.md` 与 `edge.md` 各一条 `bots.memory-frontmatter-invalid`；主对话 `read bot://memory/leak.md` 得 `outside-root`，经 `leak.md` 写被拒；主对话写 `bot://memory/up/avatar-user.png`（还不存在）得 `permission-denied`，bot 目录根下没有新文件。另一个 bot 的 `memory` 本身是指向 bot 目录里另一个目录的链接，那个目录里有带 `alwaysLoad: true` 的文件：快照里没有它，有一条 `bots.memory-unreadable`（`not-a-directory`）。
5. 真实浏览器、绑定作品的窗口：资源管理器的 Agent 组里有“Bot”根，展开是“星璃”，下面有 `persona.md`、`memory/` 与头像文件，没有 `.created.json`；在编辑器里打开 `persona.md` 改一句并保存，在 bot 的对话里打 `/reload`，下一次请求的人设带这一句；bot 写记忆之后，对话里的改动标签在编辑器里打开 `bots://lyra/memory/…`；回复正文里的链接 `bot://memory/a.md` 在编辑器里打开 `bots://lyra/memory/a.md`。
6. 摆放交给 Profile：测试插件交三个 Profile，bot `lyra` 的记录依次指向它们（每次用新的状态根）：不写模板的，第一次请求的系统块在 Profile 的 `system` 之后有两个槽；自写模板只摆 `persona`、写了 `<Slot name="memory" drop>` 的，请求里只有人设、没有 `slot-unplaced`；自写模板两个都不摆、也没有通配槽的，请求里两个都没有，`persona`、`memory` 各一条 `slot-unplaced`。三种 `ensureMain` 都成功、主对话是 `held`。同一进程里一个主创的普通会话：请求里没有这两个槽、没有它们的 `slot-unplaced`，日志里没有 `nbook.bots.memory` 的状态事件，写 `project://a.md` 的结果文字与不装 `nbook.bots` 时相同。
7. **搬迁之后照常。** 状态根是 bot 目录还在 `user/bots/` 的旧布局（含缺省 bot、改过的人设与常驻记忆文件、一个墓碑）：迁移 0001 之后，`bots://lyra/persona.md` 与 `memory/` 里的文件读得到且与旧位置逐字节相同，墓碑不挂 `bots://`；主对话建立时的两个槽读到的是搬过来的人设与常驻记忆；资源管理器里这批文件只在 Agent 组的“Bot”根下出现一次；`user://bots` 不存在（[`runtime/state-migrations.md`](../runtime/state-migrations.md) 验收 1）。
8. 真实内核、真实 `nbook.agent`：主对话开着，改 `persona.md`：提醒“人设已变”出现且带动作，点动作后消失、对话里出“已重新读取”线；改 `INDEX.md` 的正文不出现提醒；把 `persona.md` 换成目录或写成非 UTF-8（不出“人设已变”，只出记忆提醒）、把一个常驻文件写成非 UTF-8、把 frontmatter 写坏、常驻部分写超上限：记忆提醒出现、没有动作，修好后消失；检查之后诊断条数不变；重启进程后打开已有主对话再改人设，提醒出现；运行中动作禁用。
9. 两场聊天都开着，A 写 `bot://memory/x.md`：B 没有被唤起，它的下一次请求在末尾带“聊天「A」改了记忆：bot://memory/x.md”，之前的提示词逐块不变；A 改用 `bots://lyra/memory/x.md` 写，结果相同。A 连写三次，B 只收到一条，每个文件一行。
10. B 关着时 A 写记忆：B 没有被打开；重启进程之后给 B 发话，第一次请求就带上这条提醒，之后不再重复。
11. B 读过 `x.md`，A 改了它，B `write` 它得 `stale-write`、文件是 A 写的样子；重读之后写成功。用户在编辑器里改过之后、经指向它的链接写，同样得 `stale-write`。
12. 副聊天开着时改人设：它与主聊天都出“人设已变”；在副聊天里“应用”之后它的消失，主聊天的还在。

Smoke：`packages/neuro-book/src/plugins/bots/` 的插件测试（真实内核、真实 `nbook.agent`、本机假端点）；验收 5 在 `packages/neuro-book/e2e/bots-chat.e2e.ts`。

## 实现合同

- **公开入口**：挂载方案 `bots`（`nbook.bots` 经 `nbook.files` 的 `files.schemes` 登记）；`nbook.bots` 描述顶层的 `agent.ownerRoots` 声明（单数地址 `bot` → 方案 `bots`，自有根，`persona.md` 除外）；自动扩展 `nbook.bots.memory`、`nbook.bots.memory-limit`（id 是 `nbook/plugins/bots/shared/contracts` 的 `MEMORY_EXTENSION`、`MEMORY_LIMIT_EXTENSION`）；官方槽位 `persona`、`memory`（[`agent/contributions.md`](../agent/contributions.md) 的“官方槽位”）；扩展 `nbook.bots.memory` 的读取导出 `persona`、`memory`（契约 `memoryContract`，在 `nbook/plugins/bots/backend/memory-contract`，只给 Profile 作 `optional` 依赖读，[`bots.md`](bots.md) 输出 3）。
- **owner 与依赖方向**：`nbook.bots` 的服务端入口拥有方案的写授权、快照的读取与额度的重算，读都经文件服务、按 `bots://` 的读授权；`bot://` 的改写、自有目录与审批由 `nbook.agent` 按归属登记做（[`agent/resources.md`](../agent/resources.md) 输出 22、[`agent/permissions.md`](../agent/permissions.md) 输出 26），`nbook.agent` 与 nb-harness 不认识 bot；两个槽摆在哪由 Profile 的模板与内核的缺省布局定。
- **关键不变量**：
  - 写授权只看会话 id 与 bot 记录、按字面比，不读会话头的 `owner`；`.created.json` 对任何调用方都是 `protected-path`（输出 2，`backend/scheme.test.ts`“谁能写（memory.md 输出 2）”）。
  - 快照只在状态与转换表里的四个时刻取；重开、`fork` 与回退按日志归约，不读磁盘（`bots.test.ts`“人设与常驻记忆”的验收 2）。
  - 只有归属某个 bot 的会话读盘；别的会话两个槽为空、没有状态事件、写入结果不变（输出 5，`bots.test.ts` 的验收 6）。
  - 找常驻文件不跟出 bot 目录、同一个文件只算一次，frontmatter 读不懂按不常驻并写诊断（输出 6、9，`backend/memory.test.ts`“frontmatter 与读不到（输出 9）”、`bots.test.ts` 的验收 4）。
  - 常驻部分与标签、末行各有上限，写入后按磁盘重算、超了只在结果文字末尾提示，不改文件（输出 7、8，`backend/memory.test.ts`“额度（输出 7、8）”、`bots.test.ts` 的验收 3）。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 9、10、13 小节与 2026-11-30 的决策记录（资源管理器加编辑器、`/reload` 与 `/clear`）；[w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md) 的“决定”（含开发者 2026-12-01 定的：星璃的预设不带记忆种子、常驻上限 32 KiB、常驻记忆照旧不问；bot 目录不在本能力里搬，`user://bots/…` 的别名记为已知限制，搬迁交给状态根数据的统一迁移 [w00043 t27](../../../.agents/works/w00043-neurobot/tasks/t27-state-migrations/README.md)；bot 必须绑定一个 Profile、Profile 不可用 bot 跟着不可用；人设与常驻记忆做成官方槽位 `persona`、`memory`，内容由 `nbook.bots` 只在归属 bot 的会话里提供，摆在哪交给 Profile 作者）；经链接写到还不存在的位置按真实落点授权由 [w00043 t28](../../../.agents/works/w00043-neurobot/tasks/t28-mounted-real-path-auth/README.md) 实现；设计审查第 1、2 轮的处理（同一 Task 的 `evidences/design-review-disposition.txt`、`evidences/design-review-r2-disposition.txt`）。开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。删除 bot 后的根变化与墓碑（输出 1 与已知限制的相关句）：开发者 2026-12-02 的决定（[w00043 t30](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/README.md) 的“决定”2）与 [t30 计划](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/plan.md)第 3 稿；开发者 2026-12-03 批准晋升，逐句核对见 w00043 t30 的 [`evidences/promotion-check-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-check-back.txt)，补测见 [`promotion-tests.txt`](../../../.agents/works/w00043-neurobot/tasks/t30-bot-create-delete/evidences/promotion-tests.txt)。bot 目录搬出 `user://`、`user://bots/…` 别名消失（术语的 bot 目录、已知限制的一条、信任边界的一句、验收 7）：[w00043 t27 的“决定”](../../../.agents/works/w00043-neurobot/tasks/t27-state-migrations/README.md)1 至 3（开发者的），迁移的规则见 [`runtime/state-migrations.md`](../runtime/state-migrations.md)。
- 批准依据：读取导出（输出 5 的一条与 fork 一句）依据开发者 2026-12-03、2026-12-07 在 [w00043 t31](../../../.agents/works/w00043-neurobot/tasks/t31-lyra-profile/README.md) 的决定。
- 批准依据：输出 11、失败表的 `bots.health-check-failed`、`bots.health-watch-failed` 与验收 8依据开发者 2026-12-13 在 [w00043 t36](../../../.agents/works/w00043-neurobot/tasks/t36-bot-health-and-approval/README.md) 的决定 1–4 与两轮实现审查的处理。
- 实现入口：[`backend/scheme.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.ts)（方案 `bots`、写授权）、[`backend/memory.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory.ts)（两个扩展：快照、额度与提示）、[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/backend/plugin.ts)（登记方案与扩展、建容器）、[`plugin.ts`](../../../packages/neuro-book/src/plugins/bots/plugin.ts)（`agent.ownerRoots` 声明）、[`backend/profile.ts`](../../../packages/neuro-book/src/plugins/bots/backend/profile.ts)（岗位 Profile 的模板）、[`backend/create.ts`](../../../packages/neuro-book/src/plugins/bots/backend/create.ts)（建出空的 `memory/`）、[`backend/memory-contract.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory-contract.ts)（读取导出的契约）；`bot://` 的改写与自有根在 [`agent/shared/owner-roots.ts`](../../../packages/neuro-book/src/plugins/agent/shared/owner-roots.ts)；[`health.ts`](../../../packages/neuro-book/src/plugins/bots/backend/health.ts)
- 合同测试：[`backend/scheme.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.test.ts)（输出 1、2，验收 4 的方案部分）、[`backend/memory.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory.test.ts)（输出 5–9）、[`backend/service.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/service.test.ts)（根的变化）、[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（“bots:// 与 bot://”输出 1–4 与验收 1，“新建与删除 bot”里删除后根的 `changed` 与墓碑不挂 `bots://`，“人设与常驻记忆”验收 1–4、6，“读取导出”用例与“星璃岗位”里的 fork 用例守输出 5 的读取导出与 fork 一句）、[`agent/owner-roots.test.ts`](../../../packages/neuro-book/src/plugins/agent/owner-roots.test.ts) 与 [`agent/permissions.test.ts`](../../../packages/neuro-book/src/plugins/agent/permissions.test.ts)（自有根与审批）；验收 5：[`e2e/bots-chat.e2e.ts`](../../../packages/neuro-book/e2e/bots-chat.e2e.ts)、[`e2e/files-explorer.e2e.ts`](../../../packages/neuro-book/e2e/files-explorer.e2e.ts)（“Bot”根）；[`bots-health.e2e.ts`](../../../packages/neuro-book/e2e/bots-health.e2e.ts)
- 批准依据：按在用的聊天授权写入（输出 2）、几场聊天同写一份记忆（输出 11 的副聊天一段、输出 12、13，验收 9–12）见 [`chats.md`](chats.md)。
- 实现入口：[`backend/memory-news.ts`](../../../packages/neuro-book/src/plugins/bots/backend/memory-news.ts)（输出 12 的提醒与补发）；输出 13 的核对在 nb-harness 的 [`kit/tools/write.ts`](../../../packages/nb-harness/src/kit/tools/write.ts)。
- 合同测试：输出 2：[`chats.test.ts`](../../../packages/neuro-book/src/plugins/bots/chats.test.ts)（验收 2、3、6）与 `backend/scheme.test.ts`；输出 11 的副聊天一段、输出 12、13 与验收 9–12：[`memory-reminders.test.ts`](../../../packages/neuro-book/src/plugins/bots/memory-reminders.test.ts)（真实内核、真实 `nbook.agent`）。
- Smoke：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核、真实 `nbook.agent`、本机假端点）
