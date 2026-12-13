/**
 * 挂载方案的执行（docs/specs/workspace/resources.md 的“挂载方案”“浏览器访问已注册的方案”与状态表的“挂载点”）：注册方只给
 * 声明，真实目录的打开、授权、按需建目录、文件操作、订阅与寿命都在这里。
 *
 * 授权：服务入口按地址里的路径判一次，借到挂载点后按真实路径再判一次（目标此刻解析得出时）；执行层选定真实落点之后、动磁盘之前
 * 再按落点判一次（`#admit`）：写下的文件、要建的上级目录、搬运与改名的目标，以及执行时重新解析出的搬运源。目标还不存在、
 * 或位置被同一请求的前几步改变时，只有这一道看得到真实位置。
 *
 * 挂载点的寿命：第一次请求时打开（`opening`），请求从开始到结算一直借用它，订阅在监视期间也借用它；没有借用且空闲满
 * `IDLE_CLOSE_MS` 时关闭（`closing`），关闭途中到来的请求等它关完再重新打开。只在借用为 0 时关闭，所以在途的写入（`tracked`）
 * 不会碰上已关的 Backend。订阅的借用不计入在途请求（`#inFlight`）：停止只等请求结算，订阅由停止直接结束。
 *
 * 挂载点的目录被整个换掉（删掉后放进同名的新目录）时，打开着的根认出身份变了、报 `root-gone`。请求遇到它就把这个挂载点从表里
 * 摘下（`retire`），按当前声明重开一次再做这个请求；摘下的旧挂载点上的订阅以 `root-gone` 结束（客户端重订），等借用它的在途
 * 请求结算完再关闭。只重试一次：重开后仍是 `root-gone`（容器没了）照常报出。
 *
 * 订阅一个挂载点（`watch`）：挂载点或它声明的监视目录还不存在时订阅照样建立，进入“等待”：不开监视、不报错。这里自己建出
 * 目录（第一次写、新建、取真实路径）之后叫醒等着的订阅：开监视、推 `resync`。别的进程（Agent 的 shell）建出目录不会叫醒它，
 * 要等下一次经这里的写入或客户端重订（Spec 的已知限制）。
 */

import {lstat, mkdir} from "node:fs/promises";
import {join} from "node:path";

import type {RuntimeClock, Scope} from "@notnotype/nb-runtime/lifecycle";
import {renderVirtual} from "@notnotype/nb-harness/kit/files";

import type {Baseline, BatchResult, ChangeSource, ChangesMessage, FileChange, FileText, FindResult, Identified, Listing, OperationDone, SavedText} from "../shared/contracts";
import type {RootsMessage} from "../shared/contracts";
import {pathProblem} from "../shared/resource";
import type {AuthorizeResult, MountDeclaration, MountedSchemeSpec, SchemeCaller, SchemeCapability, SchemeOperation, ServerFilesResult, VirtualListing} from "../shared/schemes";
import {createBatch} from "./batch";
import type {BatchControl, BatchOptions} from "./batch";
import {createChangeHub} from "./changes";
import type {ChangeHub, Origin} from "./changes";
import {createPlain, saveText, toResult, tracked} from "./execute";
import {createFilesService, hashOf, scanFind} from "./files-service";
import type {FilesService} from "./files-service";
import type {ManifestContext} from "./manifests";
import {createOperations} from "./operations";
import {entryToken, openRoot} from "./rooted";
import {createStagingCommitter} from "./staging";
import type {CommitInput} from "./staging";
import type {Admit, RootedRoot} from "./rooted";

export const IDLE_CLOSE_MS = 5 * 60 * 1000;
/** 软上限：超出时先关空闲的，都在用（含订阅着的）就照开并写诊断。 */
export const MOUNT_SOFT_LIMIT = 64;
/** 根的变化攒多久再推一次：注册方可以每个事件都通知。 */
export const ROOT_BATCH_MS = 200;

const CAPABILITY: Record<SchemeOperation, SchemeCapability> = {
    "read": "read",
    "list": "list",
    "write": "write",
    "create": "write",
    "realPath": "realPath",
    "delete": "write",
    "rename": "write",
    "move": "write",
    "copy-source": "read",
};
/** 改动目录项本身的操作：结构性保护按字面路径与真实目录项各判一次。新建按目标位置判。 */
const STRUCTURAL: ReadonlySet<SchemeOperation> = new Set(["delete", "rename", "move", "create"]);
/** 结构性保护拒绝时按操作写的原因（`#structural`）。 */
const STRUCTURAL_REASONS: Partial<Record<SchemeOperation, string>> = {
    delete: "不能删除",
    rename: "不能改名",
    move: "不能移动",
    create: "不能在这个名字上新建",
    write: "不能在这个名字上写文件",
};
/**
 * 拒绝文字里的“码（原因）”（Spec agent/permissions.md 输出 30）。授权被拒的四个出口（字面路径的单个与批量、改名与批量里另一个位置、
 * 真实位置的第二道）都经过它，所以方案给了原因就一处不漏；结构性保护（`#structural`）自带原因，不走这里。
 */
function coded(spec: MountedSchemeSpec, caller: SchemeCaller, mount: string, operation: SchemeOperation, path: string, code: Exclude<AuthorizeResult, true>): string {
    // 原因只是辅助信息：explain 抛错时拒绝照旧给出（码不变），不让一条本来就是拒绝的结果变成异常或换成 provider-error。
    let reason: string | undefined;
    try {
        reason = spec.explain?.(caller, mount, operation, path, code);
    } catch {
        reason = undefined;
    }
    return reason === undefined || reason === "" ? code : `${code}（${reason}）`;
}

/** 会建目录的操作：读与列出不会让挂载点或 `ensure` 的子目录出现。浏览器取真实路径另行指明不建（见 `realPath`）。 */
const MATERIALIZES: ReadonlySet<SchemeOperation> = new Set(["write", "create", "realPath"]);

export interface MountedOptions {
    readonly scheme: string;
    /** 每次请求时取注册方的声明：贡献撤回后取不到，请求按方案不存在结束。 */
    readonly spec: () => MountedSchemeSpec;
    readonly scope: Scope;
    readonly clock: RuntimeClock;
    /** 挂载点保存用的锁目录放在它下面（按挂载点名分）。 */
    readonly lockRoot: string;
    /** 写入用的暂存目录（见 `SchemeRegistryOptions.staging`）。 */
    readonly staging: string | null;
    readonly record: (level: "info" | "warn", event: string, message: string, data?: unknown, error?: unknown) => void;
}

interface Opened {
    readonly root: RootedRoot;
    readonly service: FilesService;
    readonly changes: ChangeHub;
    /**
     * 文件操作与批量的上下文。改名、搬运、删除每次请求用它现建 `createOperations`、`createBatch`（只是闭包，没有跨调用的
     * 状态），带上这次调用方的落点授权（`#admit`）。
     */
    readonly context: ManifestContext;
    /** 批量因终止信号停下时的诊断。 */
    readonly stopped: BatchOptions["stopped"];
    readonly scope: Scope;
}

interface Mount {
    state: "opening" | "open" | "closing";
    /** 打开的结果；目录不存在时为 null，打不开时为失败（这两种都不留在表里，见 `#borrow`）。 */
    ready: Promise<Opened | Fail | null>;
    /** 这次打开会不会建目录。 */
    readonly materializing: boolean;
    borrows: number;
    lastUsed: number;
    closed: Promise<void> | null;
    cancelIdle: (() => void) | null;
    /** 已从表里摘下（目录被换掉）：最后一个借用结算时直接关闭，不等空闲。 */
    retired: boolean;
}

