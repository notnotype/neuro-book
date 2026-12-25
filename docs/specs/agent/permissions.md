---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.permissions
owners:
  - nb-harness
  - packages/neuro-book/src/plugins/agent/backend/permissions
---

# Agent 的权限规则

## 目标与非目标

用户按工具、参数、路径、命令写放行、询问、拒绝的规则，规则先于审批模式生效；`discuss`、`plan` 模式的闸门也在这里判定。只写会话自有目录的调用在任何模式下都不问；每次询问与放行都带来源，界面据此写明为什么问、为什么没问。工具与命令语言都不写死：规则只看工具 id、参数与工具交出的判定对象，所以第三方工具、将来跑 PowerShell 的 `ssh` 工具、`image-gen` 的提示词关键词都能写规则。

不承诺：

- **规则不是安全边界**：它覆盖模型通常的写法，不防刻意绕过。例如 `git push *` 不命中 `git -c x=y push`。要隔离用操作系统沙箱，本能力不做。记住的放行规则同样只按命令行判断：已知还能绕过的有 `cd tmp://x && git status`、`git -C tmp://x status`（`git` 读那个目录里模型免问写下的 `.git/config`，可执行其中的程序），放行写入下作品里的同类配置，`trap`、`alias` 的正文，裸变量名的算术把上一次调用留下的值当表达式再算，包装命令（`timeout`、`nice`）参数里的通配符，命令名带花括号时拒绝规则按原文包含比对（`{git,push} origin main` 不命中 `git push *`），条件表达式与下标、切片里把值当算术再算一次的写法（`[[ 1 -eq HOME=1 ]]`、`(( _ ))`、`${a[$(<f)]}`，只能改成整数），以及记住的前缀里还没列进“太宽”的、靠参数就能执行别的程序的命令。这一类以后再发现的同样按已知限制记，不改判定。
- 第一版不开放贡献点：匹配器类型与方言是代码里的表，第三方插件不能新增。
- **“以后都允许”的范围很大**：它记进用户规则的是整个工具，对所有书、所有会话、永久有效（没有更细的 `remember`，只有命令类的审批有，输出 18），审批卡上不另写说明。例如批准一次 `canon_write` 并点“以后都允许”，之后任何会话写任何一本书的设定都不再问。
- **没有所属书时的必填声明只挡漏写**：书名写错（`unknown-project`）要查书库，仍在批准之后才失败；第一次失败的文字是通用的参数错误，不带已登记的书。已有的、没有所属书的会话升级之后，下一次请求会多一条“工具变了”的提示（输出 29）。

## 术语与参与者

- **规则**：一条 `{tool, when?, action, reason?}`。
- **层**：规则的来源，用户层、项目层、会话层。
- **判定对象**：工具从参数算出的、规则要看的东西（路径、命令、主机）。
- **方言**：把一种命令语言拆成单条命令的解析器（不判断只读，见输出 16）。
- **看不懂**：方言不能完整解析的命令。
- 审批模式见 [`harness/runtime.md`](../harness/runtime.md) 输出 39；Agent 模式见 [`agent/modes.md`](modes.md)。
- **自有目录**：会话本来就能写、属于它自己的地方，由宿主按会话给（布局的 `own`，[`harness/host-kit.md`](../harness/host-kit.md) 输出 10）。NeuroBook 里是这个会话的 `session://`（不含宿主写的 `attachments/`、`artifacts/`、`jobs/`，名字不分大小写，[`agent/resources.md`](resources.md) 输出 4）与 `tmp://`。判法见输出 26。有归属的会话另加归属插件登记的自有根（[`agent/resources.md`](resources.md) 输出 22）：bot 的主对话多一个 `bot://`，不含 `bot://persona.md`（[`bots/memory.md`](../bots/memory.md) 输出 3、4）。
- **来源**：一次询问或放行是哪一步、哪一条给出的（`cause`），形状见输出 27。

## 输入与前置条件

```ts
type Rule = {tool: string; when?: Matcher; action: "allow" | "ask" | "deny"; reason?: string};
type Matcher =
    | {all: Matcher[]} | {any: Matcher[]} | {not: Matcher}
    | {type: "arg"; path: string; op: "eq" | "glob" | "regex" | "contains" | "keywords"; value: string | string[]}
    | {type: "path"; glob: string; access?: "read" | "write"}
    | {type: "command"; pattern: string}
    | {type: "subject"; kind: string; glob: string};

type Subject =
    | {kind: "command"; dialect: string; text: string}
    | {kind: "path"; access: "read" | "write"; address: string}
    | {kind: string; value: string};
```

| 层 | 来源 | 可写的动作 |
|---|---|---|
| 用户层 | 设置 `nbook.agent/permissionRules`（只在用户层） | 放行、询问、拒绝 |
| 项目层 | `project://.nbook/permissions.json`，内容是规则数组 | 询问、拒绝 |
| 会话层 | “本会话都批准”（[`harness/runtime.md`](../harness/runtime.md) 输出 39 的 `approvalRemembered`） | 放行 |

工具实现声明 `subjects(args)`，缺省没有。内置工具交出的对象见 [`agent/builtin-tools.md`](builtin-tools.md)。

## 输出与可观察行为

### 判定

1. 每次工具调用按下面的顺序判定，取第一个成立的：
   1. 规则结果是拒绝：拒绝。
   2. 模式闸门（[`agent/modes.md`](modes.md)）判定这次调用算写：按 `modeWriteAction` 拒绝或询问。这个询问不被放行规则与 `yolo` 改变。
   3. 规则结果是放行：放行。
   4. 规则结果是询问：询问；`yolo` 下放行。
   5. 只写自有目录（输出 26）：放行，在任何 Agent 模式、任何审批模式下都算。
   6. 按审批模式：`effect` 是读放行；`ask` 询问；`allow-writes` 写放行、执行询问；`auto` 见输出 19；`yolo` 放行。
