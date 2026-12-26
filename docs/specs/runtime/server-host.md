---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: runtime.server-host
owners:
  - application-runtime
  - nb-host
---

# 服务端宿主：内核拥有进程

## 目标与非目标

服务端进程由宿主适配器与内核拥有：进程入口建立唯一的运行实例，按产品清单登记插件，执行启动门禁，由 `nbook.http` 插件监听 HTTP 端口，宿主另开内核 RPC 端口承载远程服务（[远程服务与 RPC 协议](plugin-channel.md)）；宿主还管理项目：每个打开的项目一个子进程（[项目与项目实例](projects.md)）。一个状态根同一时间只跑一个服务端：进程先认领状态根，认领不到就退出。所有停止来源汇合到同一个有序停止流程，先封闭接纳并排空 HTTP 与 RPC，再停止项目子进程，最后按依赖逆序关闭插件；启动失败与停止结果以约定的退出码报告。开发模式与生产在同一套内核语义下运行。

明确不承诺：

- 不定义交付：npm 应用包与 `nbook` 见 [`runtime.cli`](cli.md)，桌面版见 [`runtime.desktop-shell`](desktop-shell.md)；本 Spec 只定义它们依赖的托管合同（输出里的“托管宿主”）。
- 不定义浏览器宿主（[`runtime.browser-host`](browser-host.md)）与主线程卡死看门狗（[`runtime.stall-watchdog`](stall-watchdog.md)）。
- 不定义 Session Store 租约本身（[`agent.session-store-lease`](../../archived/specs/agent/session-store-lease.md)），只规定租约失效作为停止来源。
- 不支持一个进程中同时存在两个产品运行实例。

## 术语与参与者

- **宿主入口**：`packages/neuro-book/src/server/main.ts`；生产运行它的 Bun 打包产物，与全部后端代码处于同一模块图。
- **运行实例**：`runtime.application` 定义的一次启动；本能力中每个进程一个。
- **产品清单**：`packages/neuro-book/src/manifest.ts`，列出本应用加载的插件；后端按它装配插件的后端入口。
- **启动必需插件**：服务端入口失败即启动失败的插件。当前清单中有服务端入口的插件（`runtime.diagnostics`、`nbook.http`、`nbook.commands`）都是启动必需。它们的浏览器入口按窗口判定（[`runtime.browser-host`](browser-host.md)）。
- **停止来源**：进程信号（SIGTERM、SIGINT、SIGHUP；关掉终端时进程收到 SIGHUP）、标准输入停止通道、停止请求（见“停止请求”）、Session Store 租约失效、启动失败、进程级未处理异常、重启请求（见“重启请求”）。启动失败由内核自行关闭已取得的资源；就绪前的请求都在等待、没有被接纳，因此不需要排空。
- **标准输入停止通道**：以 `--stop-stdin` 启动时，标准输入读到一行 `stop`、或标准输入结束（父进程已不在），都请求停止。Windows 上外部进程不能合作发送信号，开发监督进程与 smoke 用它停止后端。
- **排空**：停止接纳新请求、等待在途请求结束的阶段。
- **开发监督进程**：开发模式下启动并在后端文件变化时有序重启后端进程的进程。
- **重启托管者**：拉起服务端、在它为重启而退出（退出码 77）时重新拉起的进程：桌面壳（[`runtime.desktop-shell`](desktop-shell.md)）、`nbook start` 的父进程（[`runtime.cli`](cli.md)）与开发监督进程。
- **项目子进程**：服务端为每个打开的项目起的 Bun 子进程，里面是 `project` 位置的运行实例（[`runtime.projects`](projects.md)）；归服务端的项目管理器所有。
- **实例认领**：进程在状态根派生的本地地址上监听一个套接字（Unix 域套接字；Windows 上是命名管道），监听成功即认领了这个状态根。套接字由内核持有：进程活着（包括被暂停）就一直占着，进程结束立即释放。
- **实例应答**：已认领的进程在认领套接字上回答 `hello` 请求，说明自己是谁、在什么状态、地址在哪；`nbook` 命令行（[`runtime.cli`](cli.md)）据此找到运行中的实例。

## 输入与前置条件

- 启动参数：环境变量 `NBOOK_STATE_ROOT`（状态根，必填；日志写在 `<状态根>/logs/`）、`NBOOK_HOST`（缺省 `127.0.0.1`）、`NBOOK_PORT`（缺省 4217，0 表示由系统分配）、`NBOOK_WEB_ROOT`（前端构建产物目录，可选；相对路径按工作目录解析）、`NBOOK_RPC_PORT`（内核 RPC 端口，缺省 4218，0 表示由系统分配；浏览器总是经引导接口得知实际端口，固定缺省让 TUI 与脚本不经引导接口也能连上。两个端口都没有给出、缺省端口有一个被占用时，两者成对加 100 顺延再试（4317 与 4318、4417 与 4418，依次类推），至多 10 组，用上顺延的端口时记一条 `server.ports.shifted` 警告；显式给出的端口被占用照旧启动失败）、`NBOOK_ALLOWED_ORIGINS`（逗号分隔的额外页面来源，给页面不由本进程 HTTP 端口提供的情形，即开发模式的页面服务）、`NBOOK_PROJECT_GRACE_MS`（项目宽限期，缺省 300000）、`NBOOK_PROJECT_START_MS`（项目子进程报告启动结果的截止，缺省 30000）、`NBOOK_PROJECT_STOP_MS`（每个项目子进程的停止截止，缺省 20000；三项都是 1..2^31-1 的整数毫秒）、可选的 `NBOOK_RUN_FORM`（本次实例的运行形态：`desktop`、`cli`、`service` 或 `development`，缺省按实例种类 `kind` 推导）、`NBOOK_SUPERVISOR_PID`（托管父进程的进程号，如 `nbook start` 的监管父进程或桌面壳）与 `NBOOK_INSTANCES_DIR`（覆盖用户级活跃实例发现目录，供隔离测试与验收使用；未给时取 [`runtime.cli`](cli.md) 平台缺省状态根下的 `instances/`）；命令行 `--stop-stdin`；`--restart-supervised` 表示有重启托管者，`--restarted` 表示这次是重启托管者在退出码 77 之后拉起的（见“重启请求”）。这两项只经命令行给出，不读环境变量：环境变量会被项目子进程与服务端起的其它进程继承，没有托管者的服务端会误以为自己可以重启。参数无效时写出一行致命诊断并以 1 退出，不建立运行实例。内核不自行扫描替代根。
- 未加载鉴权插件时只允许监听回环地址（`127.0.0.1`、`::1`、`localhost`），其它地址按参数无效处理；HTTP 与 RPC 端口监听同一地址。`NBOOK_ALLOWED_ORIGINS` 的每一项必须是回环主机上的 `http` 来源（`http://127.0.0.1:<端口>` 之类，不带路径），否则同样按参数无效处理。
- 内置插件随产品清单构建；已安装插件来自状态根（[`runtime.plugin-install`](plugin-install.md)）。
- 生产与开发都运行在 Bun 上。

## 输出与可观察行为

**实例认领：** 进程读完启动参数后、写状态根之前（处理插件的待生效变化、写日志、登记表、起项目子进程都在后面）先认领状态根：

- 状态根不存在就建出来；认领的那几毫秒持有认领锁 `<状态根>/server.claim.lock`，两个进程同时认领时恰好一个成功。
- 认领地址是 `<状态根>/server.sock`；这个路径超过 100 字节（Unix 套接字路径的上限是 104 到 108 字节）时改用 `$XDG_RUNTIME_DIR`（没有时用系统临时目录）下的 `nbook-<状态根真实路径的 sha256 前 16 位>.sock`。Windows 是 `\\.\pipe\nbook-<同一哈希>`。套接字文件只给本用户读写。
- 地址上有实例应答：以 1 退出，致命诊断 `runtime.state-root.busy` 带对方的 pid、地址、种类与状态，不动状态根。连上了但 3 秒内没有应答（对方被暂停或卡住）：同样以 1 退出，不接管。连不上（套接字文件是崩溃留下的，或者没有）：删掉残留文件后认领。
- 应答协议：客户端发一行 `{"type":"hello"}`，实例回一行 JSON 后关闭连接：`{schema: 1, pid, version, kind, status, url, rpcUrl, plugins, runId?, runForm?, startedAt?, supervisorPid?}`。`kind` 是 `product`（产品入口与 `nbook start`）、`development`（开发会话的后端）或 `fixture`（测试入口）；`status` 是 `starting`（已认领、还没就绪）、`ready`（运行实例可用）或 `stopping`（停止序列已开始）；`url` 是可以在浏览器打开的页面地址，还没就绪或开发会话的后端（页面在页面服务那边）为 null；`plugins` 是本次启动的第三方插件 `{safeMode, items: [{id, version, state}]}`，就绪前为 null；`runId`（本次运行的随机标识）、`runForm`（`desktop`、`cli`、`service` 或 `development`）、`startedAt`（就绪时刻的毫秒时间戳）与 `supervisorPid`（托管父进程的进程号或 null）在就绪后一并发布，均为可选字段，使不带它们的旧版本（`<= 0.21.4`）实例仍按运行中识别。认领一成功就应答，所以已认领、还没监听 HTTP 的这段时间里也找得到它。读者按完整的结构校验应答，不合协议（字段缺失、旧版本、别的程序）当作没有应答；请求与应答各限 1 MB，连上之后 3 秒内不发完请求的连接被断开。
- 停止结算之后放下认领：断开还连着的客户端、关闭监听并删掉自己建的套接字文件；装配失败、认领之后的插件准备失败时同样放下。状态迁移失败、账本读不懂或账本里有本版本不认识的迁移时同样放下。被 `SIGKILL` 等强制结束时留下套接字文件，不挡下一次认领。