interface Lease {
    readonly opened: Opened | null;
    readonly mount: Mount | null;
    release(): void;
    retire(): void;
}

/** 一个订阅方：按它自己的身份过滤事件。 */
interface Subscriber {
    readonly caller: SchemeCaller;
    readonly push: (message: ChangesMessage) => void;
}

/**
 * 一个挂载点上的订阅：同一挂载点的订阅方共用一个变更中心的订阅。`starting` 是正在借用与开监视；`waiting` 是目录还不在；
 * `watching` 时持有借用。`attempt` 每次开始激活、结束监视时加一，晚到的激活结果与变更中心的消息按它丢弃。
 */
interface MountWatch {
    readonly name: string;
    readonly subscribers: Set<Subscriber>;
    state: "starting" | "waiting" | "watching";
    attempt: number;
    /** 激活途中又被叫醒：激活以等待结束时再试一次。 */
    recheck: boolean;
    lease: Lease | null;
    stop: AbortController | null;
    /** 正在进行的激活：后来的订阅方等它完成再收 `ready`。 */
    starting: Promise<void> | null;
    /** 声明里的监视目录（例如 `home`）：只推它下面的事件；没声明时为 null，整个挂载点都推。 */
    directory: string | null;
}

type Fail = Extract<ServerFilesResult<never>, {ok: false}>;
const fail = (code: Fail["code"], detail: string): Fail => ({ok: false, code, detail});
/** 授权与结构性保护的拒绝：既是挂载方案的失败，也能作为执行层 `Admit` 的结果交回（`RootedFailure`）。 */
type Denied = {readonly ok: false; readonly code: Exclude<AuthorizeResult, true>; readonly detail: string};
/** 找文件时遇到就停扫的失败：再往下列也只会同样失败，不当成“读不了的子目录”跳过。 */
const FIND_STOPS: ReadonlySet<Fail["code"]> = new Set(["cancelled", "unknown-scheme", "root-gone"]);

/** 一次请求在挂载点里的目标：声明、借到的根（目录还不在时为 null）与挂载点内路径。 */
interface Target {
    readonly spec: MountedSchemeSpec;
    readonly mount: string;
    readonly path: string;
    readonly declaration: MountDeclaration;
    readonly opened: Opened | null;
}

export class MountedScheme {
    readonly #options: MountedOptions;
    readonly #mounts = new Map<string, Mount>();
    readonly #watches = new Map<string, MountWatch>();
    readonly #roots = {subscribers: new Set<(message: RootsMessage) => void>(), unwatch: null as (() => void) | null, cancelFlush: null as (() => void) | null};
    #stopping = false;
    #inFlight = 0;
    #drained: (() => void) | null = null;
    #stopped: Promise<void> | null = null;

    constructor(options: MountedOptions) {
        this.#options = options;
    }

    get name(): string {
        return this.#options.scheme;
    }

    /** 当前打开着的挂载点数（含正在打开、正在关闭的）。 */
    get openCount(): number {
        return this.#mounts.size;
    }