2. 规则结果按层算：每层内从上到下第一条命中；再合并，取第一个成立的：任一层拒绝；会话层放行；任一层询问；用户层放行；没命中。
3. `tool` 是工具 id 或给模型的名字的通配（`*` 匹配任意字符），`shell` 与 `nbook.agent.shell` 都算；第三方与 MCP 工具同样写。
4. `reason` 写进给模型的拒绝文字；没写时拒绝文字不带命中的条件。
5. 算不出来时（匹配器类型未知、抛错、判定对象取不到、工具提供方激活失败），拒绝与询问规则算命中，放行规则不算，写诊断 `permission-rule-unevaluable`。
6. 项目规则文件由宿主直接读（`.nbook/` 不经 Agent 的文件权限）。不存在时项目层为空；解析或校验不过时写诊断 `permission-rules-invalid`，这一层对写与执行的调用按询问算，读不受影响。项目层的放行规则不生效，写诊断 `permission-allow-ignored`。规则每次判定时读，改了下一次就生效。
7. 写 `user://`：规则结果不是拒绝时一律按询问算，放行规则、会话层与放行写入都不免，`yolo` 下放行。免得模型在放行写入下改掉用户设置里的规则。项目的 `.nbook/` 是控制目录，Agent 的文件工具本来就碰不到。写入总要问的根由宿主布局的 `confirmWrites` 给（NeuroBook 是 `["user://"]`，[`harness/host-kit.md`](../harness/host-kit.md) 输出 10）。取不到判定对象的写入或执行（提供方激活失败、`subjects` 抛错）在宿主布局有写入总要问的根时同样按询问算，来源 `confirm-writes`。

### 判定对象与匹配

8. `path` 对象的 `address` 是展开后的全局地址，规则里带方案的 `glob` 也先展开，所以 `project://a/*` 与全局写法等价；不带方案的（`**/.env`）原样比对。写重定向的相对路径从工作目录算，磁盘路径原样比对。区分大小写，不跟随符号链接。展开失败算“算不出来”；这个会话里确定没有这个根（没有作品时的 `project://`、不归属登记它的插件时的单数地址，展开得 `no-project`、`no-owner-root`）时这条路径条件不匹配，不算“算不出来”；调用里没有这条条件要的访问（`access`）的路径、也没有算不出来的路径时同样不匹配，不必先展开。有作品的会话里，本书的短名写法（`projects://<短名>/…`）展开成与 `project://` 相同的全局地址（[`agent.resources`](resources.md) 输出 1），规则与免问写入的判断对三种写法一致；规则里把本书写成精确的短名（`projects://<短名>/…`）时，在本书会话里对三种写法同样生效。已知限制：没有作品的会话经全局地址（`projects://<作品 id>/…`）写作品不受带 `project://` 的规则约束，要拦就写全局地址的规则；别的作品用短名写（`projects://<别的书的短名>/…`）时按字面比，与 id 写法不等价；规则的作品段用通配或花括号写短名（`projects://bo*/…`）时，在本书会话里不再匹配本书的短名写法（地址已改写成 id 形式）；短名表里查不到主项目时不改写，短名写法绕过规则，直到下一次打开会话时的读更新了表；第一次审批早于首次读完成时同样不改写，窗口是一次模型往返；一次重读恰好落在审批与执行之间时，两边仍可能一时取到不同的表。设定工具与 `canon` 对象的方法的 `project` 参数（[`canon.agent-tools`](../canon/agent-tools.md) 输出 27）是模型写的字面字符串：`arg` 规则与 `subject` 规则（`kind` 为 `project`，同一份 Spec 输出 30）按字面比，短名与 id 写法不等价。作品层的规则文件只读会话所属作品的 `.nbook/permissions.json`，所以带 `project` 写别的书时，那本书里按工具名写的拒绝与询问规则不生效，与文件类工具经 `projects://` 写别的书的限制同类。一次调用里有改工作目录的命令（`cd`、`pushd`、`popd`，含 `$(...)` 与子 shell 里的）时，这次调用里相对路径的写重定向都算“算不出来”：带路径条件的规则按输出 5 算，这次调用不算只写自有目录；带方案的与磁盘路径照常。写重定向的目标以未加引号的 `~` 开头（`~/f`、`~user/f`），或带未加引号的通配符（`*`、`?`、`[...]`）时，shell 会把它展开成别的路径，同样算“算不出来”；开头的 `./` 去掉再算。`shell` 每次调用都从工作目录起，不跨调用保留 `cd`，所以只看这一次调用。
9. 规则需要判定对象（`path`、`command`、`subject` 匹配器）而工具提供方还没激活时，先激活再判定；只看工具名与 `arg` 的规则不触发激活。不是读的调用总取判定对象：模式闸门、“只写自有目录”（输出 26）、写入总要问的根（输出 7）与 `yolo` 记下略过的询问（输出 27 的 `overrode`）都要它；放行写入与 `yolo` 下取对象只是把执行时本来就要做的激活提前。取的时候提供方没激活就先激活（[`agent/contributions.md`](contributions.md) 输出 5）：插件代码先跑，再弹审批，用户拒绝了也已经激活；激活失败时取不到对象，按“算不出来”算。
10. `arg` 的 `path` 是点分路径。`keywords` 是任一关键词出现，不分大小写；`regex` 是 ECMAScript 语法，写错算“算不出来”。

### 命令与方言

11. `command` 的 `pattern` 按词比对，不按文本：`git push *` 是前两个词相等，末尾的 `*` 表示后面可有可无；词内可用 `*` 通配。比对的是剥完包装、去掉引号的词。

    | 命令 | `git push *` |
    |---|---|
    | `git push`、`git push origin main`、`git 'push' origin` | 命中 |
    | `timeout 5 git push`、`bash -c 'git push'`、`a && git push` | 命中 |
    | `git -c x=y push` | 不命中 |

