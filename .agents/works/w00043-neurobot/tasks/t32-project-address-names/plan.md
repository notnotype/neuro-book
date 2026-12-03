# t32 实施计划：Agent 看到的作品地址不用项目 id；中文目录的短名（第 3 稿）

第 3 稿按两份设计审查（[服务端](evidences/design-review-back-sonnet.txt)、[浏览器](evidences/design-review-front-sonnet.txt)）与[处理表](evidences/design-review-disposition.txt)改，逐条去向见末节“设计审查的处理”。

## Context

开发者 2026-12-03 指出 Agent 看到的 `projects://<短名>/` 常是一串 hash（Task README）。查到的原因有两层：

1. **id 进了工具结果。** 会话的资源视图把 `project://<路径>` 改写成 `projects://<主项目 id>/<路径>`（`packages/neuro-book/src/plugins/agent/backend/resources.ts:35-37`），内置工具拿改写结果当显示地址（`nb-harness/src/kit/tools/read.ts:258-260` 的 `globalAddress`、`search.ts:78-82`、`write.ts:34-49`），合同也这样要求（`docs/specs/agent/builtin-tools.md:58` 输出 1“地址都是全局的”、`docs/specs/agent/resources.md:132`“交给模型与工具结果里的地址是全局形式”）。
2. **中文目录的短名没有意义。** 短名是目录名转小写、非 `[a-z0-9-]` 换 `-`，为空用 `project`（`packages/neuro-book/src/server/projects/registry.ts:49-52`，`docs/specs/runtime/projects.md:59` 输出 1），中文目录一律 `project`、`project-2`。`projects://` 的根本身已按短名列出（`files/backend/projects-scheme.ts:93`），只是对中文书没用；它每一项还在 `meta` 里带着 id。

开发状态的会话日志（`packages/neuro-book/.dev-state/agent/sessions/`，2026-12-03 用脚本逐事件分类）：含 `projects://<UUID>` 的事件 37 条，其中工具结果 24 条（`read` 21、`glob` 2、`eval` 1）、`eval` 里的嵌套工具结果 11 条、助手回复 2 条（回复正文里十几个 `[第一卷_第07章_雨夜酒馆.md](projects://c7a8e412-…/正文/…)` 链接）；工具参数里没有一次用 UUID，参数用的都是 `project://`（51 次）。所以实际的害处是：每个地址多 38 个字符的 token（列 100 个文件多约 3800 字符），回复里给用户的链接是 UUID，在浏览器里点不开。

点不开的原因（从代码推断，切片 3 先用探针确认）：`openFromMessage`（`agent/web/session-host.ts:1809-1830`）只特殊处理 `project://`，`projects://…` 原样交给 `deps.openAddress`，编辑器对浏览器不认的方案给“打不开 …：没有 projects://”（`editor/web/area.ts:948`，文案 `editor/locales/zh-CN.json:590`）。同一条路径也让现有会话里主项目文件的**改动标签**点不开：`details.files` 记的是 `projects://<id>/…`（`write.ts:41-42`），点它走 `file.openDiff → openFromMessage`。切片 3 一并修好。

期望：Agent 看到、写进回复的本书地址是 `project://…`；别的书是 `projects://<有意义的短名>/…`；`projects://` 的根列表里本书写 `project://`、各项不带 id；内部比对、权限判定仍以全局地址（id）为准；旧日志里的 `projects://<id>/…` 照旧能读，链接与改动标签在本书的窗口里点得开。