    /** 注册方此刻的声明；方案已撤回时为 null。 */
    spec(): MountedSchemeSpec | null {
        if (this.#stopping) return null;
        try {
            return this.#options.spec();
        } catch {
            return null;
        }
    }

    list(path: string, caller: SchemeCaller, signal: AbortSignal): Promise<ServerFilesResult<Listing | VirtualListing>> {
        return this.#run<Listing | VirtualListing>("list", path, caller, signal, async (spec) => {
            const root = await spec.root(caller);
            return {ok: true, value: {kind: "virtual", description: root.description, entries: root.entries.map((entry) => ({...entry, address: `${this.#options.scheme}://${entry.name}`}))}};
        }, async (target) => {
            const {opened, mount, path: inner} = target;
            if (opened === null) return emptyIfMountRoot(inner, target.declaration);
            const listed = await opened.service.list(inner);
            if (!listed.ok) {
                // `ensure` 的子目录还没建：列出它为空，与挂载点本身还没建同样对待。
                if (listed.code === "not-found" && (target.declaration.ensure ?? []).includes(inner)) return {ok: true, value: {folder: "plain", contentRoot: null, entries: []}};
                return toResult(listed);
            }
            // 每一项都按它实际所在的位置再判一次：列出的目录本身经链接到了别处时，子项的真实路径在链接目标下；子项自己是
            // 链接时按它指向的位置。经链接别名露出受保护的文件与直接露出一样。断开的链接（解析得 not-found）没有可露出的
            // 内容，只露出已经按字面授权过的名字：审批靠列出的名字认出“这个名字被占着”，隐藏它会让往它写的 shell 命令被当成
            // 新建文件、写穿到链接指向的地方（docs/specs/agent/permissions.md 输出 26）。
            const directory = await opened.root.resolve(inner);
            if ("ok" in directory) return fail(directory.code, directory.detail);
            const visible = [];
            for (const entry of listed.value.entries) {
                const child = inner === "" ? entry.name : `${inner}/${entry.name}`;
                if (target.spec.authorize(caller, mount, "read", child) !== true) continue;
                let real = directory.realPath === "" ? entry.name : `${directory.realPath}/${entry.name}`;
                if (entry.kind === "link") {
                    const resolved = await opened.root.resolve(child);
                    if ("ok" in resolved) {
                        if (resolved.code === "not-found") visible.push(entry);
                        continue;
                    }
                    real = resolved.realPath;
                }
                if (target.spec.authorize(caller, mount, "read", real) !== true) continue;
                visible.push(entry);
            }
            return {ok: true, value: {...listed.value, entries: visible}};
        });
    }

    read(path: string, caller: SchemeCaller, signal: AbortSignal): Promise<ServerFilesResult<FileText>> {
        return this.#run("read", path, caller, signal, async (spec) => {
            const root = await spec.root(caller);
            const text = renderVirtual({kind: "virtual", description: root.description, entries: root.entries.map((entry) => ({...entry, address: `${this.#options.scheme}://${entry.name}`}))});
            return {ok: true, value: {text, baseline: {hash: hashOf(new TextEncoder().encode(text))}}};
        }, async ({opened, path: inner}) => (opened === null ? fail("not-found", `${this.#address(path)} 不存在`) : toResult(await opened.service.read(inner))));
    }

    write(path: string, text: string, baseline: Baseline, caller: SchemeCaller, source: ChangeSource, signal: AbortSignal): Promise<ServerFilesResult<SavedText>> {
        return this.#run("write", path, caller, signal, async () => this.#readOnlyRoot(), async ({opened, path: inner}) => {
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            return toResult(await saveText(opened, inner, text, baseline, {source}));
        });
    }

    create(path: string, kind: "file" | "directory", caller: SchemeCaller, source: ChangeSource, signal: AbortSignal): Promise<ServerFilesResult<OperationDone>> {
        return this.#run("create", path, caller, signal, async () => this.#readOnlyRoot(), async ({opened, path: inner}) => {
            if (opened === null) return fail("not-found", `${this.#address(path)} 的上级不存在`);
            if (inner === "") return fail("conflict", `${this.#address(path)} 已存在`);
            return toResult(await createPlain(opened, inner, kind, {source}));
        });
    }

    /**
     * 同目录改名（只给浏览器合同）。挂载点本身与声明的子目录不能改；新名字按新建判授权，不能是声明的子目录名。
     */
    rename(path: string, name: string, expected: string | undefined, caller: SchemeCaller, source: ChangeSource, signal: AbortSignal): Promise<ServerFilesResult<OperationDone>> {
        return this.#run("rename", path, caller, signal, async () => this.#readOnlyRoot(), async (target) => {
            const {opened, path: inner} = target;
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            const slash = inner.lastIndexOf("/");
            const renamed = slash < 0 ? name : `${inner.slice(0, slash)}/${name}`;
            const denied = this.#structural(target, [{operation: "rename", real: inner, shown: inner}, {operation: "create", real: renamed, shown: renamed}]) ?? (await this.#authorizeAt(target, caller, "create", renamed));
            if (denied !== null) return denied;
            const operations = createOperations({...opened.context, admit: this.#admit(target, caller)});
            return toResult(await tracked(opened.scope, "files.rename", () => operations.rename({path: inner, name, ...(expected === undefined ? {} : {expected})}, {source})));
        });
    }

    /**
     * 批量移动或复制（只给浏览器合同）：源与目标必须在同一挂载点，否则整批为 `outside-root`。移动的源与两者的目标不能是挂载点
     * 本身或声明的子目录；源按目录项本身的位置判授权（复制的源按读、跟随链接），目标按新建判。预检时授权不过整批拒绝；执行时
     * 每一项的目标与移动的源按锁内重新解析出的位置再判（同一批的前项可能改变了它们），不过的那一项失败，其余照常。复制的源
     * 执行时不再判（见 commit.ts 的 `admitSource`）。
     */
    transfer(kind: "move" | "copy", items: ReadonlyArray<{readonly source: string; readonly target: string; readonly expected?: string}>, caller: SchemeCaller, source: ChangeSource, control: BatchControl): Promise<ServerFilesResult<BatchResult>> {
        const operation: SchemeOperation = kind === "move" ? "move" : "copy-source";
        // 源与目标各按自己的操作预检：源是移出或读，目标是新建。
        return this.#runBatch(operation, items.flatMap((item) => [{path: item.source, operation}, {path: item.target, operation: "create" as const}]), caller, control.signal, async (target, inners) => {
            // 复制的源只要读能力，目标是一次写入：没有写能力的方案不能经复制落文件。
            if (!target.spec.capabilities.includes("write")) return fail("unsupported-capability", `${this.#options.scheme}:// 不支持写入`);
            const pairs = items.map((item, index) => ({...item, source: inners[index * 2] as string, target: inners[index * 2 + 1] as string}));
            for (const pair of pairs) {
                const sides = [...(kind === "move" ? [{operation: "move" as const, real: pair.source, shown: pair.source}] : []), {operation: "create" as const, real: pair.target, shown: pair.target}];
                const denied = this.#structural(target, sides)
                    ?? (await this.#authorizeAt(target, caller, operation, pair.source))
                    ?? (await this.#authorizeAt(target, caller, "create", pair.target));
                if (denied !== null) return denied;
            }
            const opened = target.opened as Opened;
            const batch = createBatch({...opened.context, admit: this.#admit(target, caller), stopped: opened.stopped});
            return toResult(await tracked(opened.scope, `files.${kind}`, () => batch.transfer(kind, {operation: control.operation, items: pairs}, {source}, control)));
        });
    }

    /** 批量删除（只给浏览器合同）：挂载点本身与声明的子目录不能删；按目录项本身的位置判授权，指向受保护文件的链接可以删。 */
    remove(items: ReadonlyArray<{readonly path: string; readonly expected?: string}>, caller: SchemeCaller, source: ChangeSource, control: BatchControl): Promise<ServerFilesResult<BatchResult>> {
        return this.#runBatch("delete", items.map((item) => ({path: item.path, operation: "delete" as const})), caller, control.signal, async (target, inners) => {
            const entries = items.map((item, index) => ({...item, path: inners[index] as string}));
            for (const entry of entries) {
                const denied = this.#structural(target, [{operation: "delete", real: entry.path, shown: entry.path}]) ?? (await this.#authorizeAt(target, caller, "delete", entry.path));
                if (denied !== null) return denied;
            }
            const opened = target.opened as Opened;
            // 删除不判落点：它只作用于预处理时已按真实位置判过的目录项，同一批里的删除放不下新链接。照同样的写法现建，免得两种建法并存。
            const batch = createBatch({...opened.context, stopped: opened.stopped});
            return toResult(await tracked(opened.scope, "files.delete", () => batch.remove({operation: control.operation, items: entries}, {source}, control)));
        });
    }

    /**
     * 在挂载点里的一个目录下按名字与路径找文件（docs/specs/workspace/resources.md 的“浏览器访问已注册的方案”）：一层层经
     * `list` 列，每层照列出一样授权与过滤，受保护的路径不出现。起点不能是虚拟根（挂载点之上没有文件）。调用方中止、挂载点或
     * 方案没了时停扫，交回那个失败。
     */
    async find(path: string, query: string, limit: number, caller: SchemeCaller, signal: AbortSignal): Promise<ServerFilesResult<FindResult>> {
        if (path === "") return fail("unsupported", `${this.#options.scheme}:// 的根是虚拟目录，从一个挂载点里找`);
        return scanFind<Fail>(async (directory) => {
            const listed = await this.list(directory, caller, signal);
            if (!listed.ok) return listed;
            return "kind" in listed.value ? fail("unsupported", `${this.#options.scheme}://${directory} 是虚拟目录`) : {ok: true as const, value: listed.value};
        }, path, query, {limit, stops: (failure) => FIND_STOPS.has(failure.code)});
    }

    /** 冻结目录项的身份（剪贴板、拖动）：逐项判读权限，结果与输入按下标对齐；路径可以在不同的挂载点。 */
    async identify(paths: ReadonlyArray<string>, caller: SchemeCaller, signal: AbortSignal): Promise<ServerFilesResult<Identified>> {
        const items: Identified["items"] = [];
        for (const path of paths) {
            const identified = await this.#run("read", path, caller, signal, async () => fail("unsupported", `${this.#address("")} 是虚拟目录，不是目录项`), async ({opened, path: inner}) => {
                if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
                const entry = await opened.root.resolveEntry(inner);
                if ("ok" in entry) return fail(entry.code, entry.detail);
                const kind = entry.stats.isFile() ? "file" : entry.stats.isDirectory() ? "directory" : entry.stats.isSymbolicLink() ? "link" : "other";
                return {ok: true, value: {kind, token: entryToken(entry.stats)} as const};
            });
            if (!identified.ok && identified.code === "unknown-scheme") return identified;
            items.push(identified.ok ? identified.value : {code: identified.code, detail: identified.detail});
        }
        return {ok: true, value: {items}};
    }

    /**
     * 写入接口的提交：暂存文件在 `staging` 里，挂载点只在提交期间借用。挂载方案不记账；有人订阅时提交的事件经变更中心推给
     * 浏览器，来源是代写的会话。
     */
    commit(path: string, input: Omit<CommitInput, "path">, caller: SchemeCaller, origin: Origin, signal: AbortSignal): Promise<ServerFilesResult<{readonly baseline: Baseline}>> {
        return this.#run("write", path, caller, signal, async () => this.#readOnlyRoot(), async (target) => {
            const {opened, path: inner} = target;
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            const {staging} = this.#options;
            if (staging === null) return fail("io-failed", "暂存目录不可用");
            // 提交器每次现建：落点授权按这次请求的调用方判。
            const commit = createStagingCommitter({root: opened.root, directory: staging, changes: opened.changes, admit: this.#admit(target, caller), report: (event, error) => this.#options.record("warn", `files.${event}`, "暂存文件的收尾出错", {scheme: this.#options.scheme}, error)});
            return toResult(await tracked(opened.scope, "files.commit", () => commit({...input, path: inner}, origin)));
        });
    }

    /**
     * 写入接口的读路径，挂载点内跟随链接，不跟到挂载点外。`realPath`：`readPath`，与取真实路径同一种操作（同样的授权，
     * 挂载点与声明的子目录不存在时建好，docs/specs/agent/resources.md 输出 6）；`read`：`read` 取字节前定位，不建目录。
     */
    readTarget(path: string, caller: SchemeCaller, signal: AbortSignal, operation: "read" | "realPath"): Promise<ServerFilesResult<{readonly path: string; readonly kind: "file" | "directory" | "other"}>> {
        return this.#run(operation, path, caller, signal, async () => fail("unsupported-capability", `${this.#address("")} 是虚拟目录，没有真实路径`), async ({opened, path: inner}) => {
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            const resolved = await opened.root.resolve(inner);
            if ("ok" in resolved) return fail(resolved.code, resolved.detail);
            return {ok: true, value: {path: resolved.real, kind: resolved.stats.isFile() ? "file" : resolved.stats.isDirectory() ? "directory" : "other"}};
        });
    }

    /**
     * 真实路径（“复制路径”用）。`materialize` 为 false 时不建目录（浏览器合同）：没写过东西的 Profile 笔记点“复制路径”不会
     * 建出目录，目录不在时为 `not-found`。
     */
    realPath(path: string, caller: SchemeCaller, signal: AbortSignal, materialize = true): Promise<ServerFilesResult<{readonly path: string; readonly kind: "file" | "directory" | "other"}>> {
        return this.#run("realPath", path, caller, signal, async () => fail("unsupported-capability", `${this.#address("")} 是虚拟目录，没有真实路径`), async ({opened, path: inner}) => {
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            return toResult(await opened.service.realPath(inner));
        }, materialize);
    }

    /**
     * 字节路由的读入口：授权与解析同 `read`，借用期间把打开着的根与挂载点内路径交给 `serve`（`raw-route.ts` 的 `serveFile`）。
     * 挂载点还没建、或是虚拟根时为 `not-found`。
     */
    withRoot<T>(path: string, caller: SchemeCaller, signal: AbortSignal, serve: (root: RootedRoot, path: string) => Promise<T>): Promise<ServerFilesResult<T>> {
        return this.#run("read", path, caller, signal, async () => fail("not-found", `${this.#address("")} 是虚拟目录`), async ({opened, path: inner}) => {
            if (opened === null) return fail("not-found", `${this.#address(path)} 不存在`);
            // `serve` 把失败直接做成 HTTP 响应，挂载层看不到 `root-gone`、不会摘下旧根重开：先解析一次，根被换掉时按失败码交回，
            // 由 `#inMount` 重开再来（同 `read`）。
            const resolved = await opened.root.resolve(inner);
            if ("ok" in resolved && resolved.code === "root-gone") return fail("root-gone", resolved.detail);
            return {ok: true, value: await serve(opened.root, inner)};
        });
    }

    /**
     * 订阅一个挂载点的变化：建立后先推 `ready`（目录还不在时同样推，之后建出时推 `resync`）。事件路径相对方案根，逐条按订阅方
     * 的身份与字面路径判读权限，监视目录之外的不推。订阅建立不了（方案不在、挂载点不存在、无权）时推 `ended`，原因是失败码。
     * `signal` 触发即退订。
     */
    async watch(name: string, caller: SchemeCaller, push: (message: ChangesMessage) => void, signal: AbortSignal): Promise<void> {
        if (signal.aborted) return;
        const spec = this.spec();
        if (spec === null) return push({kind: "ended", reason: "unknown-scheme"});
        if (!spec.capabilities.includes("read")) return push({kind: "ended", reason: "unsupported"});
        let declaration: MountDeclaration | null;
        try {
            declaration = await spec.mount(name);
        } catch (error) {
            // 注册方的挂载声明出错：按合同结束订阅，不让它变成传输层的 `provider-error`。
            if (signal.aborted) return;
            this.#options.record("warn", "files.scheme.mount-failed", `${this.#address(name)} 的挂载点声明出错`, {scheme: this.#options.scheme, mount: name}, error);
            return push({kind: "ended", reason: "io-failed"});
        }
        // 等声明期间退订了：还没登记，直接放手（登记之后才挂退订的监听）。
        if (signal.aborted) return;
        if (declaration === null) return push({kind: "ended", reason: "not-found"});
        const granted = spec.authorize(caller, name, "read", declaration.watch ?? "");
        if (granted !== true) return push({kind: "ended", reason: granted});
        if (this.#stopping) return push({kind: "ended", reason: "unknown-scheme"});
        const subscriber: Subscriber = {caller, push};
        let watch = this.#watches.get(name);
        if (watch === undefined) {
            watch = {name, subscribers: new Set(), state: "starting", attempt: 0, recheck: false, lease: null, stop: null, starting: null, directory: declaration.watch ?? null};
            this.#watches.set(name, watch);
            watch.subscribers.add(subscriber);
            watch.starting = this.#activate(watch, spec, declaration);
        } else {
            watch.subscribers.add(subscriber);
        }
        const current = watch;
        signal.addEventListener("abort", () => this.#unsubscribe(current, subscriber), {once: true});
        if (current.starting !== null) await current.starting.catch(() => undefined);
        // 等激活期间退订了，或订阅已被结束（方案停止、目录被换掉）：不再推 `ready`。
        if (current.subscribers.has(subscriber)) push({kind: "ready"});
    }

    /**
     * 订阅方案根的变化：先推 `ready`；条目变了合并后推 `changed`；方案撤回时 `ended`。注册方的根监视建立失败（抛出）时推 `ended`、
     * 不登记，下一个订阅方再试。`signal` 触发即退订。
     */
    watchRoot(push: (message: RootsMessage) => void, signal: AbortSignal): void {
        if (signal.aborted) return;
        const spec = this.spec();
        if (spec === null) return push({kind: "ended", reason: "unknown-scheme"});
        const roots = this.#roots;
        if (roots.subscribers.size === 0 && spec.watchRoot !== undefined) {
            try {
                roots.unwatch = spec.watchRoot(() => this.#rootChanged());
            } catch (error) {
                this.#options.record("warn", "files.scheme.watch-root-failed", `${this.#address("")} 的根变化无法订阅`, {scheme: this.#options.scheme}, error);
                return push({kind: "ended", reason: "io-failed"});
            }
        }
        roots.subscribers.add(push);
        signal.addEventListener("abort", () => {
            if (!roots.subscribers.delete(push) || roots.subscribers.size > 0) return;
            this.#unwatchRoot();
        }, {once: true});
        push({kind: "ready"});
    }

    /** 方案撤回或入口停止：拒新请求，等在途请求结算，结束全部订阅，再关闭全部挂载点；之后不再重开。重复调用得到同一次停止。 */
    stop(): Promise<void> {
        this.#stopped ??= (async () => {
            this.#stopping = true;
            if (this.#inFlight > 0) await new Promise<void>((resolve) => (this.#drained = resolve));
            for (const watch of [...this.#watches.values()]) this.#endWatch(watch, "unknown-scheme");
            const roots = [...this.#roots.subscribers];
            this.#roots.subscribers.clear();
            this.#unwatchRoot();
            for (const push of roots) push({kind: "ended", reason: "unknown-scheme"});
            await Promise.all([...this.#mounts.entries()].map(([name, mount]) => this.#close(name, mount)));
        })();
        return this.#stopped;
    }

    /**
     * 一次请求的公共步骤：能力 → 虚拟根 → 挂载点声明 → 按地址里的路径授权 → 借用挂载点（需要时建目录）→ 按真实路径授权 →
     * 执行。`signal` 在建目录与执行之前核对：已中止的请求不建目录、不写；文件操作一旦开始就做完（本机的读写很短，半途放弃
     * 反而会留下写了一半的状态）。
     */
    #run<T>(
        operation: SchemeOperation,
        path: string,
        caller: SchemeCaller,
        signal: AbortSignal,
        atRoot: (spec: MountedSchemeSpec) => Promise<ServerFilesResult<T>>,
        body: (target: Target) => Promise<ServerFilesResult<T>>,
        materialize = MATERIALIZES.has(operation),
    ): Promise<ServerFilesResult<T>> {
        const {mount, inner} = splitMount(path);
        return this.#inMount(operation, mount, signal, materialize, atRoot, async (spec) => {
            const lexical = spec.authorize(caller, mount, operation, inner);
            return lexical === true ? null : fail(lexical, `${this.#address(path)}：${coded(spec, caller, mount, operation, inner, lexical)}`);
        }, async (target) => {
            const scoped = {...target, path: inner};
            if (scoped.opened !== null && materialize) {
                const ensured = await ensureDirectory(scoped.opened.root, inner, scoped.declaration);
                if (ensured !== null) return ensured;
            }
            const denied = await this.#authorizeReal(scoped, caller, operation, inner);
            if (denied !== null) return denied;
            if (signal.aborted) return fail("cancelled", "调用已取消");
            return await body(scoped);
        });
    }

    /**
     * 批量操作：全部路径必须在同一挂载点（否则 `outside-root`）。借到挂载点之前按字面路径预检，每条路径按自己的操作（搬运的目标是
     * 新建，不是源的操作）；按真实路径的授权由 `body` 在借到之后做。`operation` 定能力与是否建目录。
     */
    #runBatch(operation: SchemeOperation, paths: ReadonlyArray<{readonly path: string; readonly operation: SchemeOperation}>, caller: SchemeCaller, signal: AbortSignal, body: (target: Target, inners: readonly string[]) => Promise<ServerFilesResult<BatchResult>>): Promise<ServerFilesResult<BatchResult>> {
        // 空的一批不落在任何挂载点上：直接是空结果，不当成对根的写入。
        if (paths.length === 0) return Promise.resolve({ok: true, value: {items: [], manifests: []}});
        const split = paths.map((item) => splitMount(item.path));
        const mount = split[0]?.mount ?? "";
        if (split.some((item) => item.mount !== mount)) return Promise.resolve(fail("outside-root", "源与目标不在同一个挂载点"));
        const inners = split.map((item) => item.inner);
        return this.#inMount(operation, mount, signal, false, async () => this.#readOnlyRoot(), async (spec) => {
            for (const [index, inner] of inners.entries()) {
                const lexical = spec.authorize(caller, mount, paths[index]?.operation ?? operation, inner);
                if (lexical !== true) return fail(lexical, `${this.#address(mount === "" ? inner : `${mount}/${inner}`)}：${coded(spec, caller, mount, paths[index]?.operation ?? operation, inner, lexical)}`);
            }
            return null;
        }, async (target) => {
            if (target.opened === null) return fail("not-found", `${this.#address(mount)} 不存在`);
            if (signal.aborted) return fail("cancelled", "调用已取消");
            return await body(target, inners);
        });
    }

    /**
     * 挂载点上的公共步骤：在途计数、取声明、能力、挂载点声明、`check`（按字面路径授权）、借用（需要时建目录）、执行、
     * `root-gone` 时重开一次。执行完会建目录的请求叫醒等着这个挂载点的订阅。
     */
    async #inMount<T>(
        operation: SchemeOperation,
        mount: string,
        signal: AbortSignal,
        materialize: boolean,
        atRoot: (spec: MountedSchemeSpec) => Promise<ServerFilesResult<T>>,
        check: (spec: MountedSchemeSpec) => Promise<Fail | null>,
        body: (target: Target) => Promise<ServerFilesResult<T>>,
    ): Promise<ServerFilesResult<T>> {
        if (this.#stopping) return fail("unknown-scheme", `没有方案 ${this.#options.scheme}://`);
        this.#inFlight += 1;
        try {
            let spec: MountedSchemeSpec;
            try {
                spec = this.#options.spec();
            } catch {
                // 贡献已撤回（取实现抛 PluginStateError）：这一刻方案已经不在。
                return fail("unknown-scheme", `没有方案 ${this.#options.scheme}://`);
            }
            if (!spec.capabilities.includes(CAPABILITY[operation])) return fail("unsupported-capability", `${this.#options.scheme}:// 不支持${operation}`);
            if (mount === "") return await atRoot(spec);
            const declaration = await spec.mount(mount);
            if (declaration === null) return fail("not-found", `${this.#address(mount)} 不存在`);
            const denied = await check(spec);
            if (denied !== null) return denied;

            for (let attempt = 0; ; attempt += 1) {
                if (signal.aborted) return fail("cancelled", "调用已取消");
                const lease = await this.#borrow(mount, spec, declaration, materialize);
                if ("ok" in lease) return lease;
                let result: ServerFilesResult<T>;
                try {
                    result = await body({spec, mount, path: "", declaration, opened: lease.opened});
                } finally {
                    lease.release();
                }
                if (attempt === 0 && lease.opened !== null && !result.ok && result.code === "root-gone") {
                    lease.retire();
                    continue;
                }
                if (materialize) this.#wake(mount);
                return result;
            }
        } finally {
            this.#inFlight -= 1;
            if (this.#inFlight === 0) this.#drained?.();
        }
    }

    /**
     * 服务入口按真实路径再授权一次：已存在的目标解析链接，新建看父目录的真实路径加名字（见 `realPathFor`）。目标还不存在时这里
     * 判不了，交给执行层在选定落点时判（`#admit`）。
     */
    async #authorizeReal(target: Target, caller: SchemeCaller, operation: SchemeOperation, inner: string): Promise<Fail | null> {
        if (target.opened === null) return null;
        const real = await realPathFor(target.opened.root, operation, inner);
        if (real === null) return null;
        return this.#judgeReal(target, caller, operation, real, inner);
    }

    /**
     * 执行层的落点授权（`Admit`，docs/specs/workspace/resources.md 的“挂载方案”）：提交的文件、要建的上级目录、搬运与改名的目标在
     * 选定真实落点之后、动磁盘之前按这里判，执行时重新解析出的移动与改名的源也按这里判（各按自己的操作，同服务入口）。
     * 与服务入口的第二道用同一套判断（`#judgeReal`），授权规则只有一份。
     */
    #admit(target: Target, caller: SchemeCaller): Admit {
        return ({operation, realPath, requested, adds, directory}) => this.#judgeReal(target, caller, operation, realPath, requested, {adds: adds === true, directory: directory === true});
    }

    /**
     * 按真实位置判一次：先结构性保护（改动目录项本身与新建的操作，以及会新增目录项的写），再注册方的授权。失败说明写调用方的
     * 路径，真实位置不同时一并写出：经链接被拒时，调用方能对上是自己的哪一项。
     *
     * `adds`、`directory` 见 rooted.ts 的 `AdmitRequest`：带建上级目录在声明的子目录名上建出的就是那个目录本身，不算占名
     * （docs/specs/workspace/resources.md 的“挂载方案”；否则监视子目录不在随建目录里时，经文件服务再也建不出它）。
     */
    #judgeReal(target: Target, caller: SchemeCaller, operation: SchemeOperation, real: string, shown: string, kind: {readonly adds?: boolean; readonly directory?: boolean} = {}): Denied | null {
        // 结构性保护也按真实目录项判：`home/up` 是指向挂载点根的链接时，`home/up/home` 就是 `home` 本身。
        // 建出声明的子目录本身按原样比：大小写不同的名字在区分大小写的系统上是另一个目录，仍算占名（同 `#structural` 宁可多挡）。
        const itself = kind.directory === true && declaredDirectories(target.declaration).includes(real);
        if ((kind.adds === true || STRUCTURAL.has(operation)) && !itself) {
            const denied = this.#structural(target, [{operation: kind.adds === true ? "write" : operation, real, shown}]);
            if (denied !== null) return denied;
        }
        const granted = target.spec.authorize(caller, target.mount, operation, real);
        if (granted === true) return null;
        return {ok: false, code: granted, detail: this.#denial(target, real, shown, coded(target.spec, caller, target.mount, operation, real, granted))};
    }

    /** 拒绝的说明：`<调用方地址>（实际位置 <真实地址>）：<码>`，真实位置与调用方写的相同时不写括号。 */
    #denial(target: Target, real: string, shown: string, code: string): string {
        const address = (inner: string): string => this.#address(inner === "" ? target.mount : `${target.mount}/${inner}`);
        const at = real === shown ? "" : `（实际位置 ${address(real)}）`;
        return `${address(shown)}${at}：${code}`;
    }

    /** 挂载点里另一个位置的授权（改名的新名字、批量的每一项）：先按字面路径，再按真实路径。 */
    async #authorizeAt(target: Target, caller: SchemeCaller, operation: SchemeOperation, inner: string): Promise<Fail | null> {
        const lexical = target.spec.authorize(caller, target.mount, operation, inner);
        if (lexical !== true) return fail(lexical, `${this.#address(target.mount)}/${inner}：${coded(target.spec, caller, target.mount, operation, inner, lexical)}`);
        return this.#authorizeReal(target, caller, operation, inner);
    }

    /**
     * 结构性保护，不靠各方案的授权：挂载点本身、声明的 `ensure` 与 `watch` 子目录不能被改名、移动、删除，也不能被别的目录项
     * 占用名字。`profiles`、`temps` 对浏览器的授权全部放行，靠这一条挡住“删掉整个笔记目录”。
     *
     * 每一项带这次的操作（改动目录项本身的，或占名的新建与写）、要比对的路径与调用方写的路径；失败说明与授权拒绝同一个格式，
     * 后面按操作说明为什么不行。
     */
    #structural(target: Target, checks: ReadonlyArray<{readonly operation: SchemeOperation; readonly real: string; readonly shown: string}>): Denied | null {
        // 不分大小写比：在不区分大小写的文件系统（Windows、macOS 的缺省）上 `HOME` 就是 `home`，按字符串比会放过整个工作区的删除。
        // 区分大小写的系统上因此也挡住名叫 `HOME` 的普通目录，宁可多挡。
        const fold = (path: string): string => path.toLowerCase();
        const fixed = new Set(["", ...declaredDirectories(target.declaration)].map(fold));
        const hit = checks.find((check) => fixed.has(fold(check.real)));
        if (hit === undefined) return null;
        const what = hit.real === "" ? "挂载点本身" : "挂载点声明的子目录";
        return {ok: false, code: "permission-denied", detail: `${this.#denial(target, hit.real, hit.shown, "permission-denied")}（${what}，${STRUCTURAL_REASONS[hit.operation] ?? "不能改动"}）`};
    }

    #readOnlyRoot(): Promise<Fail> {
        return Promise.resolve(fail("permission-denied", `${this.#address("")} 是只读的目录`));
    }

    async #borrow(name: string, spec: MountedSchemeSpec, declaration: MountDeclaration, materialize: boolean): Promise<Lease | Fail> {
        for (;;) {
            const existing = this.#mounts.get(name);
            if (existing?.state === "closing") {
                await existing.closed;
                continue;
            }
            const mount = existing ?? this.#open(name, spec, declaration, materialize);
            mount.borrows += 1;
            mount.cancelIdle?.();
            mount.cancelIdle = null;
            const opened = await mount.ready;
            if (opened !== null && !("ok" in opened)) {
                let released = false;
                return {opened, mount, release: () => {
                    if (released) return;
                    released = true;
                    this.#release(name, mount);
                }, retire: () => this.#retire(name, mount)};
            }
            // 没打开（目录不存在或不可用）的挂载点不留在表里：别处（例如内核建会话目录）随后建了它，下一次请求就该看到。
            mount.borrows -= 1;
            if (this.#mounts.get(name) === mount && mount.borrows === 0) this.#mounts.delete(name);
            if (opened !== null) return opened;
            // 与一个不建目录的请求共用了这次打开：要建目录的请求自己再开一次。
            if (materialize && declaration.create && !mount.materializing) continue;
            return {opened: null, mount: null, release: () => undefined, retire: () => undefined};
        }
    }

    /** 目录被换掉的挂载点从表里摘下：之后的请求重新打开；它上面的订阅以 `root-gone` 结束；没人借用时立刻关闭。 */
    #retire(name: string, mount: Mount): void {
        if (mount.retired) return;
        mount.retired = true;
        if (this.#mounts.get(name) === mount) this.#mounts.delete(name);
        this.#options.record("info", "files.mount.reopened", `${this.#address(name)} 的目录被换掉，重新打开`, {scheme: this.#options.scheme, mount: name});
        const watch = this.#watches.get(name);
        if (watch?.lease?.mount === mount) this.#endWatch(watch, "root-gone");
        if (mount.borrows === 0) void this.#close(name, mount);
    }

    #open(name: string, spec: MountedSchemeSpec, declaration: MountDeclaration, materialize: boolean): Mount {
        const mount: Mount = {state: "opening", ready: Promise.resolve(null), materializing: materialize, borrows: 0, lastUsed: this.#options.clock.now(), closed: null, cancelIdle: null, retired: false};
        mount.ready = this.#openDirectory(name, declaration.container ?? spec.container, declaration, materialize).then((opened) => {
            if (opened !== null && !("ok" in opened)) mount.state = "open";
            return opened;
        }, (error: unknown) => {
            this.#options.record("warn", "files.mount.open-failed", `${this.#address(name)} 打开失败`, {scheme: this.#options.scheme, mount: name}, error);
            return fail("io-failed", `${this.#address(name)} 打开失败`);
        });
        this.#mounts.set(name, mount);
        this.#enforceLimit();
        return mount;
    }

    async #openDirectory(name: string, container: string, declaration: MountDeclaration, materialize: boolean): Promise<Opened | Fail | null> {
        const notDirectory = fail("not-a-directory", `${this.#address(name)} 不是普通目录`);
        const directory = declaration.directory ?? name;
        // 另给的目录名与监视目录只能是容器、挂载点下的一段：不让声明经 `..` 或分隔符指到别处。
        if (!singleSegment(directory) || (declaration.watch !== undefined && !singleSegment(declaration.watch))) return notDirectory;
        const path = join(container, directory);
        // 每次打开都核对容器与挂载点都是真实目录（不是链接）：`openRoot` 会解析整条路径，容器被换成链接时不能跟着打开到别处。
        // 只在受管容器下建一层：挂载点名是合法单段（注册表已核对），不会经链接建到别处。
        if ((await realDirectory(container)) !== "directory") return fail("root-gone", `${this.#options.scheme}:// 的容器目录不可用`);
        const present = await realDirectory(path);
        if (present === "other") return notDirectory;
        if (present === "missing") {
            if (!materialize || !declaration.create) return null;
            let made = true;
            try {
                await mkdir(path, {mode: 0o700});
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
                made = false;
            }
            if ((await realDirectory(path)) !== "directory") return notDirectory;
            // 根列出的条目可能随之变了（`temps://` 列已有临时目录的会话）。
            if (made) this.#rootChanged();
        }
        const report = (event: string, error: unknown): void => this.#options.record("warn", `files.${event}`, "文件保存的收尾出错", {scheme: this.#options.scheme}, error);
        const root = await openRoot(path, {controlDirectory: false, lockDirectory: join(this.#options.lockRoot, name), report});
        if ("ok" in root) return null;
        const record = this.#options.record;
        const diagnose = (event: string, detail: string, cause: string): void => record("warn", event, detail, {cause});
        const changes = createChangeHub({root, controlDirectory: false, clock: this.#options.clock, record, ...(declaration.watch === undefined ? {} : {watch: declaration.watch})});
        return {
            root,
            service: createFilesService({root, folderKinds: false, diagnose}),
            changes,
            context: {root, changes, diagnose, folderKinds: false},
            stopped: (operation, detail) => record("info", "files.batch.stopped", detail, {scheme: this.#options.scheme, operation}),
            scope: this.#options.scope,
        };
    }

    #release(name: string, mount: Mount): void {
        mount.borrows -= 1;
        mount.lastUsed = this.#options.clock.now();
        if (mount.borrows === 0 && mount.retired) {
            void this.#close(name, mount);
            return;
        }
        if (mount.borrows > 0 || mount.state !== "open") return;
        mount.cancelIdle = this.#options.clock.schedule(() => {
            mount.cancelIdle = null;
            if (mount.borrows === 0 && mount.state === "open" && this.#mounts.get(name) === mount) {
                // 借用或监视没还的挂载点永远走不到这里：排查泄漏时看它有没有出现。
                this.#options.record("info", "files.mount.idle-closed", `${this.#address(name)} 空闲，已关闭`, {scheme: this.#options.scheme, mount: name});
                void this.#close(name, mount);
            }
        }, IDLE_CLOSE_MS);
    }

    #enforceLimit(): void {
        if (this.#mounts.size <= MOUNT_SOFT_LIMIT) return;
        const idle = [...this.#mounts.entries()].filter(([, mount]) => mount.state === "open" && mount.borrows === 0).sort(([, a], [, b]) => a.lastUsed - b.lastUsed);
        for (const [name, mount] of idle) {
            if (this.#mounts.size <= MOUNT_SOFT_LIMIT) return;
            void this.#close(name, mount);
        }
        if (this.#mounts.size > MOUNT_SOFT_LIMIT) this.#options.record("info", "files.mount.over-limit", `${this.#options.scheme}:// 同时打开的挂载点超过 ${String(MOUNT_SOFT_LIMIT)} 个，都在使用`, {scheme: this.#options.scheme, open: this.#mounts.size});
    }

    #close(name: string, mount: Mount): Promise<void> {
        if (mount.closed !== null) return mount.closed;
        mount.state = "closing";
        mount.cancelIdle?.();
        mount.cancelIdle = null;
        mount.closed = (async () => {
            const opened = await mount.ready;
            if (opened !== null && !("ok" in opened)) opened.changes.close();
            if (this.#mounts.get(name) === mount) this.#mounts.delete(name);
        })();
        return mount.closed;
    }

    /**
     * 借用挂载点并开监视。目录（挂载点或监视目录）还不在、或监视开不起来时进入等待，不持有借用；激活途中被叫醒（`recheck`）
     * 时以等待结束就再试一次。返回时状态已定（`watching` 或 `waiting`，或订阅已被结束）。
     */
    async #activate(watch: MountWatch, spec: MountedSchemeSpec, declaration: MountDeclaration): Promise<void> {
        watch.attempt += 1;
        const attempt = watch.attempt;
        watch.state = "starting";
        watch.recheck = false;
        watch.directory = declaration.watch ?? null;
        const stale = (): boolean => watch.attempt !== attempt || this.#watches.get(watch.name) !== watch;
        const lease = await this.#borrow(watch.name, spec, declaration, false);
        if ("ok" in lease) {
            if (!stale()) this.#endWatch(watch, lease.code);
            return;
        }
        if (stale() || this.#stopping) {
            lease.release();
            return;
        }
        const opened = lease.opened;
        let watched = false;
        try {
            watched = opened !== null && (declaration.watch === undefined || (await realDirectory(join(opened.root.real, declaration.watch))) === "directory");
        } catch (error) {
            // 查不了监视目录（权限、I/O）：目录在、却跟踪不了，不是“还没建出来”。结束订阅并说明原因，不推 `ready` 装作在跟踪。
            lease.release();
            if (stale() || this.#stopping) return;
            this.#options.record("warn", "files.mount.watch-failed", `${this.#address(watch.name)} 的监视目录查看失败，结束订阅`, {scheme: this.#options.scheme, mount: watch.name}, error);
            this.#endWatch(watch, "io-failed");
            return;
        }
        if (stale() || this.#stopping) {
            lease.release();
            return;
        }
        // 查监视目录期间挂载点被摘下（目录被换掉）：不绑到旧挂载点上，按当前目录重来。
        if (lease.mount?.retired === true) {
            lease.release();
            watch.starting = this.#activate(watch, spec, declaration);
            await watch.starting;
            return;
        }
        if (opened !== null && watched) {
            const stop = new AbortController();
            try {
                opened.changes.subscribe((message) => this.#fromHub(watch, attempt, message), stop.signal);
                watch.state = "watching";
                watch.lease = lease;
                watch.stop = stop;
                watch.starting = null;
                return;
            } catch (error) {
                // 目录在、监视器开不起来（句柄用尽、权限）：同上，结束订阅。
                lease.release();
                this.#options.record("warn", "files.mount.watch-failed", `${this.#address(watch.name)} 无法监视，结束订阅`, {scheme: this.#options.scheme, mount: watch.name}, error);
                this.#endWatch(watch, "io-failed");
                return;
            }
        }
        lease.release();
        watch.state = "waiting";
        if (watch.recheck) {
            watch.starting = this.#activate(watch, spec, declaration);
            await watch.starting;
            return;
        }
        watch.starting = null;
    }

    /** 这里建出了目录：叫醒等着这个挂载点的订阅，开上监视后推 `resync`。激活途中的记下来，激活结束时再试。 */
    #wake(name: string): void {
        const watch = this.#watches.get(name);
        if (watch === undefined) return;
        if (watch.state === "starting") {
            watch.recheck = true;
            return;
        }
        if (watch.state !== "waiting") return;
        const spec = this.spec();
        if (spec === null) return;
        // 同步改成 starting：取声明的空档里再来的叫醒只记 `recheck`，不另开一次激活（两次激活会把前一份借用与监视丢在一边）。
        watch.state = "starting";
        watch.starting = (async () => {
            const declaration = await spec.mount(name);
            if (declaration === null || this.#stopping || this.#watches.get(name) !== watch) {
                if (watch.state === "starting") watch.state = "waiting";
                return;
            }
            await this.#activate(watch, spec, declaration);
            if (watch.state === "watching") this.#broadcast(watch, {kind: "resync"});
        })().catch((error: unknown) => this.#options.record("warn", "files.mount.watch-failed", `${this.#address(name)} 无法监视`, {scheme: this.#options.scheme, mount: name}, error));
    }

    /** 变更中心推来的消息：补上挂载点前缀、按订阅方过滤后转发；监视结束时按原因转入等待或结束订阅。 */
    #fromHub(watch: MountWatch, attempt: number, message: ChangesMessage): void {
        if (watch.attempt !== attempt) return;
        switch (message.kind) {
            case "ready":
                return;
            case "resync":
                return this.#broadcast(watch, message);
            case "batch": {
                const spec = this.spec();
                if (spec === null) return;
                for (const subscriber of watch.subscribers) {
                    const events = message.events.flatMap((event) => visibleEvent(event, (path) => spec.authorize(subscriber.caller, watch.name, "read", path) === true, watch.directory, watch.name));
                    if (events.length > 0) subscriber.push({kind: "batch", events});
                }
                return;
            }
            case "ended": {
                if (message.reason === "watch-gone") {
                    // 监视目录不在了、挂载点还在：回到等待，订阅方重列（目录现在是空的）。
                    this.#stopWatching(watch);
                    watch.state = "waiting";
                    this.#broadcast(watch, {kind: "resync"});
                    return;
                }
                const lease = watch.lease;
                this.#endWatch(watch, message.reason);
                if (message.reason === "root-gone") lease?.retire();
            }
        }
    }

    #broadcast(watch: MountWatch, message: ChangesMessage): void {
        for (const subscriber of [...watch.subscribers]) subscriber.push(message);
    }

    /** 关掉监视、还回借用；订阅方留着。 */
    #stopWatching(watch: MountWatch): void {
        watch.attempt += 1;
        watch.stop?.abort();
        watch.stop = null;
        const lease = watch.lease;
        watch.lease = null;
        lease?.release();
    }

    /** 结束这个挂载点上的全部订阅：推 `ended`，关监视、还借用。 */
    #endWatch(watch: MountWatch, reason: string): void {
        if (this.#watches.get(watch.name) === watch) this.#watches.delete(watch.name);
        this.#stopWatching(watch);
        watch.starting = null;
        const subscribers = [...watch.subscribers];
        watch.subscribers.clear();
        for (const subscriber of subscribers) subscriber.push({kind: "ended", reason});
    }

    #unsubscribe(watch: MountWatch, subscriber: Subscriber): void {
        if (!watch.subscribers.delete(subscriber) || watch.subscribers.size > 0) return;
        if (this.#watches.get(watch.name) === watch) this.#watches.delete(watch.name);
        this.#stopWatching(watch);
    }

    #rootChanged(): void {
        const roots = this.#roots;
        if (roots.subscribers.size === 0 || roots.cancelFlush !== null) return;
        roots.cancelFlush = this.#options.clock.schedule(() => {
            roots.cancelFlush = null;
            for (const push of [...roots.subscribers]) push({kind: "changed"});
        }, ROOT_BATCH_MS);
    }

    #unwatchRoot(): void {
        const roots = this.#roots;
        roots.cancelFlush?.();
        roots.cancelFlush = null;
        const unwatch = roots.unwatch;
        roots.unwatch = null;
        try {
            unwatch?.();
        } catch (error) {
            this.#options.record("warn", "files.scheme.watch-root-failed", `${this.#address("")} 撤掉根变化的订阅时出错`, {scheme: this.#options.scheme}, error);
        }
    }

    #address(path: string): string {
        return `${this.#options.scheme}://${path}`;
    }
}