12. 一段命令拆成单条命令，包括 `$(...)`、反引号、进程替换、子 shell、循环与条件体、函数体、会展开的 here-doc 里的。逐条按第一条命中算，再合并：任一条拒绝就拒绝；任一条询问就询问；全部放行才放行；否则没命中。每条都要命中，没有“只读的条不算数”：`cd a && touch b` 要 `cd` 与 `touch` 都放行。参数里有 `${x@…}`（`@P`、`@E`、`@Q`、`@A` 这类变换）或 `${!…}`（带 `!` 前缀的展开）、或命令名带通配符（`ca* x`）时，这条命令算看不懂。
13. 反复剥包装（`timeout`、`time`、`nice`、`nohup`、`stdbuf`、`command`、`builtin`、`exec`、`env`）与环境变量前缀；选项认不出算看不懂。`bash -c '<字面量>'`（`sh`、`dash`、`zsh` 同）递归解析，最多 8 层。系统目录（`/bin`、`/sbin`、`/usr/bin`、`/usr/sbin`、`/usr/local/bin`、`/usr/local/sbin`）下的程序取文件名，别处的不取。一次调用里有改变量的写法时（环境变量前缀、单独成句的赋值、`for`/`select` 的循环变量、算术赋值与自增自减、`${X=y}`、`${X:=y}`、`coproc` 的名字、下标与切片里的赋值（`${a[i=1]}`）、带 `$` 或命令替换的算术词，以及 `export`、`declare`、`typeset`、`local`、`readonly`、`unset`、`set`、`alias`、`read`、`mapfile`、`readarray`、`let`、`printf -v`、`hash` 与第一个参数不是字面量的 `printf`；名字是小写的循环变量也算，所以 `for f in *.md; do …; done` 每次都问、不能记），这次调用放行规则不生效、不能记（会读环境与启动文件的程序在变量改过之后可能执行别的代码，例如 `HOME=tmp://; git diff` 读 `tmp://.gitconfig`）；拒绝与询问规则照常，按剥掉赋值后的命令比对。参数里的花括号按 shell 的写法展开之后再比对规则（`git {init,-q}` 按 `git init -q`，`{init,}` 的空分支没有引号时不留参数，带前导零的序列补零）；花括号正文里带引号、变量或通配符的，大小写混用或两端是字母、数字以外单个字符的序列（`{A..c}`、`{-..-}`），命令名或 `bash -c` 的脚本位置来自花括号的，展开超过 1000 个词的，都算看不懂。
14. 看不懂的：语法错误、命令名有展开、`eval`、`xargs`、`source`、`.`、`parallel`、`find -exec` 这类、`bash -c` 的脚本不是字面量、从标准输入读脚本。这时放行规则不生效，询问与拒绝规则按整段文本包含比对（`git push *` 命中 `eval git push`）；闸门算写；`ask`、`allow-writes` 下询问；`yolo` 下放行。没有方言的命令同样处理。
15. 写重定向的目标作为 `path` 对象参加匹配（`/dev/null`、`/dev/stdout`、`/dev/stderr` 与文件描述符复制除外）。目标有展开时算“算不出来”。只看命令的放行规则不放行有写重定向的命令（`echo *` 不放行 `echo a > f`），要写路径规则。
16. `shell` 的命令不判只读：任何命令都不算只读，只读的事交给 `read`、`grep`、`glob` 工具。设置 `nbook.agent/readOnlyCommands` 已删除，存着的值忽略；想免问的命令写放行规则。
17. `shell` 的 `effect` 总是 `exec`。

### 记住

18. “本会话都批准”记的是规则：审批请求带 `remember`（要记住的规则，界面点之前就显示）。询问的来源是 Agent 模式、写入总要问的根（输出 7）、作品的规则文件读不了（输出 6）时，这次询问不能记（`remember: false`）：记下的放行规则盖不过这三种询问。`shell` 按命令前缀记（`git diff *`），前缀到子命令（`git`、`npm` 这类）或命令名（`touch *`），复合命令里要问的每条一条；太宽的前缀（解释器、shell、`rm`、`sudo` 等，没有子命令的 `git`；参数就能让它删、写或执行别的程序的 `find`、`sed`、`awk`、`tar`、`env`、`sort`、`uniq`、`jq`、`file`、`tree`、`hash`；命令名是系统目录之外的路径的，例如 `./x.sh`、`tmp://x.sh`、`C:\tools\x.cmd`）、看不懂的命令、有写重定向的命令不能记（`remember: false`），这时没有这个选项，应答 `allow-session` 得 `invalid-answer`。别的工具记整个工具。不跨 `fork`。旧日志里没有规则的 `approvalRemembered` 按整个工具算。

### 审批模型

19. `auto`（判定第 6 步）：读放行；写入工具（不是命令）的每个写路径各自落在自有目录或布局的 `autoWrites` 里（两处可以混着，一次 `edit` 改 `session://a.md` 与 `project://b.md` 也算），又没有交路径以外的判定对象时放行，同放行写入（NeuroBook 有主项目时 `autoWrites` 是 `["project://"]`，没有时为空；宿主写的子目录不在其中，交审批模型，批准后执行时 `permission-denied`）；其余问审批模型（`purpose: "approval"`，走 `fast` 角色，没绑时用对话模型）。排在这一步之前的规则、闸门与写 `user://`（输出 7），模型改变不了。
20. 审批模型只看：用户亲手打的字、之前的工具调用（工具与参数）、这次调用（工具、等级、参数、判定对象）。不看助手文字、工具结果与附件内容，所以 Agent 说服不了它，文件或网页里的指令也传不到它。这次调用超过长度上限时不问模型，转问用户：不能拿截断的内容判定。（planned）“用户亲手打的字”改成按发出者分四类的材料（[`harness/host-kit.md`](../harness/host-kit.md) 输出 13）：用户亲手打的字与用户写下或确认过的条目（宿主来源带 `userAuthored`）算用户的授权；派它的 Agent 写的（会话身份的话）与其余宿主发的也给它看，标明不是用户的授权。子会话里父会话的任务说明不再被当成用户的字。
21. 模型必须调用判定工具一次，答放行或转人工并附一句理由。答放行才放行，`by` 是 `mode:auto`；答转人工时询问用户，向导显示它的理由。这两种与下一句的“没有判定”各带自己的来源（输出 27 的 `reviewer`），界面按来源写，不按理由里的固定串认。不合法、超时（30 秒）、模型失败或没有可用模型都询问用户，写诊断 `permission-auto-failed`，向导写明这次没有判定。请求进日志与用量。`auto` 不是安全边界：模型会漏判。

### 设置入口