**状态迁移：** 认领成功之后、启动序列之前（先于处理插件的待生效变化、建诊断存储与写日志），进程按 [`runtime/state-migrations.md`](state-migrations.md) 把状态根里的数据整理成本版本认得的布局；迁移期间认领应答的 `status` 是 `starting`。迁移失败、账本读不懂（退出码 78）或账本里有本版本不认识的迁移（退出码 79）时不进入启动序列：写出一行致命诊断，放下认领，以该退出码结束，不建立运行实例、不监听端口。停止通道与进程信号监听在启动序列第 1 步才挂接，所以迁移期间：标准输入上的 `stop` 与标准输入结束留在管道里，挂上停止通道后立即读到，有序停止；SIGINT、SIGTERM、SIGHUP 是信号的缺省动作，进程立即结束，迁移幂等、下次启动收敛。

**启动序列：**

1. 读取启动参数；建立诊断存储（记录能力先于任何插件存在）、服务端的远程节点与路由，并监听内核 RPC 端口，在标准输出打印一行 `RPC listening on ws://<地址>`；RPC 端口监听失败（含显式给出的端口已被占用、缺省端口顺延 10 组仍被占用）时写出致命诊断并以 1 退出，不建立运行实例。然后建立运行实例：根作用域、服务装配、插件宿主（远程节点交给插件宿主）、项目管理器（本地能力 `projectsKey` 放进清单，路由的绑定与 `{project}` 访问回调接到它）、本地能力 `stateRootKey`（状态根，插件要在状态根下放东西时依赖它）与 `clockKey`（时钟，插件的计时与截止经它，测试可换成手动时钟）；挂接进程信号、未处理异常与停止通道，每个实例只挂接一次。
2. 发现：产品清单中的插件，加上状态根中已启用插件的清单（[`runtime.plugin-install`](plugin-install.md)）。
3. 登记：按 [`runtime.plugin-manifest`](plugin-manifest.md) 校验与推导，不执行插件代码。启动必需插件的服务端入口受阻或清单无效时启动失败。
4. 启动激活：启动必需插件的入口与声明 `onStartup` 的入口，依赖先于依赖者（`runtime.diagnostics` 是依赖图的根）。
5. `nbook.http` 激活后用 Bun 监听，并在标准输出打印一行 `Listening on <地址>`。端口先监听，请求等待运行实例就绪，就绪后处理；宿主自有接口 `GET /api/runtime/health` 在就绪后返回 200。RPC 端口同样先监听：升级请求等运行实例就绪后才核对来源并升级，启动失败时得到 503。
6. 其余入口按激活事件懒激活。

**请求分发：** `nbook.http` 定义贡献点 `http.routes`。插件的服务端入口提交一个处理器（通常是 Hono 应用），贡献 id 写插件自己的 id（贡献点内的 id 唯一，见 [`runtime.plugins`](plugins.md)），挂到 `/api/<插件 id>/`，处理器收到的路径已去掉这个前缀；入口停止时摘下，之后的请求得到 404，摘下前的过渡期得到 503。`/api/runtime/` 留给宿主自有接口：`/health`，以及浏览器引导接口 `/browser-bootstrap`（[`runtime.browser-host`](browser-host.md)）。

**处理器抛错：** 处理器（含宿主自有接口）抛错时，请求得到 500 与 JSON 的 `{error: {code: "internal-error", message}}`，诊断记一条 `error` 级的 `http.request.failed`，带插件与路径。Hono 应用缺省会接住错误、回纯文本 500，所以 Hono 写的路由要设 `onError(rethrowRouteError)`（`nbook.http` 的合同导出）；`HTTPException` 是给客户端的响应，状态码照旧，不进诊断。抛错时客户端已经断开（例如上传到一半取消）不算服务端出错：诊断是 `debug` 级的 `http.request.aborted`。

**内核 RPC 端口：** 协议、握手与 `Origin` 规则见 [远程服务与 RPC 协议](plugin-channel.md) 的“WebSocket 传输与握手”。允许的来源是本进程 HTTP 端口在三个回环别名上的来源（`http://127.0.0.1:<端口>`、`http://localhost:<端口>`、`http://[::1]:<端口>`，端口取实际监听的端口），加上 `NBOOK_ALLOWED_ORIGINS`；比较前按 URL 规范化。服务端用 WebSocket ping 发现失联客户端：空闲 120 秒且不回应即断开。

**HTTP 端口的来源核对：** 未加载鉴权时，分发请求之前先核对两件事，对所有路由（含宿主接口与页面资源）都适用：
- `Host` 必须是回环名（`127.0.0.1`、`localhost`、`[::1]`，可带端口）或 `NBOOK_ALLOWED_ORIGINS` 里来源的主机，否则 421 `misdirected-host`。这一条防 DNS 重绑定：重绑定后攻击页与本机端口同源、GET 请求不带 `Origin`，只有 `Host` 分得出来。
- `GET`、`HEAD` 以外的请求带了 `Origin` 且它不是允许的来源（与 RPC 端口同一份：HTTP 端口的三个回环来源加 `NBOOK_ALLOWED_ORIGINS`；`null` 不是允许的来源）时为 403 `origin-not-allowed`。不带 `Origin` 的本机进程照常放行（见已知限制）。
错误体是 HTTP 端口统一的 `{error: {code, message}}`。

**页面资源：** 设置了 `NBOOK_WEB_ROOT` 时，`/api/` 之外的路径由前端构建产物提供：只有 GET、HEAD；路径（含符号链接）不能越出该目录；没有扩展名的页面路径回退到 `index.html`，`/assets/` 下与带扩展名的缺失文件是 404；`/assets/` 下的文件长期缓存（Vite 只往这个目录放文件名带内容哈希的产物），其余（含 `index.html`）每次重新验证。页面资源同样经过准入，就绪前等待、排空期间 503。目录缺少 `index.html` 时 `nbook.http` 激活失败，即启动失败。未设置时 `/api/` 之外的路径一律 404（开发模式由 Vite 提供页面）。`/api` 命名空间（按解码后的路径判断）里没有匹配的路径不回退到页面。

**停止序列：** 任一停止来源触发后：

1. 同步封闭接纳：`nbook.http` 停止接纳新请求、RPC 路由停止接纳、项目管理器停止接纳（之后的打开项目与客户端绑定被拒，见 [`runtime.projects`](projects.md) 输出第 11 条）。三处在同一个同步段里关闭，排空期间不会再有项目被打开。
2. HTTP 与 RPC 同时排空，两者都结束后才进入下一步：
   - `nbook.http` 停止接纳新请求：排空期间保持监听，对新请求返回 503；关闭已登记的事件流（不计入等待）；等待在途请求结束，排空上限 20 秒，超时后继续后续步骤并记为关闭未完成的一项。在途从请求被接纳起，到处理器返回且响应正文发送完毕（或被客户端取消）为止。客户端断开时处理器若还没返回，仍计入在途，因为它还在使用插件资源；处理器应响应请求的取消信号。
   - RPC 路由停止接纳（新的升级得到 503，已连接客户端的新 hello、新请求与新订阅被拒），再排空路由已接纳的在途远程请求，上限同为 20 秒，超时记为关闭未完成的一项。
3. 停止全部项目子进程并等它们真实退出：每个子进程的截止为 `NBOOK_PROJECT_STOP_MS`，到时强制结束并记为外部观察到的终止；有子进程被强制结束或以非 0 退出码结束时，记为关闭未完成的一项。子进程停止期间服务端插件与路由仍可用，供项目实例收口时调用。
4. 其余插件入口按依赖逆序关闭（依赖者先、提供者后），`runtime.diagnostics` 最后关闭。服务端插件提供的远程服务随入口停止撤回，客户端的订阅随之结束。
5. 关闭 RPC 路由的全部链路并停止监听 RPC 端口。插件关闭期间链路保持，客户端看到的是服务不可用，而不是断线。
6. 以退出码结束进程：

