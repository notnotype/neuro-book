/**
 * 一个模块交给进程入口的全部东西（`site.operations`；ADR 0059 决策 2 到 5）。
 *
 * 模块包不导入本文件：入口依赖模块包，反过来导入就成了环。模块包只导出自己的迁移清单、读配置与建实例的函数，
 * `modules.ts` 的适配器把它们包成 `SiteModule`，用 `satisfies` 让类型检查核对形状。拆成两个进程时只在本包加入口文件，
 * 各自 `runCli(argv, [某一个模块])`；配置、锁、迁移、健康检查、日志都按传入的模块列表工作，不写死两个模块。
 */

import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";

import type {Migration} from "./db/migrate";

export type {Migration} from "./db/migrate";

/** 请求按主机名分到三处：`site` 是站点/账号地址，`ingest` 是遥测写入口地址，`novels` 是小说站地址（`site.operations` 的输入一节）。 */
export type Surface = "site" | "ingest" | "novels" | "market";

/** 配置问题只带变量名与问题词，不带取值（`site.operations` 输出 1；问题词见它的失败与恢复一节）。 */
export interface ConfigProblem {
    readonly name: string;
    readonly problem: string;
}

export type ConfigResult<C> = {readonly ok: true; readonly config: C} | {readonly ok: false; readonly problems: readonly ConfigProblem[]};

/** 写日志的出口；`event` 是稳定的英文事件名，`message` 是英文说明，`fields` 不放秘密、正文、来源地址与路径。 */
export interface ModuleLog {
    info(event: string, message: string, fields?: Readonly<Record<string, unknown>>): void;
    warn(event: string, message: string, fields?: Readonly<Record<string, unknown>>): void;
    error(event: string, message: string, fields?: Readonly<Record<string, unknown>>): void;
}

/**
 * 模块取时间只经这里，不直接用 `Date.now()`：合同测试经测试控制入口（`site.operations` 输出 11）把 `serve` 交给模块的时钟
 * 往前拨，只有经这里取的时间跟着走。模块命令是另一个进程，拿到的总是墙钟。
 */
export interface Clock {
    now(): number;
}

/**
 * 一个定时任务。上一次没跑完时不开始下一次；抛错或 reject 只记一行 `job.failed`，下一次照常排。测试控制入口能按模块名与
 * `name` 立即跑一次（同样不与正在跑的那一次叠着），所以同一个模块里 `name` 不能重复。
 */
export interface JobDefinition {
    readonly name: string;
    readonly intervalMs: number;
    /**
     * 开始调度之后第一次等多久（非负整数毫秒），缺省等于 `intervalMs`。之后每次照旧从上一次按间隔排的运行结束起等
     * `intervalMs`。给 0 时开始调度后立即跑一次：服务重启比间隔频繁时，第一次只等间隔的任务永远轮不到。
     */
    readonly initialDelayMs?: number;
    run(): void | Promise<void>;
}

/**
 * 模块的定时任务都经这里登记，不自己 `setInterval`：入口在 `start()` 之后才开始调度；停止时先不再开始新的运行，
 * 调过 `close()` 之后再停掉计时并等正在跑的那一次（至多 2 秒，见 `ModuleInstance.close`）。只能在 `create()` 与 `start()`
 * 里登记，调度开始之后再登记抛错。
 */
export interface JobRegistry {
    register(job: JobDefinition): void;
}