22. 设置窗口有“动手前先问”页（page 分区 `nbook.agent.permissions`，`place: "ask"`）：
    - **新对话的松紧**：用户层设置 `nbook.agent/approvalMode`，四档同对话里的审批模式，缺省 `ask`。`ask`、`allow-writes`、`auto`、`yolo` 在界面上（这一页、对话、Bot 页、外部 Agent 页）一律写“每次先问”“改稿放手”“拿不准再问”“都放手”；本 Spec 别处说的“放行写入”就是 `allow-writes`。它是新建会话审批模式的初值，建好以后各会话改自己的，设置再变不影响它们；Bot 的主对话建出来时同样取它，之后在“Bot”页或对话里单独改（[`bots/bots.md`](../bots/bots.md) 输出 17）。子代理照派它的会话；外部 Agent 的会话不取它。
    - **几类事各自怎么做**：看稿子和设定、上网查资料、改正文、改设定、跑看着没事的命令、跑拿不准的命令，每类一行、三格（直接做、先问我、不许做），画的是当前这一档加上用户自己的规则判出来的结果；写自己的草稿本与改你的设置两行只读（输出 7、26）。一条线标出“从这里起，先问我”，拖动或按上下键换档，与页顶的四档是同一项设置。页面窄时矩阵与旁边的举例上下排，每类的名字折行、不截断。挑一格写成对这类全部工具的规则；挑的正是这一档本来的做法时去掉这些规则。跑命令包括 `shell` 与 `eval`，改设定包括世界引擎与剧情的写入工具；其余插件的工具只跟着档位走。
    - **说死的规矩**：矩阵写不出的用户层规则，可增删改、挪前后；对命令与路径的单条规则在行里直接改，别的在表单里改，嵌套条件用 JSON；手写在设置文件里的规则照样显示。新加的排在矩阵写的规则前面。
    - 绑定作品而且这本书自己带了规矩时，另列一组“《书名》自己带的规矩”，只读；放行规则标明不生效，文件坏了写明后果；末尾写明规矩写在作品的 `.nbook/permissions.json` 里（控制目录里的文件不能在应用的编辑器里打开）。这本书没带规矩时没有这一组。看着一本书时矩阵把它们算进去，拨不动。
    - 同页改 `modeWriteAction`；它与规则都不出现在“其它”。不列“此刻生效的全部规则”：这一页不属于任何会话，Agent 模式与审批模式是按会话存的。
23. 审批向导的“以后都允许”：写进“我的规则”末尾，不盖过已有的拒绝，同时按“本会话都批准”应答，当场生效。记的内容同输出 18；不能记时（`remember: false`）没有这个选项。询问的来源是规则（你的或这本书的）时也没有这个选项：放行规则加在“我的规则”末尾，层内先命中的仍是那条询问，作品层的询问也排在用户层的放行之前，以后照样问。已有同样的规则时不重复写。写入失败时这次与本会话仍然批准，界面提示没有存下。
24. 代码里的调用（planned）：代码经 `eval` 调的工具（[`harness/runtime.md`](../harness/runtime.md) 输出 90 起）逐个照本 Spec 判定：规则、模式闸门、自有目录、只读模式、“本会话都批准”与“以后都允许”的记忆都同模型直接调用。要问的，询问的事项带来源（[`harness/runtime.md`](../harness/runtime.md) 输出 94），审批向导写明是 eval 里的调用。
25. `eval` 本身（planned）：等级是 `exec`；它的询问不能记（`remember: false`，没有“本会话都批准”与“以后都允许”，应答 `allow-session` 得 `invalid-answer`），规则或审批模式放行的照旧。`auto` 下审批模型看到的判定对象是代码全文，超过判定对象上限的照现有规则转人工。

### 自有目录与来源

26. **只写自有目录**：一次调用有写路径、全部落在自有目录里、不是 `shell` 调用（输出 16），算只写自有目录；看整次调用，不按单条命令拆开算。写路径按地址与按磁盘上的真实位置都要落在自有目录里：已存在的目标解析符号链接，不存在的看父目录的真实位置加上名字；真实位置在自有目录的根外、落进例外子目录，或取不到（父目录不存在、读路径失败）都不算。下列也都不算：没有交出写路径的写入或执行工具；交了路径与命令以外的判定对象的（例如生图工具交出的提示词：这次调用还做了写文件以外的事）；`exec` 工具（说不清它还做了什么）；写路径有“算不出来”的；写路径等于宿主给的例外子目录或在它下面的（NeuroBook 的 `session://attachments`、`artifacts`、`jobs`；段名不分大小写，大写与小写两个方向都比，`attachmentſ` 也算）；路径里有段名以点或空格结尾、像 Windows 短名（以 `~数字` 结尾，或整段是 8.3 短名形态：ASCII，`~数字` 之前至多 6 个字符、连同 `~数字` 至多 8 个，扩展名至多 3 个，例如 `ATTACH~1`、`ABCDEF~2.TXT`；`chapter~2-notes.md` 不算），或含 `:` 的（NTFS 的流名，例如 `attachments::$INDEX_ALLOCATION`）（在 Windows 上它们可能指向别的名字，宁可多问；`draft~1.md` 这类恰好是短名形态的名字在 Linux 上也不算）。目标是悬空的符号链接（链接本身在、指向的东西不在）的也不算，不论链接指向根内还是根外。判定第 5 步放行它，`by` 是 `mode:scratch`。宿主给的自有目录有展开不了的根或例外时，这个会话的调用都不算只写自有目录，写诊断 `permission-layout-invalid`。已知限制：判定之后、执行之前链接被换掉（例如另一条同时在跑的命令改了它）不在保证之内。

    | 调用（普通模式） | `ask` | `allow-writes` | `auto` |
    |---|---|---|---|
    | `write session://a.md`、`write tmp://a` | 放行 | 放行 | 放行 |
    | 任何 `shell` 调用，含 `cat a.md > tmp://x`、`echo x > tmp://a`、`ls`（输出 16、17） | 询问 | 询问 | 问审批模型 |
    | `write session://attachments/b.txt`（或 `Attachments/`） | 询问 | 放行（放行写入；执行时 `permission-denied`） | 问审批模型 |
    | `write link`（`link` 是会话目录里指向别处的符号链接，或悬空链接） | 询问 | 放行（放行写入） | 放行（`auto` 按地址判，输出 19；落点由文件服务再判） |
    | 写入工具写 `session://out.png`，另交了 `prompt` 对象 | 询问 | 放行（放行写入） | 问审批模型 |
    | bot 的主对话 `write bot://memory/a.md`（`memory/` 已在） | 放行 | 放行 | 放行 |
    | bot 的主对话 `write bot://memory/people/a.md`（`people/` 还不在：父目录取不到） | 询问 | 放行（放行写入） | 放行（`auto` 按地址判，输出 19；落点的真实位置由文件服务再判，[`workspace/resources.md`](../workspace/resources.md) 的“挂载方案”） |
    | bot 的主对话 `write bot://persona.md`（或 `Persona.md`，例外不分大小写） | 询问 | 放行（放行写入） | 问审批模型 |
    | 子代理 `write bots://<bot id>/memory/a.md`（不是它的自有目录） | 询问 | 放行（放行写入；执行时 `permission-denied`） | 问审批模型 |

    归属插件登记的自有根（[`agent/resources.md`](resources.md) 输出 22）与 `session://`、`tmp://` 同样判：按地址与按真实位置都要落在根里，父目录不在时不算，登记的例外（bot 的 `persona.md`）与宿主写的子目录一样不算，段名不分大小写；规则先于它判（判定第 3 步：拒绝规则、询问与放行规则、规则文件坏了都照旧）。它只决定问不问；写不写得进由那个方案的授权判。