| 结果 | 退出码 |
|---|---|
| 正常停止且全部关闭完成 | 0 |
| 启动失败；进程级未处理异常；或停止中有步骤失败、超时 | 1 |
| Session Store 租约失效触发的停止（无论关闭是否完成；随 Session Store 插件实现） | 75 |
| 主线程卡死被看门狗结束 | 76（[`runtime.stall-watchdog`](stall-watchdog.md)） |
| 重启请求触发的停止，停止期间没有再收到别的停止来源；停止中有步骤失败、超时也是它 | 77（见“重启请求”） |
| 状态迁移没有完成：迁移失败或账本读不懂；发生在启动序列之前，认领已放下 | 78（[`runtime/state-migrations.md`](state-migrations.md)） |
| 状态根已被更新的版本整理过：账本里有本版本不认识的迁移，或账本的 `schema` 更高；发生在启动序列之前，认领已放下 | 79（[`runtime/state-migrations.md`](state-migrations.md)） |

- 多个停止来源先后到达时只执行一次停止；退出码取更具体的原因：已请求 75 后再请求 1 仍以 75 退出。75、76 优先于 77。重启请求之后又收到别的停止来源（信号、标准输入停止、进程级未处理异常），表示要停而不是重启：退出码按没有重启请求时的规则算（0 或 1），托管者不再拉起。
- 启动失败时先同步写出一行致命诊断（原因、失败的门禁或插件入口），再有序停止已取得的资源，然后以 1 退出；不依赖未捕获异常终止进程。内核关闭完成后再写一行 `runtime.startup.causes`，列出各失败入口的具体错误（紧急通道只带入口与代号，不带错误正文）。等待就绪的请求在致命诊断写出时即得到 503 `startup-failed`，先于监听关闭。按清单装配插件本身失败（还没有运行实例）时同样先写出致命诊断，再以 1 退出。
- 进程级未处理异常（未捕获异常、未处理的 Promise 拒绝）：同步写出致命诊断，按停止序列有序停止，以 1 退出。
- 关闭未完成时，进程退出前补写诊断存储中已接受的记录。

**托管宿主：** 桌面壳这类托管宿主用自己的 Bun 运行应用包里的托管入口 `server/main.js`，与产品入口是同一次构建、同一份服务端（`kind` 为 `product`）。托管宿主依赖、按接口变更处理的只有下面几样：

- 状态根经环境变量 `NBOOK_STATE_ROOT` 给出（必填，同“输入与前置条件”）；页面资源由托管宿主经 `NBOOK_WEB_ROOT` 指向应用包的 `web/`（服务端不猜测默认目录）；
- 以 `--stop-stdin` 启动，标准输入的一行 `stop` 与标准输入结束都走有序停止（术语“标准输入停止通道”）；Windows 上这是唯一的有序停止渠道；
- 就绪与页面地址从认领应答读（`status` 为 `ready` 时的 `url`），不读标准输出的文字；
- 退出码（下面的“停止序列”第 6 步）。还有启动序列之前的 78（状态根数据的整理没有完成，处理后重试）与 79（状态根已被更新的版本整理过，要装回不低于它的版本）：托管宿主凭退出码分辨这两种、给用户不同的说明，不读标准输出或标准错误的文字。

- 重启：托管宿主能在退出码 77 之后重新拉起时，以 `--restart-supervised` 启动；重新拉起时用同样的参数与上一次实际监听的两个端口，另加一次性的 `--restarted`。不带 `--restart-supervised` 的服务端不接受重启请求（见“重启请求”）。

托管入口的标准输出与标准错误内容不是接口。

**重启请求：** 服务端经宿主能力 `serverRestartKey` 接受重启请求，插件管理的“立即重启”经它（[`runtime.plugin-install`](plugin-install.md) 输出 12）。

1. 不带 `--restart-supervised`、或以安全模式运行（重启后仍是安全模式，待生效的变化不会生效）时，请求以 `restart-unavailable` 被拒，原因分别是 `not-supervised`、`safe-mode`。
2. 请求不带 `force` 且有在跑的工作时，以 `work-running` 被拒，详情是与 `GET /api/runtime/work` 同一份汇总（服务端自己的与各项目子进程的，取不到的项目也列出）；带 `force` 不查。查过之后到停止封闭接纳之前新起的工作照样被停止打断（已知限制）。
3. 通过后服务端写重启标记 `<状态根>/run/restart.json`（`{runId, writtenAt}`，加锁替换），先应答请求，再以停止来源 `restart` 进入停止序列。标记写不进去时记一条诊断，照常重启，窗口退回手动刷新。
4. 每次启动生成一个运行标识 `runId`，经浏览器引导交给窗口（[`runtime.browser-host`](browser-host.md)）。服务端认领成功之后读重启标记、读完即删（认领不到的进程不碰它）；带 `--restarted` 时把标记里的 `runId` 作为 `restartedFrom` 交给窗口，否则为空。标记不按时间判断新旧，`writtenAt` 只用于诊断。
5. 认领套接字上也能请求重启：请求 `{"type":"restart"}` 等同带 `force` 的重启请求，应答在第 3 条“先应答”的位置发出：通过回 `{ok: true}`，被拒回 `{ok: false, code: "restart-unavailable", reason}`；认领之后、服务端装配好之前收到时 `reason` 是 `not-ready`。认领套接字只有同一用户连得上，所以不另做来源检查；命令行的 `nbook restart`（[`runtime.cli`](cli.md) 输出 15）经它。

**停止请求：** 服务端经宿主能力 `serverInstanceKey` 与认领套接字上的 `{"type":"stop","force"?:boolean,"runId"?:string}` 接受合作式有序停止请求；命令行的 `nbook stop`（[`runtime.cli`](cli.md) 输出 30）、桌面壳的异版本自救与外部实例接管（[`runtime.desktop-shell`](desktop-shell.md) 输出 4、42）以及设置页停止本机实例（[`agent.mcp-server`](../agent/mcp-server.md) 输出 13）均经它，不直接向外部读取的数字进程号发信号：

1. 认领之后、服务端装配好之前收到时，回 `{ok: false, code: "not-ready"}`。
2. 请求带了 `runId` 且与本进程的 `runId` 不同时，回 `{ok: false, code: "instance-changed", currentRunId}`，不停止本进程。
3. 请求不带 `force` 且有在跑的工作（与 `GET /api/runtime/work` 同一份服务端加活跃项目子进程的汇总）时，回 `{ok: false, code: "work-running", work}`，不停止；带 `force` 不查。不带 `force` 时可能经进程间链路汇总项目子进程的工作（上限 5 秒），客户端等待应答的时限不低于 10 秒。
4. 通过后同步登记停止来源并先回 `{ok: true, pid, runId}`，再按停止序列有序停止并以退出码 `0` 结束（若此时进程已在重启请求的排空阶段，后到的停止来源按“停止序列”第 6 步把退出码从 `77` 改为 `0`，`nbook start` 的托管父进程随之结束而不再重拉）。

**本机实例发现：** 同一操作系统用户可能在不同状态根下同时运行多个实例（例如缺省状态根的桌面版、自定义 `--state-root` 的命令行实例、便携版或开发服务）。每个服务端在对外 `ready` 完成前于同用户的活跃实例发现目录（缺省为 [`runtime.cli`](cli.md) 平台缺省状态根下的 `instances/<runId>.json`，可由 `NBOOK_INSTANCES_DIR` 覆盖，文件权限 `0o600`）原子写入一条发现线索 `{schema: 1, runId, stateRoot, pid, supervisorPid, version, kind, runForm, startedAt, url, rpcUrl}`（其中 `startedAt` 与 `hello` 及总览一致，取就绪时刻的毫秒时间戳），停止排空期间保持保留（`hello` 报告 `stopping`），直至停止完成放下认领时才幂等删除；发现目录不可写时只记诊断，不影响服务端运行。发现文件只作“去哪些状态根问 `hello`”的线索，从不当作存活真相：读取方逐个对线索里的状态根发认领套接字的 `hello` 实时验活；仅当确证套接字已无人监听（`state: "none"`）或该状态根上已换成别的 `runId` 时读取方才静默删除过期文件，探测无应答或遇到临时文件系统异常时保留线索文件不误删。

**停止的通知：** 宿主能力 `serverStoppingKey`（服务端位置）：`onStopping(listener) → release`。停止序列第 1 步封闭接纳的同一个同步段里，每个登记的监听者调用一次；停止已经开始之后才登记的立即调用。给会长时间占着在途请求的插件用（例如等用户批准的外部调用）：据此提前结束等待，不拖满排空的上限。监听者抛错记诊断，不影响别的监听者与停止。入口停止时它的登记随之撤下。

**在跑的工作：** 停止服务端会中断一些还在进行的工作（Agent 的运行、后台命令、插件的后台任务）。关掉桌面版最后一个窗口之前要能问出它们（[`runtime.browser-host`](browser-host.md) 输出 10）：

