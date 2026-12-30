# NeuroBook 测试规范

本文件是仓库测试、临时根、环境和验收约定的真相源。测试编写、运行器配置、fixture 和验收脚本遵守这里；规则冲突时先更新本文件。`AGENTS.md` 的“测试”一节只摘要最核心的几条，正文以本文件为准。

## 测试写法

写 e2e 或组件测试时另读 [浏览器与组件测试的写法](browser-tests.md)；遇到奇怪的失败查 [pitfalls.md](pitfalls.md)，各条规则背后的经过按工具分组，标题与规则开头用词一致。

**测行为，不测实现。** 断言调用方或用户能观察到的结果：重复下单不重复扣款，而不是某个方法被调用了几次。行为没变的重构让测试失败，说明测试写错了。以下两类测试有害：

- **同义反复**：期望值由被测代码本身或同一份逻辑算出，替身返回什么就断言什么。
- **变更探测**：断言内部调用顺序、私有状态、措辞、快照或偶然的默认值，任何重构都会让它失败。

**先列场景与失败方式，再写实现。** 有 Spec 时，验收场景与“失败与恢复”逐条就是测试清单；没有 Spec 的模块先写出它会怎样失败。测试名写可观察的行为，能对应 Spec 场景时标出场景编号。写完实现再照着实现补测试，容易只证明“代码做了它做的事”，漏掉没想到的失败路径。从提案、Spec 到验收的整体顺序见 [开发方式：规格驱动、验收先行](../specs/README.md#开发方式规格驱动验收先行)。

**bug 修复的测试。** 先确认 bug 暴露的是哪条行为的覆盖缺口：有缺口就在那条行为的测试里补用例（修复前失败、修复后通过）；没有缺口（已有测试本该抓到却写错了）就改那条测试，不另加只针对这个 bug 的测试。

**撤掉测试里的绕法之前，先列出它的全部作用。** 要靠绕法（拉宽侧栏、加高窗口、先收起面板）用例才过时，先按产品缺陷核对它躲开的是什么，交回时单列，不只当用例的准备步骤。用例里为躲开一个产品问题加的步骤（例如先收起旁边的面板），产品问题修好后要撤时，先找出这一步还承担什么（给被测元素留出高度、让要点的行都在视口里），再跑用到它的整份文件，不只跑暴露问题的那一条。

**依赖用真的。** 文件系统、子进程、端口、SQLite 能用真的就用真的。外部系统不便接入时注入替身（fake），并且要有一条测试证明替身与真实系统的行为一致，否则替身会掩盖真实行为（例如同步触发运行时只会异步派发的事件）。真实模型的调用不伪造，见[真实模型测试](#真实模型测试)。一个文件里几个测试共用的替身（本机的假端点、脚本化的回复队列）在每个测试之后复位，不靠测试的先后：上一个测试没用完的回复会串到下一个，单独跑能过、整文件跑才失败。测试要给插件补宿主能力（时钟、状态根、当前项目）时写进应用清单的 `capabilities`，不另写一个测试插件去提供：插件只能提供自己命名空间里的服务键，提供别人的键被内核以 `foreign-service-id` 拒绝。

要断言某件事没有发生时，先排一个走同一条队列、结果看得见的动作，等它完成再断言，不按固定时长等。

**断线、丢回复这类时序，故障点放在输入输出的边界上。** 测“请求发出去了、结果不明”的协议（幂等重发、冻结的请求、条件写）时，只在调用方外面包一层（发之前丢掉，或做完以后把结果换成失败）造得出“根本没发”与“做完了才丢”，造不出“请求过了检查、还没落盘”与“写进去了、回执没到”，而出错的正是这两种。把故障点放在真实的边界上：文件或日志写入之前停住、扣住或丢掉链路上的回复帧、断开再重连，其余都用真的（例：`packages/neuro-book/src/plugins/canon/testing/text-scene.ts`）。

**经用户输入的入口测输入行为。** 测编辑器的输入行为时，经它接收用户输入的入口（打字、按键），不只经命令或直接改文档：后者跳过光标处的格式、输入规则与按键处理。

**近似实现标准格式时以真实库为准。** 手写一个标准格式（Markdown、CSV、shell 引号）的轻量近似时，测试的期望值取真实库对同一输入的输出；有意保留的差异写进实现的注释。凭直觉写的期望值会把近似实现自己的错误固化成合同。

**交出的组件经真实的服务测。** 组件经服务或注册表交给别的插件时，至少有一条测试经真实的服务取组件来挂，不只在 Lab 里直接挂源组件：交出时加的包装（注入、按需加载、外露方法的转发）只在这条路径上。

**窗口级的能力用 `createApplication` 的 `capabilities` 交给被测插件。** 窗口的翻译引擎、项目绑定、时钟这类能力在真实窗口里是宿主能力（`packages/neuro-book/src/web/host/window.ts` 的 `manifest.capabilities`），不是插件提供的服务：测试里写成一个提供同一服务键的测试插件，被测插件的 `windowTextKey` 这类可选依赖取不到它，用例照样通过，却走了没有引擎的退路。测切语言时用 `createHostTextEngine` 建真实的引擎、作为能力传入，再调它的 `setLocale`。

**用 Storage 场地测本机记录，同一台机器的窗口用同一个客户端 id。** 本机记录（`locality: "local"`）按客户端分：测几个窗口同时改同一条本机记录时，`storageWorld` 的 `window(id, client, …)` 给它们同一个 `client`；给了不同的 `client`，等于两台机器各写各的记录，其中一个窗口的写入在另一个窗口里看不到，像是丢了写入。已开着的窗口不承诺即时看到别的窗口的改动：断言落在存储里的记录，或新开一个窗口去读。

**不按固定时长等待。** 等一个可观察的状态成立（`@notnotype/neuro-book-test-support/wait` 的 `waitUntil`），或让被测代码接受注入的时钟、由测试推进时间。让出一轮事件循环（延迟为 0）不算等待。细则：

- `waitUntil` 的检查函数一抛错，等待就随之失败、不再重试：检查里读可能还没出现的东西用不抛的写法（Vue Test Utils 写 `find(选择器).exists() && …`，不用找不到就抛的 `get`），否则报的是“找不到元素”而不是等待超时，看起来像产品没画出来。
- `bun test` 的用例默认上限也是 5 秒：造大量文件、依赖 inotify 事件的用例在 CI 上比本地慢得多，显式给用例和 `waitUntil` 放宽上限，不把本地耗时当上限。
- DOM 用例第一次挂载异步组件时要等 Vitest 转换模块，别的进程占着 CPU 时能到十几秒：`vitest.config.ts` 的用例上限已放宽，等首次挂载的 `waitUntil` 另传 `timeoutMs`（它的缺省是 5 秒）。Vitest 里等动态 import 的组件（`defineAsyncComponent`、懒加载路由）首次出现时，`vi.waitFor` 显式给足超时：首次导入要经 Vite 转换，实测超过默认的 1 s。
- 被测操作本身在等注入的时钟（宽限期、合并窗口、空闲计时）时，先发起它，在等它的同时推进时钟；先 `await` 它再推时钟会互相等死，超时还常常报在收尾的钩子上。
- 计时是在某个异步的状态变化之后才排上的（例如会话在运行结束、状态变成空闲之后才排关闭）时，推一次就等会赶在它排上之前：在 `waitUntil` 的检查里边推边等。
- 断言某个时间字段取自哪件事时，先在前后两件事之间推进注入的时钟：时钟不走时所有事件同一时刻，取错了字段也通过。
- 被测对象本身带真实时长（通知几十毫秒后消失、回执到时复原）、用例又要先断言“它还在”时，时长留足（至少 1 秒量级），等它到时的 `waitFor` 另给几秒上限：20 到 40 毫秒的时长在机器忙时会在第一次断言之前就到，用例偶发失败。

**手动时钟与真实的外部事件同时用时，先等事件到齐再推进时钟。** 被测代码按时钟切批（例如文件监视器按延迟聚成一批），而事件是真实文件系统陆续投递的：在轮询里推进时钟，批会在事件还没收齐时被切走，用例在慢机器上才失败。做法是在这些写入之后再写一个场景之外的屏障文件，等测试自己的监视器看到它（`files/changes.test.ts` 的 `writeAndSee`），之后才推进时钟。

e2e 打开文件时等到活动标签真是这个文件，不凭一次 `aria-expanded` 决定点不点：恢复会话时文件夹的展开状态还在变，读到“收起”再点，可能正好把刚展开的收起来。

**等一步的结果时，等这一步特有的值。** 前一步留下的同类状态（说明、提示、计数）还在时，只等“有值”会在这一步还在途时就放行，下一步的操作被拦下或读到旧值；负载低时碰巧来得及，负载高时才失败。等这一步才会产生的码或键。等待条件还要一旦成立就保持成立：写成“恰好有两行”时，后续的更新可能在两次检查之间越过它（恢复出的展开让行变多），之后永远等不到；按具体的行是否出现来等。

**测试起的资源要收口。** 测试起的资源（子进程、应用实例、数据库连接）在用例失败时也要收口，在 `afterEach` 里停止并核对正常关闭；用标准输入作为停止通道的子进程，测试进程退出时会自动停止。删掉临时目录不等于关闭了其中的文件。

**异步建立的订阅测两种顺序。** 订阅或监听的建立是异步的，测试要覆盖两种顺序：第一个事件先于建立返回到达，以及订阅在建立返回前就结束（例如在第一个回调里停掉提供方）；并核对结束只通知一次、之后不再收到事件。

**测量不改变被测结果。** 性能测量在页面里汇总，只把结果传回测试进程，不反复序列化不断增长的记录；读内存前清掉测量代码自己的缓冲。观察器有上报阈值时（如 Event Timing 的 `durationThreshold`），另行统计事件发生的次数，“没有超阈值的条目”才能作为达标的证据，而不是事件根本没发生。

**测量的样本与声称的场景一致。** 测量证据写明样本的实际内容；要报数的每个场景（例如崩溃后恢复、带工具的历史）各有对应的样本，不拿一个场景的数字代表没测到的场景。

**种子网每轮多跑一次。** 按种子随机造数据的测试（种子网）提交时只固定少量种子；每轮审查前与收口时，临时把种子数放大十倍跑一次（不进提交）。新出的失败先分清是产品的问题，还是生成器的真值与它造出的数据对不上：生成器的真值依赖“写入真的生效”时（例如一条计划套上了），在生成器里用真实实现核对一遍，对不上就报错，不让真值悄悄错。

**变异检查。** 核心逻辑在交付前，对验收映射里每条判据做一次变异检查：改坏实现，确认对应测试失败后恢复；验收映射里列出的测试文件和用例与实际不符时，先补测试或改计划。改坏之前先提交，或备份要改的文件、用备份还原；不用 `git checkout` 还原，它会把同一文件里没提交的修改一起丢掉。

**构建会改写素材，校验要用构建产物走一遍。** 素材（SVG、小图）经打包器内联或转码后，到浏览器的内容可能与源文件不同（例如 vite 把小 SVG 内联成 data 地址，属性引号由双引号变成单引号）。对这类素材的校验器，单元测试读源文件不够，要有一条 e2e 让真实构建产物里的素材走一遍整条路径（取回、校验、写入）。

**覆盖率用来找缺口，不设门槛。** 看哪些失败路径没测、为什么没测。Bun 只报函数与行覆盖率，子进程里执行的代码也不计入，数字会低估进程级测试。

**机检规则。** `governance:check` 检查测试文件（`*.test.ts` 与浏览器 e2e 的 `*.e2e.ts`，`scripts/ci/test-conventions.ts`）：`packages/neuro-book` 与 `packages/nb-runtime` 违反即失败，其它包给警告。

| 规则 | 拦截 | 代替做法 |
| --- | --- | --- |
| `module-mock` | `mock.module`、`vi.mock`、`jest.mock`，以及替换全局的 `vi.stubGlobal`、`vi.stubEnv` | 真实实现，或对过契约的替身 |
| `spy` | `spyOn` | 断言可观察结果 |
| `fixed-wait` | 非零延迟的 `Bun.sleep`、`setTimeout`，Playwright 的 `waitForTimeout` | `waitUntil` 或注入时钟；e2e 用 Playwright 的自动等待与 `expect.poll` |
| `fake-timer` | `vi.useFakeTimers`、`vi.advanceTimers*`、`vi.runAllTimers`、`setSystemTime` 等改写全局时间的假计时器 | 把时钟作为参数注入 |
| `focus-or-skip` | `it/test/describe` 的 `.only`、`.skip`、`.todo` | 按条件跳过用 `skipIf`、`runIf` |
| `snapshot` | 快照断言 | 断言具体字段 |
| `llm-credential` | `*.llm.test.ts` 以外读取模型凭据 | 放进 `*.llm.test.ts` |

确有理由的例外在同一行或上一行写 `// test-lint-allow <规则>: <理由>`；整个文件都是规则样例时在文件开头写 `// test-lint-allow-file: <理由>`。理由不能为空。

**什么时候写测试。** Spec 的验收场景与失败方式、公开合同、边界与上限、并发与顺序、资源释放必须有测试；低风险、可逆的小改动不为“有测试”而新增测试。

## 测试分类与运行

按成本与外部依赖分类，而不是按“单元 / 集成”分：

| 类别 | 内容 | 包脚本 | 什么时候跑 |
| --- | --- | --- | --- |
| 快速 | 同进程测试与几十毫秒级的子进程测试；可以用真文件、真端口 | `test` | 每次改动，按受影响范围 |
| 服务进程 | 每个测试文件起被测的服务进程，只经 HTTP 与命令行；真端口、真 SQLite 文件（官方站的 `nb-site-contract-tests`） | `test` | 同快速类，按受影响范围；CI 的 `check` 作业经依赖图选中，`site-image` 作业对着打好的产物再跑一遍 |
| 浏览器 E2E | 真浏览器，从用户入口到可见结果 | `test:e2e` | Task 验收，本地跑（CI 不跑） |
| 真实模型 | 调用真实模型，见下一节 | `test:llm` | 显式运行，按受影响范围增量 |
| 评测实机 | 开发用评测（`packages/neuro-book/evals/`）里要真 Chrome、真 bwrap、另起进程控制环境或要等真实时长的用例：文件命名 `*.live.test.ts`，用 `describe.skipIf(process.env.NBOOK_EVAL_LIVE !== "1")` 包住 | `eval:live` | 改到评测的运行器时显式运行；默认的 `test` 与 CI 里显示为跳过 |
| 全量 | 以上全部 | — | 手动；CI 手动触发时跑全部包的快速类 |

浏览器 E2E 由 Playwright 在 Node 中运行（Bun 下启动浏览器时 CDP 握手会超时），用本机安装的 Chrome（`channel: "chrome"`），不下载 Playwright 自带的浏览器；文件命名 `*.e2e.ts`，与 `bun test` 的 `*.test.ts` 分开。被测服务由用例自己启动与停止，以便断言停止顺序与退出码。包脚本 `test:e2e` 自己构建；直接跑单个文件（`npx playwright test -c e2e/playwright.config.ts <文件>`，不带 `-c` 会报 “No tests found”）时不构建，改过前端或插件源码后要先把 `build:server`、`build:web`、`build:e2e` 三份产物都重建（带探针的宿主服务的是 `dist/e2e/web`，只重建前两份时它仍是旧页面，几十个用例一起失败、看起来像产品缺陷）。

官方站的浏览器 E2E 在 `packages/nb-site-web/e2e/`，配置与假接口也在那里，与应用的那份互不引用；包脚本 `test:e2e` 先构建再跑，端口用 `NB_SITE_WEB_E2E_PORT` 改（几个检出同时跑时各给一个）。多数场景对着构建产物与假接口（`e2e/fake-api.ts`，回答按合同的 schema 写）。真实冒烟在 `e2e/real/` 下，起真实的 `nb-site-server`，要求本机已能构建服务端与前端的产物；服务端只认 https 的站点地址与带 `Secure` 的 Cookie，冒烟用测试里的转发让浏览器看到 https 地址，做法写在那份 e2e 的文件头；只跑一种用 `--project fake` 或 `--project real`。

快速类单个测试的预算是 200 毫秒。`test:affected` 运行结束时列出超出预算的测试；超出的原则上改快（多半是固定等待或不必要的大数据），确实需要慢的（如性能基准）写明原因。

`bun run test:affected` 的选择方式：

- 缺省按改动：改动所在的包，加上直接或间接依赖它的包；根 `scripts/` 或根 `package.json` 有改动时加上根脚本测试（`.github/` 的 Issue 表单与标签由 `governance:check` 检查）；`bun.lock`、`bunfig.toml` 或 `patches/` 有改动时选中全部。`--since <rev>` 再算上与 `<rev>` 分叉以来的提交，`--all` 选中全部。
- `--package <名>`（可重复）：不看改动，只测指定的包，`scripts` 指根脚本测试；加 `--with-consumers` 连同依赖它的包。新增 workspace 包会改 `bun.lock`，缺省方式因此选中全部；这时改用 `--package <新包> --with-consumers`，每个包各写一次 `--package`（不收逗号分隔）。
- `--tier fast|e2e|llm`：运行哪一类，缺省 `fast`。
- `--files`：改动所在的包只跑受影响的测试文件（测试脚本是单条 `bun test` 时追加 Bun 的 `--changed`；写成 `bun run a && bun run b` 时逐步运行，其中单条 `bun test` 或 `vitest run` 的一步各自追加 `--changed`）。Bun 按导入关系选文件，不跨包追踪，依赖方的包仍整包运行；只经路径启动的文件（例如子进程入口）改了也选不到，扫描源码而不导入它的检查（例如 `packages/neuro-book/src/architecture.test.ts` 的依赖方向）也选不到，提交前去掉 `--files` 再跑一次。
- `--typecheck` 同时跑类型检查，`--dry-run` 只列出选中项和原因。
- 旧应用不参加。

包内再缩小到文件时，在包目录把测试文件路径传给 `bun run test <路径>`。在命令行给 `bun test` 传 `--path-ignore-patterns` 会盖掉 bunfig 里的同名设置（例如排除 DOM 测试的那条）；只想缩小范围时直接传测试路径。

### 服务进程测试

起被测服务进程、只经 HTTP 与命令行断言的测试（官方站的合同测试，底座是 `packages/nb-site-contract-tests/src/testing/site.ts`）：

- 起进程、跑命令放在 `beforeAll` 里，用例本身只发请求、读结果：Bun 的 junit 报告不把钩子的耗时算进用例，单个用例仍守 200 毫秒的预算。用例里非起进程不可、或要等被测程序自己的时限（例如就绪结果的复用窗口）的，在用例旁写明原因。
- 每个测试文件一个 `createTestTmpRoot`，各用例在根下建自己的数据目录；文件结束时先停进程再删根。
- 端口给 0，从被测程序的监听日志读实际地址，不先探一个空端口再交给子进程；就绪按 `/health/ready` 等到 200（`waitUntil`）。例外是断言“始终没监听”的负向用例（配置不合格的几条）：它们先让系统挑一个空闲端口再放掉、交给子进程，退出后核对那个端口连不上。局限：放掉之后到子进程启动之间别的进程可能占去这个端口，概率很小；子进程短暂监听又关掉也查不出来，要证明“从没监听过”得跟踪系统调用。
- 停止发 `SIGTERM` 并核对退出码；用例里起、没停的进程在 `afterEach` 里停掉，`beforeAll` 里起的在 `afterAll` 里停掉，`process.on("exit")` 对还活着的 `SIGKILL` 兜底；测试进程被 `SIGTERM`、`SIGINT` 取消时，底座先 `SIGKILL` 还活着的子进程，再按原信号结束自己。测试进程自己被 `SIGKILL` 时子进程会留下，按进程号结束。
- 子进程的环境只给明确列出的变量（`PATH`、`HOME` 与 `TMPDIR` 指向临时根下的空目录，加被测程序的配置），不继承测试进程的环境；工作目录是临时根。Bun 进程带 `--no-env-file`，否则它会读工作目录的 `.env`。
- 被测程序经路径启动，`--files` 选不到它：改了入口或模块后去掉 `--files` 再跑一次（见上面 `--files` 一条）。

## 真实模型测试

- **命名与开关**：会调用真实模型的测试放在 `*.llm.test.ts`，用 `@notnotype/neuro-book-test-support/llm` 的 `llmTestConfig()` 取配置，并以 `describe.skipIf(config === null)` 包住。只有显式设置 `NBOOK_LLM_TESTS=1` 才运行，是否调用模型由运行者的意图决定，不由环境里碰巧有没有凭据决定。包脚本 `test:llm` 设置开关并只运行这些文件；默认的 `test` 里它们显示为跳过。
- **凭据**：先看进程环境，没有时只从仓库根 `.env` 读 `DEEPSEEK_API_KEY`、`DEEPSEEK_API_BASE`、`REAL_MODEL_SMOKE_MODEL` 三个键；`REAL_MODEL_SMOKE_MODEL` 可覆盖模型（缺省 `deepseek/deepseek-flash`）。凭据不落盘、不打印、不进用例名。开关打开却缺凭据时用例跳过，证据记为“未验证”，不写成通过。
- **断言**：断言结构化结果（状态、字段形状、工具调用、落盘内容），不断言措辞。
- **何时运行**：真实模型调用会产生费用，运行前取得开发者授权（见 [`.omp/RULES.md`](../../.omp/RULES.md)）。改到模型相关代码的 Task 验收时，用 `bun run test:affected --tier llm`（加 `--files` 只跑受影响的文件）；CI 不运行（没有外部凭据）。
- **隔离**：测试使用独立的临时根；写入的配置只落在本次运行的隔离根内，结束时删除。

## 临时目录与环境键

1. **测试临时根统一在 `<系统Temp>/neuro-book/vitest/<runId>/`**：
   - 由 `@notnotype/neuro-book-test-support/vitest` 在每个 Vitest worker 启动时把
     `TMPDIR`/`TEMP`/`TMP` 指向该目录；测试里 `os.tmpdir()` / `mkdtemp(tmpdir()...)`
     运行期自动收敛；
   - 受控根不放在仓库 `.agent/tmp`：worktree 深路径叠加测试内部 UUID 目录名会超过
     Windows MAX_PATH（git 对象与 release staging 报 "Filename too long" /
     ENAMETOOLONG），系统 Temp 路径最短且 OS 会定期清理；
   - 每次 run 结束由 `@notnotype/neuro-book-test-support/vitest` 的 teardown 删除
     本 run 目录；并行 run 因 runId（8 位 hex）互不干扰；进程被强杀时由下一次 run 的
     setup 按 24 小时超窗兜底回收；
   - 所有 Vitest 配置的 `setupFiles` 第一项必须是该 setup 文件、`globalSetup` 必须包含
     该 globalSetup（含独立包配置）。
2. **测试自身必须清理自己创建的目录**：`afterEach` 收集并 `rm`。清理失败视为测试问题，
   不依赖全局清理兜底。
3. **进程被强杀等异常残留**由 `@notnotype/neuro-book-test-support/tmp` 的
   `sweepStaleTmpRoots()` 在每次 run 起点回收：只删除带合法 owner marker、超过 24 小时且
   owner 进程已死的真实目录；无 marker、symlink/reparse point、普通文件、窗口内目录和活跃
   owner 一律保留并报告。新增测试根使用 `createTestTmpRoot(name, purpose)`。
4. **禁止在仓库根、`.worktree/`、快照目录或系统 Temp 根直接创建业务临时数据**；仓库根下的
   `cache/`、`workspace/`、`logs/` 等业务目录不能被测试写入。
5. **脚本（非测试）的临时数据**使用 `@notnotype/neuro-book-test-support/paths` 分配的系统 Temp
   子目录，并且必须在 `finally` 中清理。
6. **验收/沙盒脚本**默认输出到 `<系统Temp>/neuro-book/acceptance/` 或 task/run 专用子目录，
   禁止把用户公共目录写为默认值；需要仓库外路径时通过参数显式传入，并打印实际路径。
7. **公开环境键由测试支持包拥有**；被测程序的命令这类只属于某个测试包的键由那个包拥有，Owner 一列写明：

   | 环境键 | Owner 与约束 |
   | --- | --- |
   | `NBOOK_HOST_SYSTEM_TEMP_ROOT` | `neuro-book-test-support` 的宿主 Temp locator；只供隔离测试或验收宿主注入绝对路径 |
   | `NBOOK_AGENT_TEMP_ROOT` | Agent 测试、fixture、cache、scratch 与 acceptance 的共同父根；必须是宿主 Temp 内的绝对真实路径 |
   | `NBOOK_AGENT_WORKTREE_ROOT` | governance/worktree 工具的 repo-relative locator；默认 `.worktree`，不得指向包源码或运行数据根 |
   | `NBOOK_TEST_TMPDIR` | Vitest global setup 为单次 run 写入；必须包含在 `NBOOK_AGENT_TEMP_ROOT` 内，普通测试不得长期覆盖 |
   | `NB_SITE_SERVER_COMMAND` | `nb-site-contract-tests`：被测的官方站程序，JSON 数组形式的 argv（例如 `["bun","--no-env-file","/abs/server.js"]`）；没设时用本仓库 `nb-site-server` 的源码入口，设错时测试报错、不退回缺省 |
   | `NB_SITE_PREVIOUS_SERVER_COMMAND` | `nb-site-contract-tests`：上一个发布版本的程序，形式同上；只给相邻版本测试用，没设时那一组跳过并在组名里写明 |
   | `NB_SITE_PREVIOUS_WITHOUT_INGEST`、`NB_SITE_PREVIOUS_WITHOUT_TELEMETRY_JOBS` | `nb-site-contract-tests`：上一个版本还没有统计的写入口、还没有统计的两个定时任务；`1` 时相邻版本测试跳过那一项并在用例名里写明，没设、空或 `0` 时照测，别的值报错。由 `nb-site-server` 的 `build:previous` 按基准提交的源码给出 |
   | `NBOOK_HEAVY_SLOTS` | `scripts/cli/heavy.ts`（不看 `CI`，缺省 2）与 `neuro-book-test-support/heavy-lock`（本机缺省 2，CI 缺省 0 不占槽）：重任务锁的槽数；`0` 不限。`--slots` 优先；不是非负整数时拒绝运行 |
   | `NBOOK_HEAVY_HELD` | `scripts/cli/heavy.ts` 与 `neuro-book-test-support/heavy-lock`：为 `1` 时命令或测试运行器直接运行、不抢槽；持有槽的进程给子进程环境自动带上，不手动设（绕过用法见“重任务锁”） |
   | `NBOOK_VITEST_MAX_WORKERS`、`VITEST_MAX_WORKERS` | `neuro-book-test-support/runner-limits`：Vitest `maxWorkers` 上限，本机缺省 2，CI 保持原配置（包配置不限，`scripts/vitest.config.ts` 保持 2）；前者优先（配置加载时会消费并移除 `process.env.VITEST_MAX_WORKERS`，避免 Vitest 4.1+ 用 `parseInt` 覆盖前者或错解百分比与 `0`）。正整数、1%–100% 百分比或 `0`（不限）；非法值拒绝运行 |
   | `NBOOK_PLAYWRIGHT_WORKERS`、`PLAYWRIGHT_WORKERS` | `neuro-book-test-support/runner-limits`：Playwright `workers` 上限，本机与 CI 缺省均为 1（避免端口与状态根冲突）；前者优先。正整数、1%–100% 百分比或 `0`（不限）；非法值拒绝运行 |

## 测试文件组织

- 测试文件与被测源码同目录，命名 `<module>.test.ts`；服务端需要 JSX 时用 `.test.tsx`；真实模型测试用 `<module>.llm.test.ts`；新应用的 Vue 组件测试用 `<module>.dom.test.ts`。
- **`testing/` 目录**放测试支持代码：测试工具、测试插件与测试入口、多个测试共用的场地（例如 `packages/neuro-book/src/plugins/storage/testing/world.ts`）、e2e 外壳。它可以带参数，但不含断言：断言写在测试文件里。产品代码不引用 `testing/`，也不引用内核的 `*/testing` 入口（`@notnotype/nb-runtime/lifecycle/testing`、`@notnotype/nb-runtime/remote/testing`）；唯一的例外是 e2e 构建配置（`vite.e2e.config.ts`）引用 e2e 外壳。`packages/neuro-book` 由 `src/architecture.test.ts` 检查。
- 新应用与新包用 Bun 自带测试器（`bun test`）。例外是新应用的 Vue 组件测试：Bun 不能加载 `.vue`，`*.dom.test.ts` 由 Vitest 在 happy-dom 里运行（`packages/neuro-book/vitest.config.ts` 沿用前端的 Vite 配置），包内 `bunfig.toml` 让 `bun test` 跳过它们，包脚本 `test` 依次运行两者；需要真实布局的交互走 Playwright；读样式表（`document.styleSheets`、`cssRules`）的行为也走真实浏览器：happy-dom 解析样式表时整块丢掉 `@layer`，而 Tailwind 生成的图标与工具类规则都在 `@layer` 里，在它里面测出来是空的。以下 Vitest 条目适用于这部分组件测试与仍用 Vitest 的既有包。
- 新应用里 `src/plugins/*/web/**/*.test.ts` 与 `*.dom.test.ts` 一样按浏览器类型配置检查（`tsconfig.browser-test.json`，带 DOM 库、没有 Bun 类型）；要导入服务端代码或 Bun API 的测试放在插件根目录（`src/plugins/<插件>/<module>.test.ts`），不放 `web/` 下。
- 每个 Vitest 配置显式声明 `root`（仓库根或包根），不依赖 `process.cwd()`；include 覆盖
  该作用域内全部测试文件。
- Vitest 包的全量测试统一用包脚本 `bun run --cwd packages/<pkg> test`（node 运行时）。`bun --bun` 直接运行 vitest 时部分依赖
  （如 zod）的 CJS/ESM interop 与 node 不同，过滤单文件可能误报
  `zod does not provide an export named 'z'`；以 node 运行时为准。Vitest 的用例（含 `scripts/` 的测试）跑在 Node 上，
  不用 Bun 专有的 `import.meta.dir`、`Bun.file` 这类接口，路径用 `fileURLToPath(import.meta.url)` 求：在 Node 下
  `import.meta.dir` 是 undefined，拼路径时抛 `ERR_INVALID_ARG_TYPE`。
- 测试含宿主专有模块的入口时，在对应宿主的真实子进程中验证行为；不要直接导入另一宿主的测试运行器，以免模块加载失败替代业务回归。
- 新增测试目录（如新 `scripts/<area>/`）必须同步加入对应配置的 `include`，否则测试
  永远不运行——「写了但从不跑」比没有测试更危险。
- 测试导入使用与源码一致的 `nbook/*` / `#manager/*` 别名，不使用跨项目相对路径。

## 平台与 CI

- 依赖 Windows 路径语义的测试用 `it.runIf(process.platform === "win32")`，其余平台跳过；
  POSIX 独有的信号语义测试用 `it.skipIf(process.platform === "win32")`。
- 测试不得依赖本机用户目录、`Program Files`、`C:\t145-*` 等机器特定路径；需要真实目录
  时全部使用 `mkdtemp(tmpdir()...)`（受控根）。
- CI（`.github/workflows/ci.yml`）在推 master 与 PR 上把下一节的验证门禁在干净机器上再跑一遍：`governance:check`、`docs:check`、
  `test:affected --typecheck`（基准是 PR 的 base 或推送前的 master，取不到共同祖先时跑全部），另一个 job 打应用包与 SDK
  并跑 `smoke:server`。e2e 与真实模型测试不在 CI 里跑。
- 改了 `.github/workflows/` 就跑 actionlint：`actionlint .github/workflows/*.yml`（没装时 `go install github.com/rhysd/actionlint/cmd/actionlint@latest`，直连慢加 `prox`，不进仓库依赖）。它认不得的新写法先对照 GitHub 文档确认，再用 `-ignore` 放过那一条并在工作流里注明（`release.yml` 的 `concurrency.queue`）。
- 干净机器上没有 `.nuxt/tsconfig.json` 这类生成物：相关测试配置使用独立的 esbuild transform（`oxc: false`），不依赖
  Nuxt prepare 的产物。

## 验证门禁

- 实施前确定当前目标的可观察行为、直接受影响边界与完成证据；有 Task 时写入快照，否则使用会话计划，不强制创建额外文件。
- 纯文档修改检查链接、结构与语义，不运行产品测试、typecheck、构建或浏览器；治理脚本变化仅运行直接相关脚本测试与类型检查。
- 实现变化运行受影响既有测试；类型表面改变才运行对应 typecheck。工具只支持全应用检查时运行一次，区分本次诊断与已有基线，不借失败扩大修复范围。CSS 生成物按包合同构建。
- 受影响的测试用 `bun run test:affected` 选出并运行，选择方式见[测试分类与运行](#测试分类与运行)；不默认跑全量。在 master 以外的分支上不给 `--since` 时按 `--since master` 算（分支上已提交的改动也算在内）；在 master 上只看还没提交的改动。
- 改了 `packages/nb-layout/src` 就在 nb-layout 下跑 `bun run api:check`：它先构建，再与入库的 `api/*.api.txt` 比，公开面变了照提示用 `api:report` 更新、与改动同一个提交（包的 `AGENTS.md` 的“稳定性标注与 API 报告”）。插件 SDK 转出的 nb-layout 名字变了，应用的 `src/sdk/sdk.test.ts` 会失败，照提示判断要不要提兼容起点。
- 浏览器 e2e 由 `test:affected` 选不到文件（`--tier e2e` 是整包），靠人挑：改了什么就跑覆盖它的文件。合入前的清单只跑一次，之后只重跑覆盖改动的文件和失败项；开第二轮大范围前先说清哪条证据失效了，说不出就不跑。已知会因别的 Work 失败的文件不跑了再读结果。大范围 e2e 跑着的时候不改清单里的测试文件、不重新构建：一个 worker 时测试文件是跑到它才加载的，构建产物也是边跑边读，中途改了，后面跑的已经不是开始时那份代码。
- `packages/neuro-book` 的 Playwright 配置替这条把关：一次选中超过 8 个文件时拒绝运行（`e2e/wide-run-guard.ts`，整包也算；`--last-failed`、`--list`、`-g` 放行），确实要大范围跑时命令前加 `NB_E2E_WIDE="这轮要消除什么不确定性"`，理由打印在日志里。写理由时写具体的不确定性，“最后验证”不算。
- Playwright 的输出目录（失败用例的 trace 与错误现场、`--last-failed` 读的 `.last-run.json`）按检出分开，在 `<系统Temp>/neuro-book/playwright/<套件>/<检出名>/` 下，检出名是检出目录名（截到 24 个字符）加整条路径的哈希前 8 位（`@notnotype/neuro-book-test-support/paths` 的 `resolveAgentPlaywrightRoot`，`neuro-book` 与 `nb-story` 两份配置都用它）。几个 worktree 同时跑 e2e 不会互相清掉失败现场，`--last-failed` 只读本检出上一次的失败。同一个检出里每次开跑仍会清空自己的目录：要留的失败现场先拷走，或先看完再开跑。
- 新增默认显示的视图、活动条目或设置项时，受影响范围要包括假定初始布局的外壳 e2e（`workbench-*`、`plugins`）；新增或改动 Lab 场景的组件，还要跑 `lab-scenes`。
- lab-scenes 被与本 Task 无关的既有失败（加载失败、页面错误）挡在版面检查之前时，新增或改过的场景用 `nbdev shot` 截图，报告里的 `measure`（越界、光晕与外扩环被裁）与 lab-scenes 是同一套测量，可代替重跑。
- 提交前先看到验证结果：测试与提交不写在同一条命令里。
- 改了 e2e 或测试文件，也要在最后一次改动之后重跑类型检查：`tsconfig.browser-test.json` 覆盖 `e2e/` 与 `*.dom.test.ts`，Playwright 与 Vitest 的转译不查类型，用例跑得过不等于类型检查过。
- `docs:check` 与 `governance:check` 的失败始终检查全仓；警告默认只逐条列出未提交改动涉及的文件，其余合成一行计数。上面三个命令都按同一改动范围工作：默认是未提交的改动（含未跟踪文件），`--since <rev>` 再算上与 `<rev>` 分叉以来的提交，`--all` 不按改动裁剪。
- 局部 UI 按 [UI 验收分档](#ui-验收分档) 取证，不为超出该档的覆盖额外加测；改动面更广或存在具体未解风险时，说明要消除的不确定性再扩大；不因“最后验证”默认跑全主题、全库测试或生产构建。UI、迁移、集成和发布的既有授权边界不变。
- 长期测试按[测试写法](#测试写法)保护可观察合同、边界与时序。用户报告的现象作为事实处理；bug 修复的测试按该节“bug 修复的测试”判断加在哪里，没有合适切入点时以聚焦 smoke 说明缺口。
- 打包、发布和 CI 相关的验证在主工作区或干净克隆里跑：`.worktree/<名>` 往上两层就是主工作区，按错误基准解析的相对路径会碰巧落到主工作区的文件上，在 worktree 里看不出来。
- 失败先区分产品、测试模型和环境，修直接根因后只重跑失效项。后续代码／环境变化使证据失效、真实失败或新增具体风险才重跑或扩大；叙事更新与新 revision 本身不使有效证据失效。
- 性能断言失败或用例等待超时时，先在同一负载下做对照（拿掉本次改动再跑，或在分支基点上跑），再判断是不是本次改动造成的；不要只凭重跑一次过了、或基线在另一种负载下过了，就下结论。
- 证据文件里记录的命令要能原样重跑出其中的结果；用了过滤或统计的，把完整命令写进去，不用占位说明代替。
- 当前目标的所需证据齐全且无范围内未解决缺陷即交付，不为更多截图、报告格式或各 Skill 清单继续检查。命令结果与覆盖边界以文字摘要写进 Task 一次；完整截图集与原始输出按复现或交接需要保留在本地 `.local/agent/works/<workId>/tasks/<taskId>/`，少量精选截图与不可重现的测量数值作为证据入库，体积上限见 [本地与入库](../../.agents/works/README.md#本地与入库)；必要但不可恢复的工具输出保留最小持久副本，不默认新建证据包。
- 验收脚本在构建失败等原因导致检查没有执行时，必须以非零退出；调用方除了看退出码，还要核对报告里没有未判定的项。
- 用验证结果决定后续步骤（提交、合入）时，按验证命令自己的退出码判断，不经管道截取输出后再接 `&&`。
- `git rebase`、`git merge` 之后先确认成功再构建和测试：串在一条命令里时，冲突的工作树照样往下跑，构建失败或测试结果都作废。
- 既有失败与本次失败分开报告，不能把“focused 通过”写成“全量通过”；远端登记 Issue 仍需授权。

### 重任务锁

本机常有几个会话同时跑类型检查、构建、e2e 与整批测试，每个 tsc 或 vue-tsc 程序约 2.5 GB，叠起来容易把机器压到高负载导致超时误报。重命令与直接运行的 Vitest / Playwright 统一按槽排队，不再手工看负载空等：它们共用系统临时根 `neuro-book/heavy-lock/` 下的同一组槽文件（与本机 `~/.agents/bin/heavy` 的主槽互相算数；本机 `heavy` 另支持先到先跑及 2 槽 `--light` 小测试快车道），抢到一个槽才开跑，结束或进程退出（包括被 SIGKILL）时立即放锁，不判旧、不需要清理。

- **默认进程数限制**：各包的 Vitest 与 Playwright 配置集中引用 `@notnotype/neuro-book-test-support/runner-limits`（经 `./vitest` 与 `./playwright` 转出）。本机默认 Vitest `maxWorkers = 2`、Playwright `workers = 1`；CI 保持各配置原并发（包级 Vitest 不限、`scripts/vitest.config.ts` 保持 2、Playwright 保持 1）。可用 `NBOOK_VITEST_MAX_WORKERS`（或 `VITEST_MAX_WORKERS`）与 `NBOOK_PLAYWRIGHT_WORKERS`（或 `PLAYWRIGHT_WORKERS`）放宽（前者优先，支持正整数、1%–100% 百分比或 `0` 不限）。
- **哪些命令自动占槽**：
  - `bun run test:affected` 运行的每条命令（类型检查、`bun test`、`vitest`、构建、e2e；`--dry-run` 列出的仍是原命令）；`packages/neuro-book` 与 `packages/cosmos` 的 `typecheck`、`packages/neuro-book` 的 `test:e2e`（经 `scripts/cli/heavy.ts`）。秒级的轻命令（`governance:check`、`docs:check`）不走。
  - **直接起的 Vitest 与 Playwright**：各包配置的 `globalSetup`（`@notnotype/neuro-book-test-support/vitest` 与 `@notnotype/neuro-book-test-support/playwright`）经 `@notnotype/neuro-book-test-support/heavy-lock` 自动抢同一组槽。Node 进程不原生支持 `flock`，由一条随 `stdin` 管道绑定的轻量 Bun 持锁子进程持有 OS 文件锁；主进程正常结束或被 SIGKILL 时管道写端关闭，子进程随即清理展示文件并放锁退出。
- **不卡交互与单用例**：
  - Vitest 跳过占槽：监听/UI 模式（`watch` / `ui`）、首个位置参数为 `list` 的列表子命令、单用例过滤（`-t` / `--testNamePattern`、`file:line`）及 VS Code Vitest 扩展（`VITEST_VSCODE`）。不带单用例过滤的整包或整文件 `vitest run`（含 `vitest run list` 这类文件名过滤）会占槽。
  - Playwright 跳过占槽：VS Code 扩展常驻服务（`playwright test-server`）、`--list`、`--ui`、`--debug`、`--watch`、`PWDEBUG`、VS Code 复用上下文（`PW_TEST_REUSE_CONTEXT=1`）、显式 `-g` / `--grep` 及 `file:line` 单用例定位。整文件或整包 `playwright test` 会占槽。
  - CI 环境未显式设 `NBOOK_HEAVY_SLOTS` 时，Vitest / Playwright 的自动重任务锁跳过（零额外开销）；`scripts/cli/heavy.ts` 本身不看 `CI`，缺省仍是 2 个槽。
- **缺省两个槽**：本机同时最多跑两条重任务，第三条等。`NBOOK_HEAVY_SLOTS=3` 或 `--slots 3` 改槽数，`--slots` 优先。
- **怎么看谁占着**：等待的一方立刻、之后每 30 秒向标准错误写一行 `等重任务槽：<自己的标签>，占着的：<标签>（pid <pid>）、…`；槽文件旁的 `slot-<i>.json` 记着持有者的标签、pid 与开始时间，只作展示，不据此判断锁是否有效。
- **绕过与防死锁**：`NBOOK_HEAVY_SLOTS=0` 不限；`NBOOK_HEAVY_HELD=1` 让这一条直接运行。持有槽的进程（含 `heavy.ts`、本机 `heavy` 及其 `--light`、Vitest / Playwright `globalSetup`）会自动给本进程及子进程环境带上 `NBOOK_HEAVY_HELD=1`，嵌套调用不会死锁。
- **直接用**：`bun scripts/cli/heavy.ts [--label <名字>] [--slots <N>] -- <命令 参数…>`。
- **为什么直接 `bun test` 不走 `bunfig.toml` preload 占槽**：实测 Bun 1.4.4 没有运行器级 `globalSetup`：`bunfig.toml` 只读当前工作目录而不向上继承（子包和子目录直接跑会漏）；`preload` 内 `process.argv` 与 `Bun.argv` 均被改写成当前测试文件，无法跨平台区分 `--watch` 与 `-t` 单用例；`--isolate`（`dev-panel` 已使用）在每个测试文件间重置 `process.env` 与 `globalThis` 并重跑 `preload`，同进程重入 `flock` 会死锁，`--parallel` 也会让每个 worker 各自抢槽。默认 `bun test` 本身是单进程顺序执行；整批或重包 `bun test` 请经 `bun run test:affected` 或外包 `scripts/cli/heavy.ts` / 本机 `heavy` 排队。
- **已知限制**：直接跑 `tsc`、`bun test`，或在没有 `vitest.config.ts` 的目录（含仓库根）不带 `-c` 直接跑 Vitest，均不受配置限制与自动占槽；`scripts/cli/heavy.ts` 与测试库不保证先来先得（本机 `~/.agents/bin/heavy` 另有队列锁按先到先跑排队）；Playwright 内置 `webServer`（如 `nb-ui` 的 `nuxt dev`、站点预览服务）先于 `globalSetup` 启动，排队时会提前占用内存和端口，同端口第二次运行会直接报端口冲突而非排队，`NB_UI_E2E_REUSE_SERVER=1` 复用的服务也可能随前一次运行结束而消失；`PATH` 中缺少 `bun` 时（例如部分 GUI IDE）持锁进程会启动失败，报错里会提示设 `NBOOK_HEAVY_SLOTS=0` 绕过；`heavy.ts` 进程被 SIGKILL 时槽立刻放掉，但它起的命令成了孤儿还会跑到结束，这段时间不占槽；信号只转发给命令本身，孙进程是否收到由命令决定。

## 浏览器工具

- 优先使用宿主内置、运行在隔离浏览器配置中的浏览器自动化（如 OMP 的 `browser.open`、`tab.observe`、`tab.run`）。宿主没有这类能力、内置能力存在具体缺口或用户指定 CLI 时，使用 `playwright-cli`。
- 页面业务失败不构成换工具的理由；先区分产品、环境和工具问题。任何浏览器工具都不自动授权安装依赖、修改全局配置、接入用户日常浏览器及其登录态或迁移数据；直接驱动用户浏览器的集成（如 Claude Code 的 Claude in Chrome）只在用户明确要求时使用。
- 普通 UI 运行验证不自动升级为完整人工评测：Agent 用上述工具自检属日常验证，不需要额外授权；用真实数据跑完整用户旅程的人工评测需单独取得授权，不得用 focused 测试冒充未执行的浏览器场景。

### UI 验收分档

浏览器取证按改动面分档，做到本档要求即可，不默认扩到全主题、全视口：

| 改动面 | 必备取证 |
| --- | --- |
| 普通 UI 改动 | 走实际交互路径（点击、输入、跳转等），核对一个代表状态 |
| 主题变量或窄屏布局 | 追加受影响的主题组合或 390px 视口 |
| nb-ui 共享基础组件 | 主题轴 × 配色轴四组合（nbook/macos × light/dark），外加 390px 视口；新组件另在减弱动效与减弱透明度下各截一次（`lab:shot --media`，设计语言“六、无障碍”） |

- 每项给出实测结果（元素计算样式 ↔ 同名变量解析值、几何、交互前后差异），不用静态推断或截图观感冒充实测；所用工具做不到时按本节首条改用备用工具，仍做不到的如实说明未做。
- 会自己消失的界面（一次性通知缺省 3.2 秒后消失）不靠 UI 自动化或截图去赶：验收以产品留下的可持久信号为准（页面交回宿主后写的诊断、状态文件），读到文字只作补充证据；产品没有这种信号时，在被测代码里加一条 info 诊断。
- 有过渡的切换（出现与消失、换内容，尤其放在 `Transition` 里的）在开发服务的真实页面上点一遍，浏览器不减弱动效：e2e 跑的是生产构建、并且减弱动效（`reducedMotion: "reduce"`），dom 测试里 `@vue/test-utils` 缺省把 `Transition` 换成直接画出子节点的替身，这两层都看不到开发构建里过渡收不了尾的问题（例如组件模板根上多了一条注释，生产构建剥掉它，开发构建里的先出后进过渡卡住）。要长期看住的切换，dom 测试挂载时写 `global: {stubs: {transition: false}}` 用真实的过渡。
- 分档只决定取证范围；人工评测的授权要求见本节「普通 UI 运行验证不自动升级为完整人工评测」一条。

## 通用包测试合同（2026-09-11）

见 [generic-packages.md](generic-packages.md)。

## 用户视角人工评测

旧产品的人工评测体系（判定与证据合同、用户旅程、执行步骤与报告格式）已归档到 [`../archived/testing/manual-eval/`](../archived/testing/manual-eval/README.md)，只作参照；新应用的人工评测在功能足够后另行建立。