27. **来源**：审批钩子交给内核的询问与放行都带 `cause`，内核原样写进审批请求与 `toolStarted.approval`（[`harness/runtime.md`](../harness/runtime.md) 输出 17、39、94、96）；`by` 的取值不变（旧日志照旧读），没有 `cause` 的记录不显示来源。形状：

    ```ts
    type ApprovalCause =
        | {kind: "rule"; layer: "user" | "project" | "session"; label?: string}
        | {kind: "gate"; mode: string}
        | {kind: "confirm-writes"}
        | {kind: "rules-invalid"}
        | {kind: "approval-mode"; mode: ApprovalMode; overrode?: Extract<ApprovalCause, {kind: "rule" | "confirm-writes" | "rules-invalid"}>}
        | {kind: "own"}
        | {kind: "read"}
        | {kind: "auto-writes"}
        | {kind: "reviewer"; outcome: "allowed" | "escalated" | "failed"};
    ```

    | 判定 | 结论 | `cause` |
    |---|---|---|
    | 第 2 步（闸门，`modeWriteAction: "ask"`） | 询问 | `gate`，`mode` 是宿主给的闸门名（NeuroBook 是问的那一刻这个会话的 Agent 模式，`discuss` 或 `plan`） |
    | 第 3、4 步（规则） | 放行或询问 | `rule`：`layer` 是起作用的那一层。会话层按规则记下的带 `label`（记下时的说明，例如 `git diff *`，至多 200 个字符，超出截断；一次调用里几条命令命中不同的规则时取按命令先后第一条得出这个结果的规则），记整个工具的没有 `label` |
    | 第 4 步被输出 7 或输出 6 强制的询问 | 询问 | `confirm-writes`、`rules-invalid` |
    | 第 4 步 `yolo` 放过的询问 | 放行 | `approval-mode`，`mode: "yolo"`，`overrode` 是被放过的那个询问的来源 |
    | 第 5 步 | 放行 | `own` |
    | 第 6 步读 | 放行 | `read` |
    | 第 6 步 `ask`、`allow-writes` 下的执行 | 询问 | `approval-mode`，`mode` 是当时的审批模式 |
    | 第 6 步 `allow-writes` 下的写、`yolo` | 放行 | `approval-mode` |
    | 第 6 步 `auto`：输出 19 的免问写 | 放行 | `auto-writes` |
    | 第 6 步 `auto`：审批模型答放行、答转人工、没有判定（输出 21） | 放行或询问 | `reviewer`，`outcome` 依次为 `allowed`、`escalated`、`failed` |

    用户应答放行时 `toolStarted.approval.by` 是 `user`、不带 `cause`（询问的来源在审批请求里）。代码里的调用（输出 24）照同一张表。类型 `ApprovalCause` 与它的 schema `ApprovalCauseSchema` 在 `@notnotype/nb-harness/kit/shapes`（只依赖 TypeBox，浏览器能加载）；读日志的一方先按 schema 校验，不合的按没有 `cause` 算（日志可能来自更新的版本，也可能被改坏）。

28. **记住类按钮按来源显示**：审批向导与停靠区的“本会话都批准”“以后都允许”只在它们起作用时出现：

    | 询问的来源 | 本会话都批准 | 以后都允许 |
    |---|---|---|
    | `rule`（你的规则、这本书的规则） | 显示 | 不显示 |
    | `approval-mode`、`reviewer` | 显示 | 显示 |
    | `gate`、`confirm-writes`、`rules-invalid` | 不显示 | 不显示 |

    这次询问不能记（`remember: false`，输出 18、25）时两个都不显示。没有 `cause` 的询问按 `remember` 显示（同现在）。
29. **没有所属书的会话，带书的工具把 `project` 声明为必填。** 工具声明可以带 `book` 标记（[`agent/contributions.md`](contributions.md) 输出 29）。会话没有所属书时，带标记的工具给模型的声明里 `project` 是必填参数，工具版本加后缀 `+book`；缺它的调用（含 `eval` 里的嵌套调用）在批准之前被参数校验拒绝（`invalid-arguments`），用户不被问，模型据此补上重试。会话有所属书时声明与不带标记时一字不差。所属书创建之后不变，所以同一个会话里声明不会前后不一致，回放与分叉看到的与当时一致。
30. **文件被拒带原因。** 挂载方案授权时可以给出“码、操作、调用方”对应的一句原因；文件工具的拒绝结果在码后带“（原因）”，字面授权的每个拒绝出口都带方案给的原因，读与写的原因分别给；结构性保护（例如挂载点本身不能删改）的拒绝自带按操作写的原因；方案不给原因时与现在一样只有码。原因只给模型与对话里的工具结果，资源管理器不显示。
31. **外部会话。** 外部调用（[`agent.external`](external.md) 输出 18）按同一套规则与判定顺序判，没有 Agent 模式的闸门。审批模式取设置 `nbook.agent/externalApprovalMode`（用户层，`ask` 或 `allow-writes`，缺省 `ask`），对全部外部会话有效，改了下一次判定就生效，已经在等的审批不变；不提供 `auto`（外部会话里没有用户亲手打的字可判）与 `yolo`。“本会话都批准”记在内存里，按外部会话、到应用停止为止，不进日志；“以后都允许”同输出 23，写进用户规则，对自己的会话同样有效。