- 宿主能力 `runningWorkKey`（服务端位置）：`register(reporter) → release`。登记方是插件的服务端入口；`reporter()` 同步交回此刻在跑、停止服务端会中断的工作，每项 `{text}`（文字值，[`ui/i18n`](../ui/i18n.md)；字符串原样显示，要随界面语言变就交文字引用），没有时交空列表。入口停止时它的登记随之撤下。
- 项目子进程里同样有这个宿主能力（项目位置），项目入口的长任务（例如用户发起的检查）也登记。
- 宿主接口 `GET /api/runtime/work`（与 `/health` 同属宿主自有接口）：运行实例可用后，依次调用服务端的全部登记方，再经进程间链路向每个运行中的项目实例取它的登记，回 `{items: [{plugin, project, text}], failed: [{plugin, project}]}`（服务端的项 `project` 为 null）；登记方抛错、项目实例 5 秒内取不到时，这个插件或项目进 `failed`（项目取不到时 `plugin` 为 null）、写一条诊断，不影响别的。不为取工作唤醒已经停下或正在宽限期里停止的项目。就绪前等待、停止开始后 503，同其它请求。

**项目子进程**：

- 服务端用自己的 Bun 可执行文件运行项目宿主入口：生产是打包产物中与服务端入口同目录的 `project.js`（同一次构建产出），开发模式是项目宿主的开发入口。子进程从环境变量得到项目 id、短名、代次、项目目录与状态根，经 Bun 进程间通信连到路由（[远程服务与 RPC 协议](plugin-channel.md) 的“进程间链路”）。
- 子进程的标准输出与标准错误逐行转发到服务端的同名输出，每行加前缀 `[project <短名>#<代次>]`；子进程的诊断写各自的日志位置 `<状态根>/logs/projects/<短名>/`。
- 起子进程之前核对项目宿主入口与服务端启动时相同（大小与修改时间）：服务端运行期间入口文件被更换（全局包原地升级）时不起子进程，打开作品得到 `project-unavailable`，说明要重启服务。
- 启动结果有截止 `NBOOK_PROJECT_START_MS`：到时强制结束子进程；启动中退出、报告启动失败（先请求停止并等它退出，到停止截止强制结束）都按创建失败收口，写诊断，子进程不残留。项目的创建失败、崩溃只影响那个项目，不使服务端停止，也不改变服务端的退出码。

**开发模式：**

- 一条命令 `bun run dev` 同时启动页面服务（Vite，前端热更新）与后端子进程。页面在 `NBOOK_DEV_PORT`（缺省 4217），后端的 RPC 端口为 `NBOOK_DEV_RPC_PORT`（缺省 4218），后端 HTTP 在 `NBOOK_DEV_BACKEND_PORT`（缺省 4219，页面服务把 `/api` 代理到它；0 表示启动时取一个空闲端口），都只监听 `127.0.0.1`。三个都取缺省时作为一组顺延：任一被占用就一起加 100 再试，至多 10 组（与正式运行的规则相同），所以与正式运行的服务端可以同时跑；显式给出任何一个就不顺延：页面端口被占用时以 1 退出、不启动后端，后端或 RPC 端口被占用时后端启动失败、等待下一次文件变化。端口在整个开发会话中固定，后端重启前后 RPC 端口与代理目标都不变。监督进程把 RPC 端口与页面服务在三个回环别名上的来源（`NBOOK_ALLOWED_ORIGINS`）传给后端；页面经引导接口得知 RPC 端口后直连后端，不经页面服务代理 WebSocket，后端每次重启对已打开的页面都是服务端重启。未设置 `NBOOK_STATE_ROOT` 时状态根是 `packages/neuro-book/.dev-state/`（git 忽略，每个 worktree 一份）。
- 页面服务把 `/api` 代理到后端，代理前先过一道门：后端启动或重启中时请求等它就绪；后端启动失败或已退出时直接返回 503 `backend-unavailable`，浏览器显示连接失败页；会话结束中返回 503 `stopping`。
- 后端子进程跑开发入口 `src/server/development-main.ts`：与产品入口相同，另在产品清单之外加载开发清单（`src/development-manifest.ts`，目前是 Component Lab，见 [`ui.component-lab`](../ui/component-lab.md)），引导接口随之列出它们；生产构建只打包产品入口。项目子进程同样跑项目宿主的开发入口；后端重启时按停止序列先停它打开的项目子进程。
- 监督进程以 `--stop-stdin` 启动后端子进程，就绪以 `GET /api/runtime/health` 返回 200 为准（`Listening on` 只说明端口已监听）。后端文件（本包 `src/` 与后端用到的 workspace 包源码中的 `.ts`、`.json`；不含前端 `web/` 与 `ui/`、测试、`testing/` 与监督进程自身 `server/dev/`；后端用到的 workspace 包取包的 `dependencies`，只进前端构建的包放在 `devDependencies`）变化时，去抖 100 ms 后经停止通道按停止序列有序停止旧进程，等它退出后再启动新进程；同一时刻只有一个后端进程持有进程级资源。重启中的新改动不追加重启。新进程启动失败或运行中退出时，监督进程报告原因并等待下一次文件变化，不循环重启。后端以 `--restart-supervised` 启动；运行中以 77 退出时监督进程立即起新后端并带 `--restarted`，文件变化触发的重启不带；重启中旧后端以 77 退出与以 0 退出同样处理。
- 监督进程收到第一个 SIGTERM、SIGINT 时，停止监视，先有序停止后端子进程，再停止页面服务后退出：后端以 0（或 77）退出时会话以 0 结束，否则以 1；等待改动时最近一个后端已经失败，同样以 1 结束。第二个信号不再等排空，直接结束后端，以 1 结束。终端 Ctrl+C 同时发给后端的 SIGINT 与停止通道汇合为同一次停止。页面端口被占用时以 1 退出，不启动后端。
- 插件热插拔（[`runtime.plugin-hot-plug`](plugin-hot-plug.md)）实现后，改为只重载变化的插件。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 未启动 | 进程启动，状态根已被别的实例认领（有应答或没有应答） | 以 1 退出，不建立运行实例、不动状态根 |
| 未启动 | 进程启动，认领到状态根 | 启动中；端口监听后请求等待 |
| 未启动 | 认领到状态根后，状态迁移失败、账本读不懂（78）或账本里有不认识的迁移（79） | 放下认领，以 78 或 79 退出，不建立运行实例 |
| 启动中 | 全部启动门禁通过 | 可用；等待中的请求开始处理 |
| 启动中 | 启动必需插件失败或受阻 | 停止中，结束时退出码 1 |
| 启动中、可用 | 任一停止来源 | 停止中（封闭接纳 → HTTP 与 RPC 排空 → 停止项目子进程 → 依赖逆序关闭 → 关闭 RPC 链路与监听） |
| 停止中 | 再次收到停止来源 | 不重复执行；按上表更新退出码 |
| 停止中 | 全部关闭完成 | 退出（0 或原因对应的退出码） |
| 停止中 | 某步失败或超时 | 继续其余步骤，结束时退出码 1（或 75、76、77） |
| 停止中（来源为重启请求） | 再收到别的停止来源 | 不重复执行；结束时退出码按没有重启请求时的规则算，托管者不再拉起 |

开发模式重启：旧后端进程停止中 → 旧进程退出 → 新后端进程启动中。

## 副作用与数据

- 宿主挂接的进程信号、未处理异常监听与停止通道归宿主，停止结算后移除。
- 启动失败与停止未完成写入诊断日志与标准错误；不删除任何用户数据。
- HTTP 监听归 `nbook.http` 的激活作用域，入口关闭时断开剩余连接。RPC 监听与路由归宿主，插件全部关闭后断开剩余连接。
- 项目子进程归宿主的项目管理器，随宽限期满、崩溃或服务端停止结束；服务端不结束自己没有创建的进程。项目登记表与项目身份文件见 [`runtime.projects`](projects.md)。

## 失败与恢复

- 启动参数无效：写出致命诊断，以 1 退出，不建立运行实例。
- 状态根已被认领：`runtime.state-root.busy`；状态根不可写：`runtime.state-root.unwritable`；认领的其它失败（认领锁一直等不到、监听失败）：`runtime.state-root.claim-failed`。都以 1 退出，不建立运行实例。
- 状态迁移没有完成或状态根已被更新的版本整理过：写出致命诊断（`runtime.state-migration.failed`、`.ledger-unreadable`、`.newer`），放下认领，以 78 或 79 退出，不建立运行实例，不动 `plugins/` 登记表；修好数据或装回更高的版本后再启动（[`runtime/state-migrations.md`](state-migrations.md)）。
- 启动失败（含端口已被占用）：有序停止、以 1 退出。RPC 端口监听失败发生在运行实例建立之前，写出致命诊断后直接以 1 退出。
- 排空超时（HTTP 或 RPC）：继续关闭其余插件，退出码 1。
- 某个插件关闭抛错：记录错误，继续关闭其余插件，退出码 1。
- 租约失效：立即进入停止并拒绝新请求，退出码 75；已取得排他资源在依赖仍被使用时不提前释放。
- 开发模式新后端进程启动失败：监督进程报告原因，下一次文件变化时重试；不强行抢占资源。
- 项目子进程停止超时：强制结束并记为外部终止，继续其余步骤，退出码 1。服务端被强制结束时，项目子进程发现进程间链路断开后自行按停止序列退出。
- 强制结束（`SIGKILL`、断电）：不保证任何关闭步骤执行；下次启动按持久化数据与领域合同恢复。