function splitMount(path: string): {readonly mount: string; readonly inner: string} {
    const slash = path.indexOf("/");
    return slash < 0 ? {mount: path, inner: ""} : {mount: path.slice(0, slash), inner: path.slice(slash + 1)};
}

function singleSegment(name: string): boolean {
    return name !== "" && name !== "." && name !== ".." && !/[/\\]/u.test(name);
}

/**
 * 一条变更推给某个订阅方的样子：只推监视目录下的；路径补上挂载点前缀。改名的两端各自判读权限：只看得见新位置时当作
 * 新位置变了，只看得见旧位置时当作旧位置删了。判的是事件里的字面路径（常常已经不在），不再解析。
 */
function visibleEvent(event: FileChange, readable: (path: string) => boolean, watch: string | null, mount: string): FileChange[] {
    const inside = (path: string): boolean => watch === null || path === watch || path.startsWith(`${watch}/`);
    const shown = (path: string): boolean => inside(path) && readable(path);
    const prefixed = (path: string): string => `${mount}/${path}`;
    if (event.type !== "renamed") return shown(event.path) ? [{...event, path: prefixed(event.path)}] : [];
    const to = shown(event.path);
    const from = shown(event.from);
    if (to && from) return [{...event, path: prefixed(event.path), from: prefixed(event.from)}];
    const {from: _from, ...rest} = event;
    if (to) return [{...rest, type: "changed", path: prefixed(event.path)}];
    if (from) return [{...rest, type: "deleted", path: prefixed(event.from)}];
    return [];
}