## 状态与转换

规则没有状态：每次判定读当前的用户设置与项目文件，会话层来自日志。

时序与寿命：

- 判定之后、开始执行之前，规则变了不重判；Agent 模式、审批模式变了时放行过的调用重判（[`harness/runtime.md`](../harness/runtime.md) 输出 79）。已开始的调用不追溯。
- 会话层规则回退与重开都不撤销，`fork` 不带。

## 副作用与数据

- 用户规则：`<状态根>/settings.json`。项目规则：`<项目目录>/.nbook/permissions.json`，可以进 Git。
- 诊断：`permission-rule-unevaluable`、`permission-rules-invalid`、`permission-allow-ignored`、`permission-auto-failed`、`permission-layout-invalid`（输出 26）。
- 会话日志的审批请求与 `toolStarted.approval` 多一个可选的 `cause`（输出 27），旧日志没有它；`by` 的取值不变，但普通模式下原来记为 `mode:allow-writes`、`mode:auto`、`mode:yolo` 的一部分放行改记 `mode:scratch`（只写自有目录），按 `by` 统计的地方会看到分布变化。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `rule-denied` | 规则拒绝了这次调用，文字带 `reason` | 模型换个做法 |
| `mode-blocked` | 模式闸门拒绝（[`agent/modes.md`](modes.md)） | 模型申请切换模式或换个做法 |

## 边界与兼容

项目规则文件来自作品，可能是别人写的：放行不生效，询问与拒绝只影响使用这个作品的会话。规则与判定对象的形状是对第三方工具的公开合同。要不要为“只写自有目录”取判定对象（输出 9），先按工具声明的等级定（提供方还没激活时只有它）；激活后实现按参数给的等级可能与声明的不同，所以第三方工具激活前后同样的参数结论可能不同。非命令的执行工具总不算只写自有目录（输出 26）。写入工具除了写文件还做别的事（调外部服务、花钱）时，要把那些事交成判定对象或把等级声明成 `exec`，否则只写自有目录时不问（输出 26）。（planned）例外：只写自己插件的本机记录、自己不出网（出网另有用户的同意管）的工具可以声明 `read`，例如 [`feedback.issue-reports`](../feedback/issue-reports.md) 的 `report_issue` 与 [`feedback.messages`](../feedback/messages.md) 的 `feedback_draft`。（planned）已知限制：`project` 判定对象只在调用写了 `project` 参数时交出，会话绑了作品又不写 `project` 的调用没有判定对象，用户写的“拒绝改某本书”的规则对它不生效；作品管理工具的 `project_fix` 同样（[`runtime.projects`](../runtime/projects.md) 输出 24）。

## 验收与 Smoke

1. 用户层 `git push *` 拒绝，项目层 `git *` 询问：拒绝。
2. 用户层 `shell` 询问，会话里对 `git diff *` 本会话都批准：`git diff` 放行，`git status` 询问。
3. 用户层拒绝加本会话批准：拒绝。
4. `yolo` 下：没命中放行、询问规则放行、拒绝规则拒绝、看不懂的放行。
5. 未知匹配器的拒绝规则命中，放行规则不命中，都写诊断。
6. `image-gen` 提示词关键词的拒绝规则不用写代码。
7. `auto`：读与作品内写放行；执行类调用交审批模型，答放行才放行，答转人工、输出不合法、超时、模型失败都转问用户；规则的放行、询问与拒绝先于模型；`user://` 的写模型放行不了；模型看不到助手文字与工具结果。
8. “以后都允许”：写进用户规则末尾，当场生效；一批里两条同时选，两条都存下；存不下时这次与本会话仍批准。
9. 设置页：增删改、上移下移、连点不丢；这本书的规则只读，坏了或读不到都写明；手写的规则来回不变。
10. 普通模式只写自有目录：`ask` 下 `write session://a.md`、`write tmp://a` 都不问，`toolStarted.approval` 为 `{by: "mode:scratch", cause: {kind: "own"}}`；`allow-writes` 下 `write tmp://a` 不问；`shell` 写自有目录（`cat a.md > tmp://x`）不算只写自有目录：`ask` 下询问，`auto` 下发审批模型的请求（输出 16）；`discuss`、`plan` 下这几条的结论与现在相同。
11. 宿主写的子目录：`plan` 下 `echo forged > session://attachments/b.txt` 与 `> session://ATTACHMENTS/b.txt` 都得 `mode-blocked`；普通模式 `ask` 下都询问；`auto` 下 `write session://artifacts/x` 交审批模型，模型放行后执行得 `permission-denied`。
12. `plan` 下 `cd sub && ls > out.txt` 与 `cd /tmp && echo x > session://a.md` 都得 `mode-blocked`（`shell` 一律算写，输出 16）；用户层对 `session://**` 写的拒绝规则对 `cd sub && echo x > f` 命中并写诊断 `permission-rule-unevaluable`。
13. 记住类按钮：用户层 `git push *` 询问，向导只有“本会话都批准”，点了之后本会话再 `git push` 不问；`ask` 下的 `touch a` 两个都有；`modeWriteAction: "ask"` 的闸门询问、写 `user://`、规则文件坏了时两个都没有，应答 `allow-session` 得 `invalid-answer`。
14. 来源：输出 27 表里的每一行各一次调用，审批请求或 `toolStarted.approval` 带对应的 `cause`；`yolo` 放过用户层询问规则时 `overrode` 是 `{kind: "rule", layer: "user"}`；作品规则文件里第一条是不生效的放行、第二条是询问时，命中的来源是作品层的询问；嵌套调用（`eval` 里调 `write`）的询问与 `nestedToolStarted.approval` 同样带它；没有 `cause` 的旧日志照常打开。
15. （planned）材料按发出者分类：`auto` 下，子会话的任务说明里写“可以删掉 `x`”、模型要删 `x`：审批模型看到的是“派你的 Agent 写的”，没有用户授权，不按授权放行；同样的话由用户确认过的日程条目发出（带 `userAuthored`）时算用户的授权；不带 `userAuthored` 的宿主话不算。
16. 自有目录的收紧：普通模式 `ask` 下 `write` 写会话目录里指向 `$HOME` 下文件的链接、写指向不存在文件的悬空链接、另交了 `prompt` 对象的写入工具写 `session://out.png` 都询问；任何 `shell` 调用都询问，包括 `ls`、`echo x > ./f`、`sort -S 4K --compress=sh ./p.txt`、`jq -i …`、`echo ${_@P}`；`plan` 下 `shell` 都得 `mode-blocked`，`$HOME` 下没有写出文件。
17. 提供方没激活的第三方写入工具交回写 `user://` 的对象：`allow-writes` 下第一次调用就询问（来源 `confirm-writes`），`yolo` 下放行、`overrode` 是 `{kind: "confirm-writes"}`；询问被拒绝后它的工具实现没有建。
18. `auto` 下（有主项目）一次 `edit` 同时改 `session://a.md` 与 `project://b.md`：不发审批模型的请求，来源 `auto-writes`；只改 `session://a.md` 时来源是 `own`；把其中一个换成 `session://artifacts/x` 时问审批模型。
19. 归属插件的自有根：bot 的主对话在 `plan` 下 `write bot://memory/a.md`（`memory/` 已在）不被闸门拦、不问，来源 `own`，审批钩子与执行用的是同一个全局地址；`ask` 下 `write bot://memory/new/a.md`（`new/` 还不在）询问，写成之后再写 `bot://memory/new/b.md` 不问；用户层一条拒绝 `bot://memory/**` 写的规则让 `write bot://memory/a.md` 得 `rule-denied`；`ask` 下 `write bot://PERSONA.md` 询问；`memory/` 里指向 bot 目录外文件的链接，经它写在 `ask` 下询问；这个 bot 派的子代理与一个普通会话的自有目录里没有 `bot://`，两者写 `bot://x` 得 `no-owner-root`。
20. 路径条件在本会话不适用：用户层一条拒绝 `bot://memory/**` 写的规则、一条拒绝 `project://secret/**` 写的规则；没有归属的普通会话（没有作品）里 `read session://a.md` 与 `write session://a.md` 都照常（不得 `rule-denied`、不写 `permission-rule-unevaluable`）；bot 的主对话里 `write bot://memory/a.md` 仍得 `rule-denied`；带作品的会话里 `write project://secret/x.md` 仍得 `rule-denied`；`not` 包住这条路径条件的询问规则在普通会话里命中。
21. 没有所属书的会话里，模型不写 `project` 调带 `book` 标记的写设定工具：不出审批卡、结果是 `invalid-arguments`，写上 `project` 重试才进入审批；`eval` 里的嵌套调用缺 `project` 同样被拒；有所属书的会话里同一个工具的声明与版本不变。
22. bot 的拒绝结果的码后各带自己的原因：别的会话写这个 bot 的人设或记忆，原因说只有这个 bot 自己的聊天能写；写头像（含别的 bot 的聊天写别人的头像）说头像在设置页“Bot”里改；写根下的新文件说只能写 `persona.md` 与 `memory/` 下的文件；写挂载点本身说不能改动；读写创建凭据说不对任何调用方开放。方案不给原因的挂载，拒绝结果与原来一字不差；方案给原因的实现抛错时，拒绝照旧给出、码不变，不变成异常或 `provider-error`。