/** 各模块共用的站点设置。 */
export interface SiteSettings {
    /** `NB_SITE_URL` 的 origin，例如 `https://neuro-book.example`。 */
    readonly siteUrl: string;
    /** `NB_SITE_TELEMETRY_URL` 的 origin；本进程没有模块用到写入口时为 null，入口也不要求配它。 */
    readonly telemetryUrl: string | null;
    /** `NB_SITE_NOVELS_URL` 的 origin；本进程没有启用的模块用到小说站入口时为 null，入口也不要求配它。 */
    readonly novelsUrl: string | null;
    /** `NB_SITE_MARKET_URL` 的 origin；本进程没有启用的模块用到市场入口时为 null，入口也不要求配它。 */
    readonly marketUrl: string | null;
}
export interface ModuleContext<C> {
    /**
     * 本模块自己的库连接，迁移已全部执行。连接归模块所有：入口在模块建好之后不在它上面开事务、不执行语句
     * （就绪检查另有一条探测连接）。停止时入口在 `close()` 之后关它。
     *
     * 每个模块只有这一条连接，连接上同一时刻只有一个事务：一方 `BEGIN` 之后 `await`，这期间别的请求、定时任务在这条连接
     * 上执行的语句都落进它的事务，它回滚时一起消失，别人再 `BEGIN` 直接报错。所以这条连接上的全部访问（请求、定时任务、
     * `close()`）必须由模块自己排成一队；开跨 await 的事务的一方在提交或回滚之前独占这条连接。做不到时模块另开自己的连接。
     */
    readonly db: Database;
    readonly config: C;
    readonly site: SiteSettings;
    /** 进程的数据目录绝对路径（`NB_SITE_DATA_DIR`）；供有不可变二进制对象或临时暂存目录的模块使用。 */
    readonly dataDir: string;
    /** 小说站前端产物目录的真实路径（`NB_SITE_NOVELS_WEB_DIR`），未配时为 null。 */
    readonly novelsWebDir: string | null;
    /** 每行自动带上 `module`。 */
    readonly log: ModuleLog;
    readonly clock: Clock;
    readonly jobs: JobRegistry;
    /**
     * 请求方的地址（取法见 `site.operations` 的输入一节）：取 TCP 对端地址，对端在 `NB_SITE_TRUSTED_PROXIES` 里时才读
     * `X-Forwarded-For`，从右往左跳过可信的代理，取第一个不可信的地址，它左边的不看。走到的那一跳不是合法的 IP 字面量
     * （带端口的写法也算不合法）、或可信的对端没给转发头时返回 null，调用方按“取不到”处理。
     * 只能用在入口挂上的子应用的请求里。返回值是来源地址，不写进日志（`site.telemetry-ingest` 输出 8）。
     */
    clientAddress(c: Context): string | null;
    /**
     * 问身份（`site.accounts` 输出 7）：在进程内调账号模块的处理函数，回它原样的 `Response`（`{"state":"anonymous"}`、
     * `{"state":"authenticated","user":…}`，或 503 `unavailable`）。本进程里没有账号模块、或服务正在停止时也回 503
     * `unavailable`，调用方不能把它当作匿名放行。只读请求的 Cookie 头。转接的时序见 `whoami.ts`。
     */
    whoami(request: Request): Promise<Response>;
    /**
     * 一方派生会话检验与主动撤销（`site.oauth-provider` 输出 18；ADR 0065 决策 3）：在进程内调账号模块的一方子应用，
     * 与经 HTTPS 访问 `POST /api/identity/v1/oauth/first-party/session-check`、`session-revoke`、`user-status` 走完全相同的处理链。
     * 本进程没有账号模块或正在停止时回 503 `unavailable`。
     */
    firstPartyIdentity(request: Request): Promise<Response>;
    /** 同进程调用账号模块 OIDC 标准后端端点（`/api/identity/auth/*`）；无账号模块或停止中时回 503。 */
    oauthBackchannel(request: Request): Promise<Response>;
    /**
     * 起一个跑本模块 `SiteModule.workers[name]` 的子进程要用的命令行（`Bun.spawn` 的第一个参数）。没声明这个名字时抛错。
     * 子进程是同一个入口文件（源码运行与打包后的单文件都成立），不读工作目录里的 `.env`，环境变量由调用方给。
     */
    workerCommand(name: string): string[];
}
export interface ModuleMount {
    readonly surface: Surface;
    /** 以 `/` 开头、不以 `/` 结尾；子应用里的路由不再带前缀。 */
    readonly prefix: string;
    readonly app: Hono;
}

export interface ModuleInstance {
    readonly mounts: readonly ModuleMount[];
    /**
     * 只有账号模块给：问身份的处理函数，别的模块经 `ModuleContext.whoami` 调它（`whoami.ts`）。一个进程里至多一个实例给，
     * 多了按 `start_failed` 收口。
     */
    readonly whoami?: (request: Request) => Promise<Response>;
    /**
     * 只有账号模块给：一方派生会话检验与主动撤销的处理函数，别的模块经 `ModuleContext.firstPartyIdentity` 调它。
     * 一个进程里至多一个实例给，多了按 `start_failed` 收口。
     */
    readonly firstPartyIdentity?: (request: Request) => Promise<Response>;
    /** 只有账号模块给：同进程 OIDC 后端端点转接。 */
    readonly oauthBackchannel?: (request: Request) => Promise<Response>;
    ready?(): boolean;
    /**
     * 写进就绪检查响应体 `details.<模块>` 的明细：只放时刻、码与计数，不放路径、密钥与取值（`/health/ready` 不需要登录）。
     * 同步返回内存里已有的值：就绪检查不等锁，这里也不查库、不做 I/O。抛错时这个模块没有明细，就绪结果不受影响。
     */
    health?(): Readonly<Record<string, unknown>>;
    /** 开始监听、写出 `site.listening` 之后调用一次。抛错按 `start_failed` 收口。 */
    start?(): void;
    /**
     * 收到停止信号（`SIGTERM`/`SIGINT`）后、开始 `server.stop()` 排空在途请求之前同步调用（按创建的相反顺序）：
     * 供模块立即拒绝新的长耗时操作或释放可提前中断的等待，避免占满排空停止时限。
     * 返回类型是 `undefined`（不是 `void`），阻止写成 async 函数；运行时亦核对返回值并接住抛错。
     */
    onStopping?(): undefined;
    /**
     * 停止时在 HTTP 排空、入口不再开始新的任务运行之后调用；任何退出路径上，凡 `create()` 成功的实例都按创建的相反顺序
     * 调用一次。调用时本模块的定时任务可能还有一次正在跑：入口在全部 `close()` 之后才停计时、等它（同样至多 2 秒），
     * 再关库。所以要让长任务收手的模块在这里通知它、等它 settle（统计模块置“正在关闭”，任务在下一批之前停下）；
     * 先等任务再 `close()` 的话，积压多的任务会跑满那 2 秒。每个模块的 `close()` 另有至多 2 秒（`site.operations` 输出 9），
     * 不占排空用的停止时限；超时或停止期间又来一次信号时只记一行 `warn` 不再等，随后入口照样关库。
     */
    close?(): Promise<void>;
}