依据：[`agent/resources.md`](../../../../../docs/specs/agent/resources.md)、[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md)、[`harness/host-kit.md`](../../../../../docs/specs/harness/host-kit.md)、[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md)、[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 28、58。

已确认的决定（[Task README](README.md) 的“决定”1–2，答的是[待定问题](questions.txt)）：

- 问题 1 选 A：本书在工具结果与回复里写 `project://`，别的书照模型写的原样（短名或 id）；内部比对仍用 id。
- 问题 2 选 A：中文目录的短名保留汉字（NFKC、转小写、字母数字以外换 `-`、至多 40 字、Windows 保留名加后缀）。
- 问题 3 选 A：已登记项目的短名不重算，要新短名就移出书架再加回。
- 问题 4：审批比对时本书的短名与 id 写法不一致的缺口另开 [t33](../t33-project-short-name-approval/README.md)，本 Task 不做。
- 问题 5 选 A：消息里 `projects://<本窗口的作品>/…` 的链接按 `project://` 打开，别的书给提示。提示的措辞按浏览器审查第 4 条改成不断言那部作品存在（浏览器不查登记表分不出“别的书”与“写错的引用”），见“浏览器打开 `projects://<引用>`”。

## 技术选型

- 短名的字符判定：用 JS 自带的 Unicode 属性正则（`\p{L}`、`\p{M}`、`\p{N}`）与 `String.prototype.normalize("NFKC")`，按字素截断用 `Intl.Segmenter`（Bun 自带），不引第三方库。否决拼音库（例如 pinyin-pro）：词典体积大、多音字会错，中文用户读拼音不如读原字（问题 2 开发者选 A）。
- 链接引用段的解码：用 `@notnotype/nb-markdown` 已导出的 `decodeTarget`（`nb-markdown/src/targets.ts:32`，解不开原样交回；`session-host.ts:17` 已从这个包导入）。
- 其余无通用问题。

## 关键设计

### 出口清单：id 从哪里交给 Agent 或界面

`shown`、`shownText` 见下一节。

| 出口 | 现状 | 本计划 |
|---|---|---|
| `read` 的文件头、目录列表、图片说明、`details`（`eval` 的结构化值） | 全局地址（`read.ts:72,201,205,243-245`） | 拼地址处用 `shown` |
| `read` 的失败文字（含文件服务的 `detail`） | 全局地址（`read.ts:67,197,204,225-230,235,263`） | 失败结果整段 `shownText` |
| `grep`、`glob` 结果行 | 根的全局地址拼路径（`search.ts:131,233-237`） | 拼地址处用 `shown`，`verdictOf` 仍收全局地址 |
| `write` 的结果头与 `details.files` | 全局地址（`write.ts:41-49`） | `shown` |
| `edit` 的引擎文字、摘要、`details.files` | 进引擎前换成全局地址（`edit.ts:93-97,143`） | 引擎内部不变；交出时换，见下文 |
| 审批向导的预览（`PreviewFile.address`） | 全局地址（`preview.ts:38-40,50-56`） | 最后组装时 `shown`；查文件仍用全局地址 |
| 压缩后放回的文件头与 `restored.target` | 全局地址（`compaction/restore.ts:58,66,114,160`） | 文件头与 `target` 用 `shown`，见下文 |
| `shell` 的地址替换失败文字 | 全局地址（`shell.ts:64`） | 这一处 `shownText` |
| `projects://` 根的列表 | `projects://<短名>`，`meta` 带 id（`projects-scheme.ts:93`） | Agent 一侧：本书写 `project://`，各项去掉 `id` |
| 助手回复里的链接 | 模型照抄工具结果 | 随工具结果变成 `project://`；旧消息见“浏览器打开” |
| `@` 引用、资源管理器拖入 | 已是 `project://路径`（conversation.md:92 输出 28） | 不变 |
| 审批判定、规则比对、自有目录 | 展开后的全局地址比对（`nb-harness/src/kit/approval/hook.ts:75-80,159-176,284`） | 不变；本书短名写法的比对缺口归 t33 |
| 会话日志 `session.jsonl` | 存工具结果原文 | 新结果写 `project://`；旧日志不改 |
| 文件服务自己的 `detail` 与诊断 | 服务端拼的 | 服务端不改；进工具结果时经上面的失败文字一行换掉 |

### `packages/nb-harness/src/kit/files/index.ts`：`SessionFiles.present` 与两个辅助

`SessionFiles` 加一个可选字段（不是方法：地址与文字两种换法要出自同一对前缀，往返不变量才好锁）：

```ts
/**
 * 给模型与界面看的写法（host-kit.md 新输出）：全局地址等于 `global` 或以 `global + "/"` 开头时，把这一段写成 `local`。
 * 缺省没有，地址原样。只用于格式化出口；读写、比对、授权一律用 `expand` 的结果。
 */
readonly present?: {readonly global: string; readonly local: string};
```

辅助（同文件导出，套件各处只调它们）：

- `shown(files, address): string`：按上面的规则换一个全局地址；没有 `present` 时原样。
- `shownText(files, text): string`：文字里每处 `global` 后接 `/` 时把 `global/` 换成 `local`，后接其他非地址字符（不是 `[A-Za-z0-9._~-]`）或在结尾时换成 `local`；只用于失败文字与文件头行，不用于文件正文。
- 不变量：对 `global` 下的每个地址 `g`，`files.expand(shown(files, g))` 等于 `g`；不在 `global` 下的地址 `shown` 原样。nb-harness 不认识 `project` 这个名字，注释不写应用名（`app-neutral.test.ts`）。
- 本机参考实现 `local.ts` 的 `LocalFilesOptions` 加同名可选项、原样放进交回的 `SessionFiles`（不另写逻辑），让套件的合同测试与工具测试在真实的参考实现上跑带 `present` 的路径。

### `packages/nb-harness/src/kit/tools/`：各出口

- **成功结果只换拼地址的地方。** `read.ts`：`execute` 拿到全局地址 `address` 后算 `display = shown(files, address)`；`readFile`、`readImage`、`renderSnapshot` 收的 `address` 只用于显示，改传 `display`（`renderSnapshot` 按 `path` 存快照，地址只进文件头，`read.ts:213-217`）；`listOne` 拆成两个参数：`files.list` 用全局地址，`joinAddress` 与 `details` 用 `display`。`search.ts` 结果行与 `glob` 行用 `shown(files, address)`，`verdictOf`（`:234`）仍收全局地址。`write.ts` 的结果头与 `details.files` 用 `shown`。
- **失败结果整段换，一处做。** `tools/index.ts` 的 `builtinTools` 给 `read`、`write`、`edit`、`editReplace`、`grep`、`glob` 套一层：`execute` 交回 `status: "error"` 时 `text` 过 `shownText(files, …)`（`files` 取自 `create` 收到的服务）。这样各工具里用 `${address}` 拼的失败文字与 `failure(located)` 原样拼进的文件服务 `detail`（例如 `workspace-files.ts:156,302,423-435`）都不必逐处改，文件服务也不动。不套 `shell`：它的失败结果带命令输出，不能整段换；只在 `shell.ts:64` 拼 `problem` 时对 `${address}：${located.detail}` 过 `shownText`。`ask` 不涉及地址。
- **`edit`：引擎内部全用全局地址，只在交出时换。** `runEngine` 不改：引擎参数仍是 `globalArgs(mode, args, expanded)`（`edit.ts:143`），`resolveUrl` 拿到的 `url` 是全局地址，`addressOf`、`baselines`（`:99-103`）、`writer` 里的 `baselines.get(address)`（`:134`）、`previewEdit` 的 `targets` 与 `written`（`:178,203-205`）都以全局地址为键，写回与预览的对账不受影响（第 2 稿“进引擎前换成显示形式”会让 `:135` 抛 unexpected、每次预览都成 `edit-no-preview`，已撤回）。交出时：
  - `run`（`:151-167`）里 `outcomes.push` 记 `shown(files, address)`，`details.files` 与 `summary` 随之；
  - 成功时引擎文字里以 `[` 开头的行（文件头 `[地址#标记]`、replace 模式的 `[地址]`）过 `shownText`。引擎的正文行都带行号前缀（`1:…`），不会以 `[` 开头（2026-12-03 用本机参考实现跑 hashline 与 replace 两种模式核对，脚本 `/tmp/w00043-t32/plan3/probe.ts`）；
  - 失败与部分失败（`status: "error"`，含 `Could not find a close enough match in <地址>` 这类引擎文字）走上面的统一失败层。
  - 预览：`previewChanges`（`preview.ts:33-45`）读原文件仍用全局地址，组装 `PreviewFile` 时 `address` 换成 `shown`；`previewWrite`（`:50-56`）同样；失败项的 `targets` 也换。
- **压缩放回**（`compaction/restore.ts`）：放回不经 `read` 工具，`#render`（`:143-163`）直接调 `renderSnapshot`。改为 `readPath` 与诊断 `restore-skipped` 仍用全局地址，交给 `renderSnapshot` 的显示地址用 `shown(files, address)`；`restored.push` 的 `target`（`:114`）也用 `shown`：压缩详情把它显示给用户（`nb-agent-ui/src/vue/stream/AgentCompactionDetail.vue:69`）。`recentFiles` 读 `details.files[].address` 后仍先 `expand`（`:56-58`），`project://` 也能展开。
- **注释**：`write.ts:41` 的“结果记下改写后的全局地址……不必按会话再改写一遍”改成“记下会话写法：主项目的文件是单数地址，界面按会话核对后打开（conversation.md 输出 58）”；`nb-agent-ui/src/tool-formats.ts:37-38` 的 `resultFiles` 注释同样改；`agent/shared/addresses.ts:6` 那句改成“`project://` 不在这里：服务端改写成 `projects://<作品 id>`；浏览器打开 `project://` 前核对会话的作品，`projects://<本窗口作品>/…` 按 `project://` 打开（session-host.ts 的 `openFromMessage`）”。
- `details.files` 的其他消费者不受影响（服务端审查第 8 条核对过）：`compaction/restore.ts:56` 先 `expand`；`bots/backend/memory.ts:499` 的 `wroteResident` 比的是 bot 的自有根，不在主项目下，`shown` 不改它。

### `packages/neuro-book/src/plugins/agent/backend/resources.ts`：NeuroBook 的 `present` 与根列表

- `present` 在 `sessionFiles`（`:178`）里造，不进 `sessionResources` 与公开的 `SessionResources`（那是 `agent.tools` 工厂的 `services.resources`，属插件公开面）：`context.project` 有值时给 `{global: \`projects://${context.project}\`, local: "project://"}`，没有时不给。三个调用方（`builtin/index.ts:49`、`eval/tool.ts:291`、`filesFor` `:184`）都经 `sessionFiles`，覆盖面相同。
- 只认主项目 id，不查登记表，所以同步。为什么本书写单数地址也稳：主项目写在不可改的会话头（`nb-harness/src/kernel/session/session.ts:550-558` 深冻结），fork 继承（`session.ts:742`），子代理继承（`agent/backend/subagents/tools.ts:354`），换 Profile 不变；所以同一棵会话树里 `project://` 始终指同一本书。
- **`projects://` 根列表（Agent 一侧）**：`sessionFiles` 同时包一层 `list`：地址展开后是 `projects://` 根、结果是 `VirtualListing` 时，每一项去掉 `meta.id`；`meta.id` 等于 `context.project` 的那一项 `address` 改成 `project://`。读根（`read.ts:239-241` 的 `renderVirtual`）与 `eval` 的 `details.entries` 都随之。文件服务的虚拟根（`projects-scheme.ts:89-95`）不改，浏览器与 `projects-scheme.test.ts:94` 不受影响。
- 别的书不改写（模型写 `projects://<短名>/…` 就照样显示短名；写 id 就显示 id）。把别的书的 id 换成短名要查登记表（异步），收益小，不做。
- `searchExcludes`（`resources.ts:166-169`）不用改：它收的仍是全局地址。

### `packages/neuro-book/src/server/projects/registry.ts`：短名规则

`shortNameBase(directory)` 改为：

1. 取目录名，`normalize("NFKC")`，转小写；
2. 字母（`\p{L}`）、组合符号（`\p{M}`）、数字（`\p{N}`，含 Nd、Nl、No）与 `-` 留下，其余（空格、标点、`_`、`#`、`%` 等）换成 `-`，合并连续的 `-`，去掉首尾 `-`；
3. 按字素（`Intl.Segmenter`）累加，加上下一个字素就超过 40 个码点时停，组合符号不会和它的基字符分开；截完再去尾部 `-`；
4. 为空用 `project`。

第 2 稿只留 `\p{L}`、`\p{Nd}`，“二〇二四年稿”会成 `二-二四年稿`（“〇”是 Nl），泰文、天城文的元音符号（M）被切碎（服务端审查第 4 条，`/tmp/w00043-t32/review/scratch/sn.mjs`）。按新规则复跑（`/tmp/w00043-t32/plan3/sn3.mjs`）：`二〇二四年稿`、`สวัสดี`、`हिन्दी` 原样，`我的小说 (终稿)` → `我的小说-终稿`，`ＣＯＮ` → `con`，`COM¹` → `com1`，`②部曲` → `2部曲`，`📚` → `project`。

`uniqueName` 把 Windows 保留名（`con`、`prn`、`aux`、`nul`、`com1`–`com9`、`lpt1`–`lpt9`）当作已占用，得到 `con-2`：短名是日志目录名（`src/project/config.ts:51`，`<状态根>/logs/projects/<短名>/`），现规则对英文目录 `con` 就有这个问题。函数头注释（`:48`）随规则改。

约束核对：

- 地址：`projects://<短名>/` 的第一段要过 `pathProblem`（`files/shared/resource.ts:59-70`）：不含 `/`、`\`、NUL，不是 `.`/`..`，不像盘符；新规则只出字母、组合符号、数字与 `-`，都满足。不含空白，shell 的地址替换（builtin-tools.md 输出 19“到空白结束”）与 Markdown 链接都不用转义；不含 `#`，`[地址#标记]` 的文件头不歧义。
- 地址栏：`projectUrl` 已 `encodeURIComponent`（`plugins/projects/shared/project-url.ts:7`），`resume` 的 302 也走它（`backend/last-opened.ts:75`）。
- 日志：目录名与 `[project <短名>#<代次>]` 前缀（`server/projects/manager.ts:555`）可以是中文。
- 解析：`resolve` 先比 id 再比短名（`registry.ts:193`）；一个目录名恰好是别的项目的 UUID 时按 id 先命中，与现在相同。

### 已登记项目的短名：不重算

登记表里已有的短名不动（projects.md 输出 1“短名登记后不变”照旧）。要换新短名的用户把作品移出书架再加回：输出 15 已规定“移出后再登记该目录，按身份文件里的 id 得到同一 id 与新的短名”，不写新代码，业务代码不写兼容迁移，也不挂 t27。

CHANGELOG 与交付说明写明这条做法的后果（服务端审查第 9 条）：

- 移出要求作品已停下，开着的会被拒（`project-running`，`server/projects/manager.ts:351`），要先关掉它的全部窗口、等宽限期过去；
- 旧短名的书签 `/?project=<旧短名>` 与别处写下的 `projects://<旧短名>/…`（bot 记忆、笔记）都指不到了：id 不变，但短名换了；
- 日志目录按新短名另起，旧的 `<状态根>/logs/projects/<旧短名>/` 留着不删（`src/project/config.ts:51`）；
- 加回后在书架上的位置可能变（推断，按登记表的先后，实施时在书架上看一次再写进 CHANGELOG）。

### `packages/neuro-book/src/plugins/agent/web/`：浏览器打开 `projects://<引用>`

服务端照旧能读写旧日志里的 `projects://<id>/…`（`resolve` 按 id 先比，`registry.ts:193`），不改。浏览器改 `openFromMessage`（`session-host.ts:1809-1830`）：

- **本窗口作品的短名从哪来。** `SessionHostDeps`（`:206-214`）只加一个只读字段 `projectName: string | null`，取自 `WindowProject.project.name`（`src/shared/projects.ts:165-170`；`plugin.ts:208` 已 `require(windowProjectKey)`，`:253` 取 id 处一并取 `name`），不新开往返。`project` 字段与其余吃 `project: string | null` 的地方（`session-list.ts`、`permission-page.ts`）不动。要补的构造点：`plugin.ts:513` 的 `hostDeps`、`session-host.test.ts:131` 的 `harness` 缺省值、`conversation.llm.test.ts:47`。
- **比较。** `globalOf(address)` 之后，`target` 以 `projects://` 开头且窗口绑定了作品时：取 `://` 之后到第一个 `/`（或 `#`、`?`、结尾）的那一段作引用，用 `decodeTarget` 解一次，与 `deps.project`（id）、`deps.projectName`（短名）**精确**比较。不转小写、不做 NFKC：服务端 `resolve` 是精确相等（`registry.ts:193`），两边判定不能分叉。余下部分（含编码、`#L3`、`?x`）原样拼到 `project://` 之后，不再解码，与现有 `project://` 链接走同一条路，免得把 `%25` 之类解两次。
  - 解码的必要性：浏览器审查第 1 条用 marked 单独渲染得到百分号编码的 `href`；但 NeuroBook 宿主下的展示器交出的是原文（`plugins/markdown/web/components/MarkdownDisplay.dom.test.ts:151-157`，`project://设定/甲.md` 的 `href` 与 `activate` 的 `target` 都是原文）。两种都可能出现（模型也可能自己写编码过的链接），所以解一次再比；测试两种都覆盖，并在展示器上锁住现状（见切片 3）。
- **命中本窗口作品**：直接 `deps.openAddress("project://" + 余下)`，不读会话头、不比会话的作品。`projects://<本窗口作品>/…` 是写明了哪本书的地址，与消息属于哪个会话无关；若改写后递归进现有的 `project://` 流程，别的作品的会话（fork 来的、bot 会话）里指向本书的链接会被说成“属于另一部作品”，没有作品的会话里会被说成“不属于任何作品”，还白多一次 `remote.header`。
- **引用后面没有路径**（`projects://雾港`、`projects://雾港/`）：不改写，原样交给 `deps.openAddress`（与现状相同，编辑器说明打不开）。窄场景，不另加文案。
- **引用对不上本窗口的作品**（别的书、写错的短名、已移出的书、旧日志里已不存在的 id）：不打开，提示新文案 `reference.notThisProject`：“这个文件不在当前打开的作品里。”（en-US 同义）。不说“属于另一部作品，到那部作品的窗口里打开”：浏览器分不出那部作品在不在，给了做不到的指示；为区分它去查登记表不值。
- **窗口没有绑定作品**：不打开，提示新文案 `reference.projectLinkNeedsProject`：“这条链接指向作品里的文件，先打开那部作品。”。不交给编辑器：编辑器对 `projects://` 给的是“打不开 projects://%E9…：没有 projects://”，用户读不懂（`editor/locales/zh-CN.json:590`）。
- 现有 `project://` 的分支（会话头核对，`reference.otherProject`、`reference.noProject`，`agent/locales/zh-CN.json:954-955`）不动。
- 这条改动同时让旧会话里主项目的改动标签（`file.openDiff` 的 `path` 是 `projects://<id>/…`）在本书的窗口里打得开。
- `openFromMessage` 的 JSDoc（`:1805-1808`）补一句 `projects://` 的处理。

## Spec 与文档改动

- `agent/builtin-tools.md`：输出 1 改为“主项目的文件写 `project://`，其余是全局地址；同一棵会话树里都指同一个文件”（planned）；实现合同 160 行 `edit` 那条改成“引擎内部用全局地址（基线、写回与预览按它对账）；交出时文件头行、摘要与 `details.files` 换成会话写法，失败文字整段换”。
- `agent/resources.md`：输出 21 改成 `details.files` 记会话写法，并写明“消费者比对这些地址时，主项目的文件是 `project://`，不是全局地址”（planned）；新增一条：Agent 读 `projects://` 的根，本书那一项写 `project://`，各项不带项目 id（planned）；“边界与兼容”132 行改；已知限制加两句：别的会话读到这个会话日志里的 `project://`，指的是日志所属会话的书；失败结果里夹带的文件片段若恰好含本书的全局地址，也会写成 `project://`。
- `harness/host-kit.md`：`SessionFiles` 加 `present?`，新增输出 13：换法、只用于格式化出口、往返不变量（planned）；“接口形状”一节补字段。
- `runtime/projects.md`：输出 1 的短名规则（planned）；术语“短名”去掉“中文目录名的短名是 `project`”；场景 1 加“中文目录名得到中文短名、Windows 保留名加后缀”。
- `agent/conversation.md`：输出 58 第一条（改动标签“用工具结果里记下的全局地址”）改成“记下的地址”；单列一条 `projects://<引用>`：“指写明的那部作品，与会话属于哪部作品无关，不读会话头；引用是本窗口作品的 id 或短名时打开，对不上时不打开并提示不在当前作品里，窗口没有绑定作品时提示先打开作品”（planned）；验收 13 追加对应场景（含旧会话的改动标签）。
- 不改：`agent/permissions.md`、`workspace/resources.md`（Task README 的“合同”里预计的写入接口改动随权限比对一起挪到 t33）；`agent/contributions.md`（`present` 不进公开的 `SessionResources`）；`files/backend/projects-scheme.ts` 的根说明（`DESCRIPTION`）。
- `packages/neuro-book/CHANGELOG.md` 的 Unreleased：工具结果里本书写 `project://`、根列表不再给 id；中文目录的短名；已登记的书移出再加回换新短名及其后果（见上）；旧消息里本书的 `projects://` 链接与改动标签在本书窗口里打得开。

## 切片

1. **短名规则**：`registry.ts` 与下列以“中文目录得 `project`”为前提的断言：
   - `src/server/projects/registry.test.ts:82`（用例名）、`:85`（`我的小说`）、`:271`（`半成品`）；新增 `二〇二四年稿`、泰文一例、`我的小说 (终稿)`、`ＣＯＮ` 与英文 `con` 得 `con-2`、超长中文按 40 截；
   - `src/server/projects/projects-capability.test.ts:178-179`（`长夜`）；
   - `src/plugins/projects/projects.test.ts:461-462`（`新书`）、`:484`（`第二部`、`第三部` 得 `project`、`project-2`）；
   - `src/server/browser-bootstrap.test.ts:74-75`（`雾港` 断言短名 `project`，注释“界面上不该出现它”一并改）；
   - `e2e/projects.e2e.ts:168`（`?project=project` 改成 `雾港` 的 `encodeURIComponent` 形式）与 `:170`（`data-workbench-project` 改成 `雾港`）。
   提交边界：Spec projects.md 同提交。验证：`bun test src/server/projects/registry.test.ts src/server/projects/projects-capability.test.ts src/plugins/projects/projects.test.ts src/server/browser-bootstrap.test.ts`（包目录下），e2e 只跑 `projects.e2e.ts`。
2. **`present` 与各出口**：
   - nb-harness：`kit/files/index.ts`（字段与 `shown`、`shownText`）、`kit/files/local.ts`（透传）、`kit/testing/files-contract.ts`（新用例，见验收映射）、`kit/files/local.test.ts`（合同夹具给 `present: {global: "work://home"…}` 一类与夹具的 `writable`、`singular` 对得上的一对）、`kit/tools/{index,read,search,write,edit,preview,shell}.ts`、`kit/compaction/restore.ts`；`kit/tools/edit.test.ts` 加一组用带 `present` 的本机参考实现跑：写回成功、部分失败（`:147-163` 那种两文件一成一败）、审批预览各一条，断言文件真被写、结果文字与 `details.files` 是单数写法、预览没有 `edit-no-preview`；`read`、`search`、`write` 的测试各加一条单数写法的断言；`kit/compaction/restore.test.ts` 加一条文件头与 `target` 是单数写法。
   - neuro-book：`agent/backend/resources.ts`（`sessionFiles` 的 `present` 与根列表）；`builtin-tools-project.test.ts` 的 `scene()`（`:85`）把 `context.project` 从短名 `"book"` 改成 `h.project.id`（真实 UUID，`server/testing/projects.ts:104`），并交回 id；`:159-185` 的断言改成 `[project://a.md#…]`、`project://a.md`、`project://新/章.md`，加：`write`、`edit` 的结果与 `details.files`、审批预览（`previewChanges`）、`read project://不存在.md` 与 `read project://.nbook/project.json` 的失败文字、`shell` 的 `cat project://.nbook/project.json`（`:184`）失败文字、`read projects://` 的根列表（本书一行是 `project://`）——全部断言不含这个 UUID；同文件“项目规则文件”一组也用 `scene()`，改成 id 后走 id 解析（`registry.ts:193`），预期不受影响，跑整个文件确认；`resources.test.ts`：`:541` 的合同夹具用带作品的会话（`open` 的第三个参数，`:130-131`，`:219` 已这样用），让 `present` 在 NeuroBook 的实现上过合同，`:212` 旁加 `sessionFiles(...)` 的 `present` 往返与没有作品时不给 `present`。
   - 注释：`write.ts:41`、`nb-agent-ui/src/tool-formats.ts:37-38`、`agent/shared/addresses.ts:6`。
   提交边界：Spec builtin-tools.md、resources.md、host-kit.md 同提交。验证：nb-harness `bun test src/kit`（包目录下，含 `app-neutral.test.ts`、`architecture.test.ts`）；neuro-book `bun test src/plugins/agent/builtin-tools-project.test.ts src/plugins/agent/resources.test.ts src/plugins/agent/builtin-tools.test.ts`；e2e 只跑 `agent-conversation.e2e.ts`。
3. **浏览器打开 `projects://<引用>`**：先在开发服务上点一次旧消息里的 UUID 链接与一个主项目文件的改动标签，确认现在打不开（记下编辑器的提示）。改 `session-host.ts`、`plugin.ts`、两个测试构造点、`agent/locales/{zh-CN,en-US}.json`（两个新键）、`openFromMessage` 的 JSDoc。测试：
   - `session-host.test.ts`“打开消息里的文件”（`:2626`）加用例：窗口作品的 id、汉字短名原文、汉字短名的 `encodeURI` 形式、带 `#L3` 的编码形式，各打开 `project://…`（余下部分原样）；会话属于别的作品与会话没有作品时，指向本窗口作品的 `projects://` 照样打开；命中时 `remote.header` 调用次数为 0（参照 `:1664` 的 `counting` 包一层计数）；引用对不上给 `reference.notThisProject`、窗口没绑作品给 `reference.projectLinkNeedsProject`，都不打开；没有路径时原样交出；`file.openDiff` 的 `path` 为 `projects://<窗口作品 id>/…`（旧日志的改动标签）打开 `project://…`。
   - `plugins/markdown/web/components/MarkdownDisplay.dom.test.ts` 在 `:151` 那条旁加 `[x](projects://雾港/正文/a.md#L3)`：是引用小块，`activate` 交出的 `target` 与 `href` 照实断言（现状推断是原文）。它锁住“展示器交给宿主的是什么”这个前提；会话宿主不是 DOM 测试，两半用同一个字面量接上。
   - 变异：删掉解码、删掉短名比较、把命中分支改成递归进 `project://` 流程，各一次，对应用例必须变红。
   验证：`bun test src/plugins/agent/session-host.test.ts`、`bunx vitest run src/plugins/markdown/web/components/MarkdownDisplay.dom.test.ts`（包目录下），agent 插件的文案键测试按 `bun run test:affected --since master` 挑到的跑（新键要两种语言都有）。

## 验收映射

新条目编号在 Spec 末尾追加，实施时补实际编号。

- `runtime.projects` 输出 1（短名规则）→ `registry.test.ts`“短名”用例、`projects-capability.test.ts`（`长夜`）、`projects.test.ts`（`create` 的中文书名）、`browser-bootstrap.test.ts`（`雾港`）；场景 1、`runtime.browser-host` 场景 12 → `projects.e2e.ts` 中文目录用例。
- `harness.host-kit` 新输出 13（`present` 的换法与往返）→ `kit/testing/files-contract.ts` 新用例：有 `present` 时，`global` 下的地址 `shown` 后再 `expand` 得原地址、`global` 本身换成 `local`、不在 `global` 下的原样、`shownText` 只换后接 `/` 或非地址字符的那几处；没有 `present` 时一律原样。由 `kit/files/local.test.ts`（本机参考实现）与 `resources.test.ts:541`（NeuroBook 的实现，带作品）各跑一遍。
- `agent.builtin-tools` 输出 1、9（`write`）、14（搜索结果）、`edit` 结果与实现合同的 `edit` 条 → `builtin-tools-project.test.ts`（真实项目子进程、真实 UUID，断言不含 UUID）；`edit` 的写回、部分失败与预览对账 → `kit/tools/edit.test.ts` 带 `present` 的一组。
- `agent.resources` 输出 21（`details.files`）、新条（根列表）→ `builtin-tools-project.test.ts`；压缩放回 → `kit/compaction/restore.test.ts`。
- `agent.conversation` 输出 58 第一条与新条、验收 13 追加 → `session-host.test.ts`；展示器交出的 `target` → `MarkdownDisplay.dom.test.ts`。

## 验证

- 单测与合同测试按切片列出的文件；收口 `bun run test:affected --since master`（切片会先提交，不加 `--since` 会“没有要运行的测试”）。
- e2e 合入前跑一次，两个文件：
  - `packages/neuro-book/e2e/projects.e2e.ts`：中文目录登记后的地址栏与 `data-workbench-project`（切片 1）。
  - `packages/neuro-book/e2e/agent-conversation.e2e.ts`：经审批向导改 `project://` 文件（`:336` 起）、`eval` 里 `read` 与 `edit` 的卡片（`:1207-1225`），走的是切片 2 改过的 `edit`、预览与 `read` 出口。e2e 里没有断言 `projects://<id>` 文字的地方（2026-12-03 grep `projects://` 在 `e2e/` 下零命中），所以不预期改断言，跑它只为防出口改动带坏流程。
  - 两份开工前先在起点上各跑一遍记基线。实施中只重跑改到的那个：切片 1 后 `projects.e2e.ts`，切片 2 后 `agent-conversation.e2e.ts`；切片 3 不跑 e2e。
- 真实页面（开发服务）：让 Agent 对一本中文目录的样本书 `glob`、`read`、`edit`、`read projects://`，看工具卡片、审批预览、回复链接与改动标签都是 `project://…` 且点得开；点一条旧消息里的 `projects://<UUID>/…` 链接与一个旧的主项目改动标签，在那本书的窗口里打得开；点一条 `projects://<汉字短名>/…` 链接（不能只点 UUID 的）；在没绑作品的窗口与别的书的窗口里各点一次看提示；新登记一个中文目录，看书架打开后的地址栏。
- 未验证边界：别的会话读到的 `project://`（已知限制）；失败文字里夹带的文件片段恰好含本书全局地址时被一起换掉（已知限制，推断罕见）。

## 不做与风险

- 不做：审批比对的短名与 id 写法，见 [t33](../t33-project-short-name-approval/README.md)。
- 不做：把别的书的 `projects://<id>` 改写成短名（要查登记表；模型自己写的地址照样显示）。
- 不做：改文件服务的失败说明（`detail`）与诊断；进工具结果时由失败文字那一层换。
- 不做：“重命名短名”（projects.md 目标与非目标已写为后续范围）；已登记项目的短名重算。
- 不做：浏览器为区分“别的书”与“写错的引用”查登记表。
- 风险：`shown` 只在成功结果的格式化出口调用，漏一处就还会露出 id。兜底：失败结果在 `builtinTools` 一层统一换；成功出口由 `builtin-tools-project.test.ts` 用真实内置工具、真实项目子进程与真实 UUID 逐个工具断言结果文字不含 UUID（含 `read projects://`）；实施时核对这条测试覆盖到出口表里的每一行。
- 风险：短名变得可读以后，模型写 `projects://<本书短名>/…` 的机会可能变多，撞上 t33 的缺口（拒绝规则 `project://…` 拦不住这种写法）。本 Task 让工具结果与根列表里的本书地址都是 `project://`，模型照抄的来源变少，抵消一部分（推断）；缺口本身等 t33。
- 风险：模型在一个会话里读到另一个会话日志的 `project://`，会理解成自己的书。记已知限制。

## 设计审查的处理

服务端（[design-review-back-sonnet.txt](evidences/design-review-back-sonnet.txt)）：

1. `edit` 让引擎拿显示写法会让写回与预览全坏 → “`kit/tools/`：各出口”的 `edit` 条（引擎内部不变、交出时换），Spec 改动 builtin-tools.md 实现合同；切片 2 的 `edit.test.ts` 带 `present` 一组。
2. 出口漏了压缩放回、`shell` 的失败文字、文件服务 `detail` → 出口清单补三行；`shownText` 与 `builtinTools` 的统一失败层、`shell.ts:64` 单独一处、`restore.ts` 一条；切片 2 的失败文字断言。
3. 测试把短名当 id、`present` 的合同没有实现会跑、路径写错 → 切片 2 的 `scene()` 改用 `h.project.id`；合同用例由本机参考实现（`local.ts` 透传 `present`）与 NeuroBook 带作品的夹具各跑一遍；路径改成 `kit/testing/files-contract.ts`。核对时发现 neuro-book 已在 `resources.test.ts:541` 跑这份合同（审查说没有调用方不准），但那份夹具没有作品，`present` 仍不会被测，所以改夹具。
4. 字符类漏 Nl 与 M → 短名规则第 2、3 步（`[\p{L}\p{M}\p{N}-]`、按字素截断）；切片 1 新增的用例。
5. 漏列旧断言 → 切片 1 补 `registry.test.ts:271`、`projects-capability.test.ts:178-179`、`projects.test.ts:461-462`，另补核对时找到的 `browser-bootstrap.test.ts:74-75`；验证命令加这两个文件。
6. `present` 不进公开的 `SessionResources` → NeuroBook 的 `present` 一节（在 `sessionFiles` 里造）；Spec 改动的“不改 contributions.md”。
7. 根列表里本书没标、还带 id → NeuroBook 一节的“`projects://` 根列表”；出口清单一行；resources.md 新条；切片 2 的断言。
8. `details.files` 的消费者与过期注释 → “`kit/tools/`：各出口”的注释与消费者两条；resources.md 输出 21 加给消费者的交代。
9. “移出再加回”的后果 → “已登记项目的短名：不重算”的后果清单；CHANGELOG 一条。

浏览器（[design-review-front-sonnet.txt](evidences/design-review-front-sonnet.txt)）：

1. 引用段可能是百分号编码的 → “浏览器打开”的“比较”条（只解第一段、精确比较、余下原样）；核对时发现 NeuroBook 宿主的展示器现交出原文（`MarkdownDisplay.dom.test.ts:151-157`），两种形式都测。
2. 本窗口作品的短名从哪来 → “浏览器打开”的第一条（`projectName` 取自 `WindowProject.project.name`）与要补的三个构造点。
3. 命中后不再读会话头 → “命中本窗口作品”条；没有路径时的处理一条；conversation.md 输出 58 单列一条；切片 3 断言 `header` 调用次数为 0。
4. 两处提示文案 → “引用对不上”“窗口没有绑定作品”两条与两个新文案键；Context 里对决定 5 措辞的说明。
5. 测试会空过第 1 条 → 切片 3 的测试清单（编码形式、`#L3`、展示器一半、`header` 计数、旧改动标签）与三处变异。
6. 旧说法没一起改 → 注释三处（`tool-formats.ts`、`addresses.ts`、`write.ts`）；conversation.md 输出 58 第一条；Context 与切片 3 写明旧改动标签点不开的原有问题随之修好、验收覆盖。