/** 挂载点声明的子目录：随建的 `ensure` 与监视的 `watch`（结构性保护的对象，挂载点本身另算）。 */
function declaredDirectories(declaration: MountDeclaration): ReadonlyArray<string> {
    return [...(declaration.ensure ?? []), ...(declaration.watch === undefined ? [] : [declaration.watch])];
}

/** 目录项的类型，不跟随最后一段的链接。 */
async function realDirectory(path: string): Promise<"directory" | "missing" | "other"> {
    try {
        const info = await lstat(path);
        return info.isDirectory() ? "directory" : "other";
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return "missing";
        throw error;
    }
}

/**
 * 目标落在 `ensure` 的子目录下时，在打开的根里排他建这一层；已是文件或链接时不覆盖。这是注册方声明的随建目录，不是调用方的
 * 新建，不经授权与结构性保护。
 */
async function ensureDirectory(root: RootedRoot, inner: string, declaration: MountDeclaration): Promise<Fail | null> {
    const first = inner === "" ? "" : (inner.split("/")[0] as string);
    if (first === "" || !(declaration.ensure ?? []).includes(first)) return null;
    // 先经根解析这个位置：挂载点已打开着（热借用）时不再核对目录，根在请求之前被换掉（甚至换成指向别处的链接）也要在建之前
    // 认出来，按 `root-gone` 交回，由 `#inMount` 摘下重开；直接按 `root.real` 拼路径会经换上的链接建到别处。
    const slot = await root.resolveSlot(first);
    if ("ok" in slot) return fail(slot.code, slot.detail);
    const {absolute} = slot;
    const present = await realDirectory(absolute);
    if (present === "directory") return null;
    if (present === "other") return fail("not-a-directory", `${first} 不是目录`);
    try {
        await mkdir(absolute, {mode: 0o700});
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") return fail("io-failed", `无法建立 ${first}`);
    }
    return (await realDirectory(absolute)) === "directory" ? null : fail("not-a-directory", `${first} 不是目录`);
}