/** 模块命令的失败：`code` 是稳定的英文码，`message` 是英文说明，`fields` 不放取值与路径。 */
export interface CommandFailure {
    readonly code: string;
    readonly message: string;
    readonly fields?: Readonly<Record<string, unknown>>;
}

export interface CommandContext<C> {
    /** 本模块的库连接，迁移已全部执行（`shared` 且服务在跑时由服务执行过）。命令返回后由入口关掉。 */
    readonly db: Database;
    readonly config: C;
    readonly site: SiteSettings;
    readonly log: ModuleLog;
    readonly clock: Clock;
    /** 按 `SiteCommand.arguments`、`options` 与 `flags` 声明的名字取值；可选的没给时为 undefined。 */
    readonly args: Readonly<Record<string, string | undefined>>;
    /** 第一次收到 `SIGTERM` 或 `SIGINT` 时 abort。命令收手的写法见 `SiteCommand`。 */
    readonly signal: AbortSignal;
}

/**
 * 模块提供的子命令（t07 的创建管理员、t12 的导入）。`access` 决定它与服务、迁移的关系：
 * - `exclusive`：取本模块的锁、先执行本模块的迁移，拿着锁运行；取不到锁就 `data_dir_busy`（服务在跑时不能执行）。
 * - `shared`：先试本模块的锁，取到就执行迁移，迁移做完就放锁再运行，所以它停在等输入的地方时服务照样能启动；
 *   取不到说明服务在跑，核对迁移记录完整后直接运行，不完整报 `not_ready`（`site.operations` 的时序一节）。
 *   运行时与服务同时写这个库，靠 SQLite 的写锁排队。
 *
 * 停止信号（`site.operations` 输出 5、失败表的 `interrupted`）：运行之前收到就不运行；运行中 `context.signal` abort，
 * 命令自己决定在哪里收手，收手时 reject 为 `signal.reason`（或任何 `AbortError`），入口报 `interrupted`；不理会它的命令，
 * 第二次信号时入口不再等 `run()`，同样报 `interrupted`。这几种都照常关库、放锁，以 1 退出。收到信号之后仍然做完了的，
 * 照常按结果报。
 */
export interface SiteCommand<C> {
    readonly name: string;
    /** 给了就是二级命令 `nb-site <group> <name>`。判重按分组加名字；分组名不能与顶层命令同名。 */
    readonly group?: string;
    /** 英文，进 `--help`。 */
    readonly description: string;
    readonly access: "exclusive" | "shared";
    readonly arguments?: readonly {readonly name: string; readonly required: boolean}[];
    /** 带一个值的选项 `--<name> <value>`；名字是小写加连字符，不能与 `arguments` 重名。 */
    readonly options?: readonly {readonly name: string; readonly required: boolean}[];
    /** 不带值的开关 `--<name>`；给了的在 `args` 里取到 `"true"`。不能与 `arguments`、`options` 重名。 */
    readonly flags?: readonly string[];
    /** 成功时 resolve 为 undefined；预料之中的失败 resolve 为 `CommandFailure`，进程以 1 退出。 */
    run(context: CommandContext<C>): Promise<CommandFailure | undefined>;
}

/** 命令在命令行上的全名（带分组），用于说明与日志。 */
export function commandPath(command: {readonly name: string; readonly group?: string}): string {
    return command.group === undefined ? command.name : `${command.group} ${command.name}`;
}