## 边界与兼容

- **owner**：application-runtime（宿主适配器）；内核合同沿用 [`runtime.application`](application.md)、[`runtime.lifecycle`](lifecycle.md)。
- **兼容**：退出码 0、1、75、76 的含义保持不变。新增 78、79，只在启动序列之前出现，含义见 [`runtime/state-migrations.md`](state-migrations.md)。新增 77：服务端为重启而退出，只在带 `--restart-supervised` 时出现，托管者以外的进程看到它按非 0 处理。v2 去掉了旧应用的 `.output/server/index.mjs` 入口、`PRODUCT_SHUTDOWN_PATH` 控制请求与产品启动包装进程；它们服务的 Manager 与桌面版已在 v2 分支删除。
- **实例应答**：`hello` 的应答是给 `nbook` 命令行与桌面壳（[`runtime.desktop-shell`](desktop-shell.md)）的接口，`schema` 变了就加新版本号；以后的停止、查询等请求加在同一个协议上。
- **鉴权**：鉴权是可选的内置插件，向 `nbook.http` 贡献请求守卫；未加载时宿主只监听回环地址。
- **开发模式问题** 对应 [#244](https://github.com/notnotype/neuro-book/issues/244)。
- **已知限制**：租约失效（场景 5）随 Session Store 插件实现，退出码 76 随看门狗实现；Windows 上只手工跑过打包产物的 smoke（Bun 1.4.4：命名管道的认领、标准输入停止与项目子进程正常，Windows 没有 SIGTERM），没有进 CI，开发模式（Ctrl+C 与文件监视）未实测；POSIX 信号路径由 Linux 上的真实子进程测试覆盖；HTTP 端口的请求体上限是 Bun 的缺省 128 MiB（nb-host 没有改它，超出得到没有 `{code, detail}` 的空体 413），转交请求时把整个请求体读进内存，所以几十 MiB 以上的上传要先把转交改成流式，并按这个上限定大小（本机实测：100 MiB 的请求体能过，200 MiB 被拒）；RPC 链路不做发送背压，大量事件推送时未发出的消息在内存里堆积（本机回环下风险低）；鉴权上线前，不带 `Origin` 的本机进程都能连 RPC 端口，与未加载鉴权时的 HTTP 端口同等信任；有人手工删掉运行中实例的套接字文件时，下一次启动会认领成功，与它并存。外部调用合同 `nbook.agent/external`（[`agent.external`](../agent/external.md)）同样对本机进程开放：不带 `Origin` 的本机进程能经 RPC 端口调用其中开放的工具，防护随鉴权插件，本合同不另设认证。

## 验收与 Smoke

1. **同一模块图。** 生产打包产物中宿主入口与请求处理取得的是同一份后端模块实例。
2. **启动失败退出。** Given 启动必需插件激活失败或端口已被占用；Then 进程写出致命诊断后以 1 退出，不存活为只返回 503 的服务。
3. **有序停止。** Given 一个进行中的长请求；When 发送 SIGTERM；Then 新请求得到 503、长请求完成、插件按依赖逆序关闭，进程以 0 退出。
4. **停止通道不绕过排空。** 经标准输入 `stop` 停止时，行为与场景 3 相同；标准输入结束时同样有序停止。
5. **租约失效。** 模拟租约失效：进程停止并以 75 退出；随后又发生关闭失败，仍以 75 退出。
6. **排空超时。** 在途请求超过 20 秒：继续关闭其余插件，以 1 退出。
7. **开发重启。** 修改后端文件：旧后端进程有序停止后新进程启动，没有两个进程同时监听；新进程启动失败时监督进程不循环重启。
8. **开发停止。** 对开发监督进程发送 SIGTERM：后端子进程有序停止后监督进程退出。
9. **关闭步骤隔离。** 注入一个插件关闭时抛错：其余插件仍被关闭，退出码 1。
10. **未处理异常。** 插件代码抛出未捕获异常：写出致命诊断，有序停止，以 1 退出。
11. **参数校验。** 缺少状态根或监听地址不是回环地址：以 1 退出，不监听。`NBOOK_RPC_PORT` 不是端口号、`NBOOK_ALLOWED_ORIGINS` 含非回环或非 `http` 的来源：同样以 1 退出。
12. **RPC 端口。** 启动后标准输出有 `RPC listening on`；就绪前的升级等待，启动失败时得到 503；带不允许 `Origin` 的升级得到 403，HTTP 端口的三个回环来源与 `NBOOK_ALLOWED_ORIGINS` 列出的来源放行；显式给出的 RPC 端口被占用时以 1 退出；两个端口都取缺省、其中一个被占用时成对顺延 100 后正常启动，并记 `server.ports.shifted`。
13. **RPC 停止。** Given 一个客户端正在等待服务端插件的远程请求；When 任一停止来源请求停止；Then 新升级得到 503、该请求完成后插件才关闭，RPC 排空超过 20 秒时以 1 退出；停止后 RPC 端口不再接受连接。
14. **项目子进程的停止顺序**。Given 一个打开的项目与绑定它的窗口；When 发送 SIGTERM；Then 新握手与新的打开项目被拒，项目子进程先于服务端插件退出，进程以 0 退出。
15. **项目子进程停止超时**。Given 一个不响应停止请求的项目子进程；When 服务端停止；Then 到 `NBOOK_PROJECT_STOP_MS` 时它被强制结束并记为外部终止，其余步骤照常，进程以 1 退出。
16. **项目参数与输出**。`NBOOK_PROJECT_GRACE_MS`、`NBOOK_PROJECT_START_MS`、`NBOOK_PROJECT_STOP_MS` 不是合法毫秒数时以 1 退出；项目子进程的输出带 `[project <短名>#<代次>]` 前缀出现在服务端输出里。
17. **HTTP 来源核对。** `Host: evil.example:<端口>` 的请求得到 421；带 `Origin: null` 或 `Origin: http://evil.example` 的 `POST` 得到 403；页面自己的写请求、不带 `Origin` 的本机写请求与任意来源的 `GET` 照常。
18. **一个状态根一个实例。** Given 一个运行中的服务端；When 同一状态根再起一个（产品入口或测试入口）；Then 后者以 1 退出、致命诊断带前者的地址，前者照常服务；前者停止后同一状态根可以再起。前者被 `SIGSTOP` 暂停时后来者报没有应答、不接管；前者被 `SIGKILL` 后立即可以重新认领；几个进程同时认领恰好一个成功。
19. **关终端。** 对运行中的服务端发 `SIGHUP`：与场景 3 相同的有序停止，以 0 退出。
20. **项目宿主入口被更换。** 服务端运行期间换掉项目宿主入口：之后打开作品得到 `project-unavailable`，提示重启服务。
21. **路由抛错。** Hono 写的路由同步或异步抛错：响应是 JSON 的 `internal-error`，诊断有 `http.request.failed`；`HTTPException` 保持自己的状态码；客户端上传到一半断开：诊断是 `http.request.aborted`，不是错误。
22. **状态迁移失败或被更新版本整理过。** Given 状态根上账本里有本版本不认识的迁移，或一条迁移失败；When 起服务端；Then 进程以 79 或 78 退出，标准错误有对应的致命诊断，认领已放下（立即可以再起一个）、没有监听端口、`plugins/` 登记表没有被写；迁移期间标准输入上的 `stop` 不会让进程在迁移中途退出，迁移做完、服务端挂上停止通道时读到 `stop`，有序停止并以 0 退出，不进入就绪（[`runtime/state-migrations.md`](state-migrations.md) 验收 3、4、6）。
23. **重启请求。** Given 带 `--restart-supervised` 运行、有一个在途的长请求；When 经 `serverRestartKey` 请求重启；Then 请求先得到成功应答，服务端按停止序列有序停止、长请求完成，进程以 77 退出，状态根里有重启标记；不带 `--restart-supervised` 或以安全模式运行时请求以 `restart-unavailable` 被拒、服务端照常；有在跑的工作（含项目子进程里的）且不带 `force` 时以 `work-running` 被拒。
24. **重启后又要停。** 重启请求触发的停止还在排空时发 SIGINT（或标准输入 `stop`）：进程以 0 退出；排空中注入一个插件关闭失败而没有别的来源：仍以 77 退出。以 `--restarted` 再起时引导交出的 `restartedFrom` 等于上一个进程的 `runId`、标记已被删掉；不带 `--restarted` 起时 `restartedFrom` 为空，标记同样被删掉。
25. **停止请求与本机实例发现。** 经认领套接字发 `{"type":"stop"}`：有在跑的工作且不带 `force` 时回 `work-running` 且服务端照常服务；`runId` 与当前实例不符时回 `instance-changed` 且不停止；通过或带 `force` 时回 `{ok: true, pid, runId}`，按停止序列排空并以 0 退出。两个不同状态根的服务端同时就绪时，实例发现表经 `hello` 验活列出两者；其中一个被 `SIGKILL` 强行结束后，读取发现表自动清掉残留文件且只返回仍存活的实例。

Smoke：`bun run release:smoke`（仓库根）在 `bun add -g` 装好的应用包与组装出的桌面载荷里各以托管方式运行一次 `server/main.js`（托管宿主）；生产打包产物在 Bun 下用临时状态根运行场景 1、2、4、11、18，以及一次 RPC 握手（场景 12 的来源核对）和一次打开项目（登记临时目录、经 RPC 绑定、项目子进程报告身份）；开发模式运行场景 7、8，并核对页面直连 RPC 端口、后端重启后页面显示服务端已重启。

## 实现合同

- **实现 owner 与入口**：application-runtime。进程入口 `packages/neuro-book/src/server/main.ts`（产品清单）与 `development-main.ts`（另加开发清单），两者只差清单，启动与退出都在 `src/server/process.ts`（`runServerProcess(manifest, {kind?, config?, claim?, projectEntry?, devTask?, onListening?})`：认领、状态迁移、插件准备三步由 `src/server/state-startup.ts` 的 `claimMigratePrepare` 依次做，产品入口与测试入口 `testing/fixture-entry.ts` 共用；没给 `claim` 时自己认领，认领不到写致命诊断以 1 退出，`reportClaimFailure` 写这几种诊断，它与 `claimReport` 随认领一起在 `state-startup.ts`；迁移没放行以 78 或 79 退出，见 [`runtime/state-migrations`](state-migrations.md)；`startServer` 的选项里 `migrated` 令牌必填，由 `src/server/state-migrations/` 的运行器放行后才有）；实例认领在 `@notnotype/nb-host/server`（`defineClaimProfile({socketPrefix, socketName?, messageLimit?, version, fields})` 建认领档案：`socketName` 缺省 `server`，决定状态根里的套接字文件与认领锁的名字，同一状态根上名字不同的认领互不干扰（桌面壳的单实例锁用 `desktop`，见 [`runtime/desktop-shell`](desktop-shell.md)）；`messageLimit` 是一行请求与一行应答的字节上限，缺省 1 MiB、至少 1024；`claimStateRoot({stateRoot, kind, profile, report, requests?, unknownReply?})` 返回 `{ok: true, claim}` 或 `running`、`unresponsive`、`unwritable`、`failed`，`requests` 登记 `hello` 之外的请求类型，处理器同步交回应答、副作用在同一个同步段里做完，抛错时记诊断并不回应答直接断开，不认识的类型回 `unknownReply`（缺省 `{error: "unknown-request"}`）；连上之后 `HELLO_TIMEOUT_MS`（3 秒）内收不完一行请求或首行超过上限即断开，截止按绝对时间、收到数据不重置；`StateRootClaim` 的 `publish`、`stopping`、`release`，`publish` 核对应用字段合档案，`ready` 的 `rpcUrl` 可为 null（没有 RPC 端口的认领者，例如桌面壳）；`queryInstance(stateRoot, profile)` 问实例、不建目录；`sendRequest(stateRoot, profile, request)` 发一个登记过的请求、等一行应答，结果是 `none`、`answered` 或 `unresponsive`；`instanceAddress(stateRoot, socketPrefix, socketName?)`），NeuroBook 的认领档案（套接字名前缀 `nbook`、应答里的 `plugins`）与 `claimNeuroBook`、`queryNeuroBook` 在 `src/server/instance.ts`；启动参数 `src/server/config.ts`（`readServerConfig(argv, env, cwd)`，失败抛带 `code` 的 `ServerConfigError`；回环与来源的校验调 nb-host 的 `assertLoopbackHost`、`parseAllowedOrigins`）；宿主适配器在 `@notnotype/nb-host/server`（`startServerHost(options)`，平台档案 `platform` 必填、放在清单之后，返回 `ServerHost`：`requestStop(source)`、`stopSource`、`stopped`、`beforeStopError`、`detached`；选项含 `signals`、`process`、`stopInput`、`beforeStop`、`onFatal`、`emergency`）；装配 `src/server/start.ts`（`startServer({config, claim, manifest?, plugins?, process?, signals?, stopInput?, clock?, onListening?, onRpcListening?, writeFatal?, devTask?})`，`manifest` 缺省为产品清单；`devTask` 是运行实例可用后在后台做的开发任务（开发服务的样例作品，`src/server/dev/sample.ts`），只由开发入口传，生产入口不传；返回 `RunningServer`：`ready`、`stopped`（含退出码）、`url`、`rpcUrl`、`requestStop(source)`）只做装配：把产品名、平台档案、插件表、能力表、宿主接口与项目管理器、开发任务两个扩展交给 `@notnotype/nb-host/server` 的 `startHostServer`。启动与停止的先后、RPC 监听与端口顺延、诊断与 HTTP 两个宿主插件的建立与入口核对、排空、退出码（停止结束后由启动结果、未处理异常与停止中的失败一次算出）都在 `startHostServer`；RPC 端口监听失败或插件装配失败时写出致命诊断后抛 `ServerAssemblyError`，认领字段发布不了时按启动失败处理。内核 RPC 端口在 nb-host（`startRpcListener`，升级的门与来源核对见下），两端共用的套接字链路是 `@notnotype/nb-host/socket`（`createSocketLink(socket)`、`RPC_PATH`、`RPC_MAX_MESSAGE_BYTES`）；允许来源的计算 `loopbackOrigins(pageUrl)` 在 `@notnotype/nb-host/server`；后端插件装配 `src/server/plugins.ts`（普通插件的定义表 `serverPluginDefinitions`；诊断与 HTTP 两个宿主插件由 nb-host 建好、经装配上下文交来（[ADR 0026](../../adr/0026-plugin-definitions-as-constants.md)、[ADR 0045](../../adr/0045-shared-host-packages-for-second-app.md)）；`manifestServerPlugins(context)` 按本进程清单逐个经 `serverPlugin(id, context)` 取定义，清单有后端入口而定义表与宿主插件都没有时失败；宿主能力 `stateRootKey` 在 `src/shared/host.ts`；向 HTTP 插件传入按同一清单列出插件的引导接口与 `NBOOK_WEB_ROOT`）。项目：项目管理器 `src/server/projects/manager.ts`（`createProjectManager(options)` 返回 `ProjectManager`：`list`、`acquire(引用, 持有者, {generation?})`、`holds`、`running`、`stopAdmission`、`shutdownProblems`、路由回调 `bind`、`access`，宿主能力的 `provision`），身份与目录校验 `identity.ts`，登记表 `registry.ts`（`createProjectRegistry`），IPC 信封与链路 `ipc.ts`；`startServer` 的选项 `projectEntry`（缺省为产品入口：打包产物里与 `main.js` 同目录的 `project.js`，源码里是 `src/project/main.ts`）、`projectEnv`、`projectOutput`、`projectClock`，`RunningServer.projects`；项目宿主在 `src/project/`（`main.ts` 与 `development-main.ts` 两个入口只差清单，`process.ts` 的 `runProjectProcess`，`start.ts` 的 `startProject`，启动参数 `config.ts`，本地能力 `currentProjectKey`（键在 `src/shared/projects.ts`），按清单装配 `plugins.ts`（普通插件的定义表；诊断出口用 nb-host 的 `createServerDiagnosticsPlugin`，位置 `project`））；后端适配器 `startServerHost` 多了 `location` 选项，服务端与项目子进程共用。HTTP 的准入与排空、分发与 `http.routes` 接收、页面资源（`openStaticFiles(root)`）与插件定义在 nb-host 的 `http/`（`createHttpPlugin` 由 `startHostServer` 建，应用给插件 id、`hostRoutes` 与 `staticRoot`），贡献点合同在 `@notnotype/nb-host/http/contracts`；应用的 `src/plugins/http/plugin.ts` 只是描述（id `nbook.http`）。开发模式在 `src/server/dev/`：`main.ts`（入口）、`run.ts`（`runDev(...)`：会话与信号）、`supervisor.ts`（`createDevSupervisor({launch, clock, onEvent, debounceMs?})`：后端状态 `starting | running | restarting | waiting | stopping | stopped` 与代理前的门 `admit()`）、`backend-process.ts`（`spawnBackend`）、`frontend.ts`（Vite 中间件模式与自有 HTTP 服务）、`watch.ts`（监视根与后端文件判定）、`config.ts`。在跑的工作：宿主能力 `runningWorkKey`（类型 `RunningWork`，报告方交回 `RunningWorkItem[]`）在 `src/shared/host.ts`，宿主接口 `GET /api/runtime/work` 的路径常量 `RUNNING_WORK_PATH` 与应答的 schema 在 `src/shared/running-work.ts`，服务端一侧的登记与汇总在 `src/server/running-work.ts`，向项目子进程取工作在项目管理器的 `work()`（`src/server/projects/manager.ts`），项目宿主一侧的登记在 `src/project/start.ts`；Agent 与任务插件在各自的服务端入口登记（`src/plugins/agent/backend/running-work.ts`、`src/plugins/tasks/backend/plugin.ts`）。重启请求：nb-host 的停止来源 `RESTART_STOP_SOURCE`、退出码 `RESTART_EXIT_CODE`（`src/server/start.ts`，来源规则读 `ServerHost.laterStopSource`，`src/server/host.ts`）；应用的宿主能力 `serverRestartKey`（类型在 `src/shared/host.ts`，在 `src/server/start.ts` 装配：只有那里同时拿得到服务端与各项目子进程的在跑工作，汇总用 `running-work.ts` 的 `mergeRunningWork`）；启动参数 `--restart-supervised`、`--restarted` 在 `src/server/config.ts`；重启标记 `src/server/restart-marker.ts`（`writeRestartMarker`、`takeRestartMarker`）；`runId`、`restartedFrom` 经 `src/server/browser-bootstrap.ts` 交出；`process.ts` 在 77 时不调 `onStopped`；开发监督的 `launch(reason)` 在 `src/server/dev/supervisor.ts`，`backend-process.ts` 按起因加参数。停止请求与实例发现：宿主能力 `serverInstanceKey`（类型 `ServerInstanceHost` 在 `src/shared/host.ts`，运行形态 `InstanceRunFormSchema` 在 `src/shared/run-form.ts`）在 `src/server/start.ts` 装配；认领套接字上的 `stop` 请求处理器在认领时登记、装配后由 `src/server/instance.ts` 的 `bindStopRequest` 接到有序停止，调用方经 `requestNeuroBookStop` 发送（`nb-host` 的 `claimStateRoot` 支持异步请求处理器与可配的 `sendRequest` 超时）；跨状态根的实例发现登记与 `hello` 验活清理在 `src/server/instance-registry.ts`（`registerActiveInstance`、`discoverLocalInstances`、`resolveInstancesDirectory`）。
- **关键不变量**：
  - 一个进程只有一个产品运行实例；进程信号、未处理异常监听与停止通道只由宿主挂接一次，停止结算后移除。
  - `startServer` 必须收已认领的状态根：任何宿主（产品、开发、测试入口、以后的桌面壳）不先认领就起不了服务端。它在可用时 `publish`、停止开始时 `stopping`、停止结算后与装配失败时 `release`。进程内的测试经 `src/server/testing/claimed-server.ts` 真实认领自己的临时状态根。认领先于 `prepareInstalledPlugins`。
  - 启动失败之外的停止来源经 `ServerHost.requestStop` 汇合，只执行一次；进程级未处理异常先交 `onFatal` 记录，再由宿主以 `fatal:<kind>` 请求停止。`beforeStop`（HTTP 排空）先于内核停止，失败仍继续关闭并记入 `beforeStopError`。启动失败由内核自行关闭，宿主随之结算并移除监听。退出码按 75 > 1 > 0 取值，退出码在启动结果确定后才结算。
  - `nbook.http` 只依赖 `runtime.diagnostics`；就绪前请求等待，启动失败与排空期间返回 503，事件流经 `registerEventStream` 登记后不计入等待、排空开始即关闭。插件处理器每次请求经 `implementation()` 取得，入口停止后不再被调用。
  - RPC 监听先于插件装配（引导接口要告诉浏览器实际端口），运行实例之前只建了远程节点与路由，没有要关闭的插件资源。升级先过 HTTP 准入的门（与页面资源同一道门：就绪前等待，启动失败与排空开始后 503），再核对 `Origin`：顺序不能反，HTTP 端口为 0 时允许的来源要等 `nbook.http` 监听后才知道。
  - `beforeStop` 并行执行 HTTP 排空与 RPC 排空（路由先停止接纳再排空，两者各有 20 秒上限、用同一个注入时钟），任一未完成都记为停止步骤失败；内核关闭全部插件之后才关闭路由链路与 RPC 监听，启动失败时同样关闭。
  - 在跑的工作：报告方抛错、交回的不是工作项列表或读取时抛错，只让那个插件进 `failed`（写一条诊断），别的插件照常列出；入口停止或激活失败时，它登记的报告方随之撤下，运行实例停止后不再有任何登记；停止开始后宿主接口回 503（`src/server/running-work.test.ts`）。向项目子进程取工作是只读的，不取租约、不续宽限，也不为取工作启动进程：启动中的项目直接记进 `failed`，子进程 5 秒内不应答的项目进 `failed`、超时后才到的应答丢弃（`src/server/projects/manager.test.ts`）。
  - 测试插件只经 `startServer({plugins})` 注入，产品清单与产品代码不含测试分支。
  - HTTP 的 `Host` 与写请求 `Origin` 核对在 nb-host 分发层的入口，先于准入的门与路由匹配；允许的来源与 RPC 端口同一份（`loopbackOrigins`），由 `startHostServer` 经 HTTP 插件的 `allowOrigin` 交给分发（nb-host `http/dispatch.test.ts`、`server/start.test.ts`）。回环与来源由 nb-host 在任何监听之前再核一次（端口试探与 RPC 监听也各自核对），应用换不掉来源判定、准入与排空。
  - 项目：停止的同步段里先关项目管理器的接纳，再开始两路排空；项目管理器建在服务端运行实例上（子实例的停止阶段在内核关闭插件之前停完项目子进程），宿主能力 `projectsKey` 等项目管理器建好再交出（内核在建立运行实例的同步段里就开始启动激活）。项目子进程先把链路交给路由（带 `expect`）再起进程；没有被要求停止时 IPC 断开或进程结束即报告这一代结束，退出码等进程真正结束后写诊断；停止中被强制结束或以非 0 退出的子进程计入停止问题，退出码 1。项目子进程只认 SIGTERM，终端的 Ctrl+C 与关闭终端的 SIGHUP 不让它自行退出；它的日志位置是 `<状态根>/logs/projects/<短名>/`。
- **合同测试**：实例认领 nb-host `src/server/claim.test.ts`（真实子进程：第二个认领者看到第一个、暂停不接管、`SIGKILL` 后重新认领、同时认领只有一个；同进程：应答的各字段与状态、同一状态根上服务端认领与桌面锁互不干扰、开发会话不给页面地址、长路径改用运行时目录、不存在与不可写的状态根、上限整 65536 字节收下而多 1 字节断开、多字节字符按字节计、慢速滴流到 3 秒绝对截止断开、登记的请求与不认识的请求的应答）；项目`src/server/server-projects.test.ts`（同进程：绑定与共用代次、项目宿主入口被更换、宽限期内重连与期满后 `project-gone`、崩溃、宽限期中不唤醒、停止开始后打开被拒与绑定中的租约释放；真实子进程：场景 14 的收口顺序与场景 15 的强制结束）、`src/server/projects/manager.test.ts`（真实项目子进程：打开、关闭与崩溃、启动与停止的收口、父实例停止；取在跑的工作：项目的登记带项目 id、宽限期里照样问到而不续宽限、启动中的项目进 `failed`、5 秒不应答与迟到的应答）、`src/server/running-work.test.ts`（宿主接口 `GET /api/runtime/work`：登记顺序与归属、报告方出错、停止后 503、入口激活失败与停止时撤下登记、项目登记合进同一份应答）、`src/plugins/agent/running-work.test.ts`（Agent 插件报告的会话、后台会话、后台命令与子代理）、`projects-capability.test.ts`、`registry.test.ts`，`config.test.ts` 的项目时限；`src/server/server.test.ts`（真实子进程：启动、标准输入、SIGTERM 与 SIGHUP 停止、同一状态根的第二个服务端（产品入口与测试入口）、在途请求、启动失败、关闭失败、未捕获异常、未处理的 Promise 拒绝、标准输入结束、非回环地址；同进程：排空超时、启动失败时等待就绪的请求得到 503、未处理异常汇合为一次停止且停止后监听全部移除、插件装配失败、页面目录缺少 index.html）、`src/server/config.test.ts`；nb-host `src/server/start.test.ts`（同进程：宿主插件被包装仍通过、漏掉或换掉入口与宿主接口建不起来时装配失败、非回环地址、扩展钩子的先后、启动失败与认领字段不合档案时的 503 与退出码、`Host` 421 与 `Origin` 403 且 RPC 升级同一份判定）、`src/http/admission.test.ts`、`src/http/dispatch.test.ts`、`src/http/static.test.ts`、`src/server/loopback.test.ts`、`src/server/ports.test.ts`；开发模式 `src/server/dev/supervisor.test.ts`（真实后端子进程：场景 7 的有序重启、去抖、启动失败不循环、运行中退出、门）、`src/server/dev/run.test.ts`（真实会话子进程：场景 8 的停止顺序、终端 Ctrl+C、第二个信号、页面端口被占用）、`src/server/dev/watch.test.ts`、`src/server/dev/config.test.ts`。RPC 端口：nb-host `src/server/rpc-listener.test.ts`（真实 Bun 监听与内核路由：来源、路径、门、消息上限、停止后拒绝连接）、`server.test.ts` 的 RPC 一组（同进程：两类允许来源与额外来源、在途远程请求时停止、RPC 排空超时、启动失败时等待中的升级得到 503、RPC 端口被占用；真实子进程：`RPC listening on` 与停止后端口关闭）、`config.test.ts`（RPC 端口与额外来源的解析与拒绝）、`src/server/dev/run.test.ts`（开发会话把页面来源传给后端、重启后经引导取得新端口）。重启请求：nb-host `start.test.ts` 的“重启的退出码 77”（场景 24 的来源规则）、`src/server/restart.test.ts`（场景 23、24：不可重启、在跑的工作含项目子进程、`force`、`runId` 与 `restartedFrom`、认领不到不碰标记、标记写失败照常重启）、`restart-marker.test.ts`、`config.test.ts`、开发监督 `supervisor.test.ts` 的 77 用例；认领套接字上的重启请求（重启请求第 5 条）：`restart.test.ts` 的“认领之后、服务端装配好之前”（`not-ready`）与 `src/cli/cli.test.ts` 的 `nbook restart` 一组（真实进程），处理器在认领时登记、装配后由 `src/server/instance.ts` 的 `bindRestartRequest` 接到 `serverRestartKey`。
- **托管入口**：应用包里的 `server/main.js` 由 `scripts/pack-app.ts` 从 `src/server/main.ts` 打出，与命令行 `nbook.js` 共用 chunk；打包时以托管方式起一次核对（`checkManagedEntry`），`scripts/pack-app.test.ts` 用真实打包产物验收标准输入结束与状态根被占用，并测核对的失败分支。桌面载荷由 `scripts/desktop-payload.ts` 从发布清单里的同一个 tarball 组装。
- **实际 smoke**：`bun run smoke:server`（先打包再运行场景 1、2、4、11、页面资源、RPC 握手 S6、打包产物的项目绑定 S7 与同一状态根的第二个实例 S10），检查未执行时以非零退出；开发模式由 `e2e/dev.e2e.ts`（`bun run test:e2e`）以真实的 `bun run dev` 入口、本机 Chrome 运行场景 7、8，并核对页面直连 RPC 端口、后端重启后页面显示服务端已重启。

## 证据

- 批准依据：[可扩展应用平台设计](../../proposals/extensible-application-platform.md) P6 与 P11（2026-09-30 开发者同意生命周期部分按验证证据写入，风险门验证见 [G0 报告](../../../.agents/works/w00017-application-runtime-architecture/tasks/t27-platform-risk-gates/evidences/g0/REPORT.md)）；[ADR 0022](../../adr/0022-extensible-platform-and-plugin-trust.md) 第 2 条；v2 的宿主与开发模式见 [NeuroBook v2：并排重建应用](../../proposals/neuro-book-v2-rebuild.md) 方案第 4 节（2026-10-03 `accepted`）与 [ADR 0023](../../adr/0023-v2-frontend-backend-stack.md)；内核 RPC 端口与项目子进程依据 [多实例运行时拓扑](../../proposals/multi-instance-runtime-topology.md) 第 2、6 节（2026-10-07 `accepted`）与开发者 2026-10-07 在 [t53 实施计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t53-rpc-port-browser-connection/plan.md)、[t54 实施计划](../../../.agents/works/w00017-application-runtime-architecture/tasks/t54-project-child-process/plan.md) 中的确认；实例认领依据开发者 2026-10-27 在 [t15 第二期计划](../../../.agents/works/w00027-plugin-platform/tasks/t15-author-api-round2/plan-phase2.md)（D1）中的确认；宿主中与应用无关的部分抽进 nb-host 依据 [ADR 0045](../../adr/0045-shared-host-packages-for-second-app.md)（开发者 2026-11-10 同意）。重启请求、退出码 77 与重启托管者依据 [ADR 0068](../../adr/0068-plugin-distribution-sources-and-marketplaces.md) 决策 6 与开发者 2026-12-08 确认的 [w00038 t02 计划](../../../.agents/works/w00038-plugin-distribution/tasks/t02-restart-now/plan.md)。
- 批准依据：“停止的通知”依据 [w00072 t01 计划](../../../.agents/works/w00072-mcp-server/tasks/t01-design-and-impl/plan.md)（开发者 2026-12-20 的答复）。
- 实现入口：[`main.ts`](../../../packages/neuro-book/src/server/main.ts)、[`start.ts`](../../../packages/neuro-book/src/server/start.ts)、[`instance.ts`](../../../packages/neuro-book/src/server/instance.ts)、[`instance-registry.ts`](../../../packages/neuro-book/src/server/instance-registry.ts)、[`shared/run-form.ts`](../../../packages/neuro-book/src/shared/run-form.ts)、[`running-work.ts`](../../../packages/neuro-book/src/server/running-work.ts)、[`projects/manager.ts`](../../../packages/neuro-book/src/server/projects/manager.ts)、[`shared/running-work.ts`](../../../packages/neuro-book/src/shared/running-work.ts)、Agent 插件 [`backend/running-work.ts`](../../../packages/neuro-book/src/plugins/agent/backend/running-work.ts)、nb-host [`server/start.ts`](../../../packages/nb-host/src/server/start.ts)、[`server/host.ts`](../../../packages/nb-host/src/server/host.ts)、[`server/claim.ts`](../../../packages/nb-host/src/server/claim.ts)、[`http/plugin.ts`](../../../packages/nb-host/src/http/plugin.ts)、开发模式 [`run.ts`](../../../packages/neuro-book/src/server/dev/run.ts) 与 [`supervisor.ts`](../../../packages/neuro-book/src/server/dev/supervisor.ts)、[`restart-marker.ts`](../../../packages/neuro-book/src/server/restart-marker.ts)、[`stopping.ts`](../../../packages/neuro-book/src/server/stopping.ts)
- 合同测试：[`server.test.ts`](../../../packages/neuro-book/src/server/server.test.ts)、[`instance-registry.test.ts`](../../../packages/neuro-book/src/server/instance-registry.test.ts)、[`server-projects.test.ts`](../../../packages/neuro-book/src/server/server-projects.test.ts)、[`manager.test.ts`](../../../packages/neuro-book/src/server/projects/manager.test.ts)、[`config.test.ts`](../../../packages/neuro-book/src/server/config.test.ts)、[`running-work.test.ts`](../../../packages/neuro-book/src/server/running-work.test.ts)、[`running-work.test.ts`（Agent 插件）](../../../packages/neuro-book/src/plugins/agent/running-work.test.ts)、nb-host [`start.test.ts`](../../../packages/nb-host/src/server/start.test.ts)、[`claim.test.ts`](../../../packages/nb-host/src/server/claim.test.ts)、[`rpc-listener.test.ts`](../../../packages/nb-host/src/server/rpc-listener.test.ts)、[`admission.test.ts`](../../../packages/nb-host/src/http/admission.test.ts)、[`dispatch.test.ts`](../../../packages/nb-host/src/http/dispatch.test.ts)、[`static.test.ts`](../../../packages/nb-host/src/http/static.test.ts)、[`supervisor.test.ts`](../../../packages/neuro-book/src/server/dev/supervisor.test.ts)、[`run.test.ts`](../../../packages/neuro-book/src/server/dev/run.test.ts)、[`restart.test.ts`](../../../packages/neuro-book/src/server/restart.test.ts)、[`restart-marker.test.ts`](../../../packages/neuro-book/src/server/restart-marker.test.ts)、[`stopping.test.ts`](../../../packages/neuro-book/src/server/stopping.test.ts)
- Smoke：[`smoke-server.ts`](../../../packages/neuro-book/scripts/smoke-server.ts)（`bun run smoke:server`）、[`dev.e2e.ts`](../../../packages/neuro-book/e2e/dev.e2e.ts)（`bun run test:e2e`）、[`projects.e2e.ts`](../../../packages/neuro-book/e2e/projects.e2e.ts)