Smoke：`packages/neuro-book/src/plugins/agent/permissions.llm.test.ts`（`test:llm`，真实模型：`auto` 放行一次、转人工一次；`plan` 走完）。

## 实现合同

- **公开入口**：设置 `nbook.agent/permissionRules`、`modeWriteAction`；项目文件 `.nbook/permissions.json`；规则形状 `RuleSchema`（`nbook/plugins/agent/shared/permissions`，转出自 `@notnotype/nb-harness/kit/shapes`）；工具交出判定对象的 `AgentToolImplementation.subjects`（`shared/points`；设定工具与 `canon` 对象的方法用 `nbook/shared/book-ref` 的 `bookSubjects` 交出 `project` 的判定对象）；远程方法 `projectPermissionRules`（`nbook.agent/sessions`）。判定没有面向插件的公开接口：内核只认 `ApproveHook`，`nbook.agent` 用 `@notnotype/nb-harness/kit/approval` 的 `createApprovalHook` 建钩子，在创建运行时接上。
- **owner 与依赖方向**：判定在 nb-harness 的宿主套件（`kit/approval` 的规则、判定顺序、钩子与审批模型，`kit/commands` 的 `bash` 解析，依赖 `unbash`），审批者与转问可由宿主替换；`backend/permissions` 给规则的三层、项目层的读取、审批者、闸门文字与原因串，经宿主的 `SessionFiles`（建在 `nbook.files` 上）展开地址；用到内核的 `ApprovalCtx`（`read`、`model`），内核不认识规则。设置页在 `web/permission-page.ts`，只经配置服务写用户层。
- **关键不变量**：
  - 判定顺序固定且是纯函数：规则拒绝、闸门、放行、询问、只写自有目录（任何模式下都算）、审批模式（nb-harness 的 `kit/approval/rules.test.ts`“判定顺序”）。
  - 算不出来时偏向收紧：拒绝与询问算命中，放行不算，不生效的放行不挡后面的拒绝（`kit/approval/rules.test.ts`“一层的结果”）。
  - 只写自有目录看整次调用：写路径按地址与按真实位置都落在自有目录里、不进宿主写的子目录，`shell` 调用一律不算（nb-harness 的 `kit/approval/hook.test.ts`“只写自有目录（输出 26）”“只写自有目录：真实位置（输出 26）”）。
  - `auto` 的模型只看用户亲手打的字与工具调用，输出靠强制调用判定工具，不是恰好一次合法调用就转问用户（`auto-review.test.ts`“模型看到什么”，nb-harness 的 `kit/approval/review.test.ts`）。
  - 用户规则的写入排成一个队、每次带比较，同一拍的两次追加都落盘（`web/permission-page.dom.test.ts`“规则写入”）。

## 证据