export interface SiteModule<C = unknown> {
    /** `^[a-z][a-z0-9]*$`；也是库文件名、锁文件名与日志里的 `module`。 */
    readonly name: string;
    /**
     * 按环境决定本模块是否启用；缺省为始终启用。返回 `false` 时，配置校验、加锁、迁移、启动、就绪检查与备份都跳过本模块，
     * 不会因它的专属变量缺失报错，也不会在数据目录里建它的锁文件或库文件；调用本模块的专属子命令时以 `module_disabled` 拒绝。
     */
    isEnabled?(env: Readonly<Record<string, string | undefined>>): boolean;
    /**
     * 本模块会挂子应用的入口，静态声明：入口据此在读配置时决定要不要 `NB_SITE_TELEMETRY_URL`、`NB_SITE_NOVELS_URL`、`NB_SITE_MARKET_URL`，不必先建实例。
     * `create()` 返回的 mount 用了没声明的入口时按 `start_failed` 失败。
     */
    readonly surfaces: readonly Surface[];
    /** 按编号递增（`db/migrate.ts`）。 */
    readonly migrations: readonly Migration[];
    /** 读本模块的环境变量（`NB_SITE_<模块>_*`，以及只有本模块用的共用变量）；只报变量名与问题词。 */
    parseConfig(env: Readonly<Record<string, string | undefined>>): ConfigResult<C>;
    /**
     * 只有启动服务才要满足的配置（例如签名私钥文件读得到）：`serve` 在 `parseConfig` 全部通过之后、取锁之前调用。
     * `migrate`、`backup` 与模块命令不调用它，缺了这些东西的机器仍能备份、迁移和应急。问题的形状同 `parseConfig`。
     */
    checkServe?(config: C): readonly ConfigProblem[];
    /**
     * 迁移全部成功之后、开始监听之前调用，可以是异步的（例如在监听之前确认依赖的库能建成）。抛错或 reject 按
     * `start_failed` 收口，已建成的别的模块照样 `close()`。
     */
    create(context: ModuleContext<C>): ModuleInstance | Promise<ModuleInstance>;
    readonly commands?: readonly SiteCommand<C>[];
    /**
     * 在单独的子进程里跑的活（例如处理不可信的包），键是名字；子进程经 `ModuleContext.workerCommand` 起。
     * 子进程不读配置、不开库、不装停止信号的处理：输入从标准输入来，输出写标准输出，返回值是退出码。
     */
    readonly workers?: Readonly<Record<string, () => Promise<number>>>;
    /**
     * 备份命令写出本模块库的副本之后，在副本上调用（例如清空统计模块的原始上报表，`site.operations` 输出 6）；随后入口对
     * 副本 `VACUUM`，删掉的内容不留在空闲页里，再做 `quick_check`。
     *
     * `copy` 是副本的读写连接，不是原库：这里改什么都不影响服务正在用的库。备份命令是另一个进程，不调用 `create()`，
     * 也不读本模块的配置，所以这里不能依赖 `create()` 建的状态。
     *
     * 同步调用，入口不等它：返回之后马上 `VACUUM`、关连接、改名，写成 async 的话 `await` 之后的删除落在副本关掉之后，
     * 要删的数据留在正式备份里。返回类型是 `undefined` 而不是 `void`，就是让类型检查拦下返回 Promise 的实现；类型断言能绕过它，
     * 所以入口另在运行时查一遍。返回之前提交或回滚自己开的事务。抛错、返回了 `undefined` 以外的值、或留下
     * 未提交的事务时，这次备份以 `backup_failed`（`prepare_failed`）失败。
     */
    prepareBackupCopy?(copy: Database): undefined;
    /**
     * 备份命令在写好并通过 `quick_check` 的只读库副本上同步调用，返回需要随本次备份一起入池的不可变对象文件相对路径
     * （相对 `<数据目录>/blobs/<模块名>/`，POSIX `/` 分隔、无 `..`/前导 `/`；同一相对路径对应的文件内容必须不可变，例如按内容哈希命名）。
     * 入口会将每个文件硬链接到 `<数据目录>/backups/_blobs/<模块名>/<相对路径>`（跨文件系统时原子复制回退），并在本次备份目录写出
     * `<模块名>.blobs.json` 清单；不声明此方法的模块不会触发任何 `_blobs/` 创建。
     */
    backupBlobs?(dataDir: string, copy: Database): readonly string[];
}

/** 按环境变量筛出启用的模块（未声明 `isEnabled` 的模块默认启用）。配置、加锁、迁移、启动与备份共用同一判定。 */
export function activeModules(env: Readonly<Record<string, string | undefined>>, modules: readonly SiteModule[]): readonly SiteModule[] {
    return modules.filter((module) => module.isEnabled === undefined || module.isEnabled(env));
}