/**
 * 服务入口按真实路径授权要用的位置：已存在的目标解析链接；新建看父目录的真实路径加名字；删除、改名、移动作用于目录项本身，
 * 不跟随最后一段的链接（`home/` 里指向会话日志的链接可以删）。解析失败（不存在、越出根）时返回 null：越出根的交给操作本身
 * 报出确切的失败；写一个还不存在的文件、父目录还不存在的新建与搬运目标，这里判不了，交给执行层在选定落点时判（`Admit`）。
 */
async function realPathFor(root: RootedRoot, operation: SchemeOperation, inner: string): Promise<string | null> {
    if (inner === "") return "";
    if (operation === "create") {
        const slot = await root.resolveSlot(inner);
        return "ok" in slot ? null : slot.path;
    }
    if (operation === "delete" || operation === "rename" || operation === "move") {
        const entry = await root.resolveEntry(inner);
        return "ok" in entry ? null : entry.path;
    }
    const resolved = await root.resolve(inner);
    return "ok" in resolved ? null : resolved.realPath;
}

function emptyIfMountRoot(inner: string, declaration: MountDeclaration): ServerFilesResult<Listing> {
    // 挂载点的目录还没建：列出它（或它的 `ensure` 子目录）为空；更深的位置不存在。
    if (inner === "" || (declaration.ensure ?? []).includes(inner)) return {ok: true, value: {folder: "plain", contentRoot: null, entries: []}};
    return fail("not-found", `${inner} 不存在`);
}

export function validMountName(name: string): boolean {
    return name !== "" && !name.includes("/") && pathProblem(name) === null;
}