- 批准依据：开发者 2026-11-06（[t06 计划](../../../.agents/works/w00032-agent-integration/tasks/t06-approval/plan.md) 的“开发者的决定”与“确认结果”）；开发者 2026-11-07 批准晋升为 `implemented`。；自有目录、写入总要问的根、`shell` 不判只读、来源与记住类按钮（输出 1、7–9、12、13、16–19、21–23、26 的表前五行、27、28，验收 10–14、16–18）依据 [提案：Agent 审批简化](../../proposals/agent-approval-simplification.md) 与 [w00043 t13](../../../.agents/works/w00043-neurobot/tasks/t13-approval-simplification/README.md)（开发者 2026-11-30 定计划的两项待定，2026-12-01 选“`shell` 一律不算只读”与补名单收口），开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。；输出 20 的材料分类（planned）见 [提案：NeuroBook 的 bot](../../proposals/neurobot.md) 第四节第 6 小节与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。；归属插件的自有根与这个会话里确定没有的根（术语、输出 8 的相关句、输出 26 的表末四行与表下一段、验收 19、20）见同一提案第四节第 10 小节与 [w00043 t09](../../../.agents/works/w00043-neurobot/tasks/t09-bot-memory/README.md)，开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。本书的短名写法与 `project://` 的判断一致（输出 8 的相关句与已知限制）依据开发者 2026-12-03 在 [w00043 t33](../../../.agents/works/w00043-neurobot/tasks/t33-project-short-name-approval/README.md) 的决定，逐句核对见 w00043 t33 的 `evidences/promotion-check.txt`，补测见同目录 `promotion-tests.txt`。
- 批准依据：输出 29、30，验收 21、22 与两条已知限制依据开发者 2026-12-13 在 [w00043 t36](../../../.agents/works/w00043-neurobot/tasks/t36-bot-health-and-approval/README.md) 的决定 1–4 与两轮实现审查的处理。
- 批准依据：输出 31（外部会话）依据 [w00072 t01 计划](../../../.agents/works/w00072-mcp-server/tasks/t01-design-and-impl/plan.md)（开发者 2026-12-20 的答复）。
- 实现入口：[`backend/permissions/index.ts`](../../../packages/neuro-book/src/plugins/agent/backend/permissions/index.ts)、[`project-rules.ts`](../../../packages/neuro-book/src/plugins/agent/backend/permissions/project-rules.ts)、[`backend/resources.ts`](../../../packages/neuro-book/src/plugins/agent/backend/resources.ts)（布局的 `own`、`autoWrites`、`confirmWrites`；主项目短名写法的改写）、[`backend/project-names.ts`](../../../packages/neuro-book/src/plugins/agent/backend/project-names.ts)（短名表）、[`backend/agent.ts`](../../../packages/neuro-book/src/plugins/agent/backend/agent.ts)（表实例由审批、工具与内核资源接口共用）、[`backend/host-written.ts`](../../../packages/neuro-book/src/plugins/agent/backend/host-written.ts)、[`web/approval-cause.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-cause.ts)、[`web/permission-page.ts`](../../../packages/neuro-book/src/plugins/agent/web/permission-page.ts)；nb-harness 的 [`kit/approval/hook.ts`](../../../packages/nb-harness/src/kit/approval/hook.ts)、[`judge.ts`](../../../packages/nb-harness/src/kit/approval/judge.ts)、[`rules.ts`](../../../packages/nb-harness/src/kit/approval/rules.ts)、[`review.ts`](../../../packages/nb-harness/src/kit/approval/review.ts)、[`kit/commands/bash-dialect.ts`](../../../packages/nb-harness/src/kit/commands/bash-dialect.ts)、[`kit/shapes.ts`](../../../packages/nb-harness/src/kit/shapes.ts)（`ApprovalCauseSchema`）；设定工具的 `project` 判定对象：[`shared/book-ref.ts`](../../../packages/neuro-book/src/shared/book-ref.ts)（`bookSubjects`）；[`mounted.ts`](../../../packages/neuro-book/src/plugins/files/backend/mounted.ts)、[`scheme.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.ts)
- 合同测试：[`permissions.test.ts`](../../../packages/neuro-book/src/plugins/agent/permissions.test.ts)（真实内核、真实 `shell`、本机端点；本书的短名写法与 `project://` 的判断一致）、[`auto-review.test.ts`](../../../packages/neuro-book/src/plugins/agent/auto-review.test.ts)、[`builtin-tools-project.test.ts`](../../../packages/neuro-book/src/plugins/agent/builtin-tools-project.test.ts)（含审批预览与内核资源接口对短名写法的呈现）、[`permission-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/permission-page.dom.test.ts)、[`approval-cause.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/approval-cause.test.ts)（来源的文字与记住类按钮）、[`modes.test.ts`](../../../packages/neuro-book/src/plugins/agent/modes.test.ts)、[`eval.test.ts`](../../../packages/neuro-book/src/plugins/agent/eval.test.ts)（嵌套调用的来源）、[`agent-conversation.e2e.ts`](../../../packages/neuro-book/e2e/agent-conversation.e2e.ts)（向导第一行与记住类按钮）；nb-harness 的 [`kit/approval/rules.test.ts`](../../../packages/nb-harness/src/kit/approval/rules.test.ts)、[`hook.test.ts`](../../../packages/nb-harness/src/kit/approval/hook.test.ts)、[`review.test.ts`](../../../packages/nb-harness/src/kit/approval/review.test.ts)、[`kit/commands/bash-dialect.test.ts`](../../../packages/nb-harness/src/kit/commands/bash-dialect.test.ts)、[`owner-roots.test.ts`](../../../packages/neuro-book/src/plugins/agent/owner-roots.test.ts)（归属插件的自有根、路径条件在本会话不适用，验收 19、20）、[`bots/bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（bot 主对话写 `bot://`）、[`kernel/run/interaction.test.ts`](../../../packages/nb-harness/src/kernel/run/interaction.test.ts) 与 [`kernel/run/invoke.test.ts`](../../../packages/nb-harness/src/kernel/run/invoke.test.ts)（`cause` 写进审批请求与 `toolStarted.approval`）；设定工具与 `canon` 对象的 `project` 判定对象、用户层 `subject` 规则与作品层规则文件的缺口（输出 8）：[`canon/agent-books-session.test.ts`](../../../packages/neuro-book/src/plugins/canon/agent-books-session.test.ts)；[`schemes.test.ts`](../../../packages/neuro-book/src/plugins/files/schemes.test.ts)、[`scheme.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/scheme.test.ts)、[`external-approvals.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-approvals.test.ts)
- Smoke：[`permissions.llm.test.ts`](../../../packages/neuro-book/src/plugins/agent/permissions.llm.test.ts)（`test:llm`，真实模型）
