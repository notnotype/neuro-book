/**
 * 浏览器里的文件客户端（`filesKey` 的门面，docs/specs/workspace/resources.md）：按地址选合同，本地方案用 `project://`、
 * `user://` 的合同，挂载方案用 `schemesFilesContract`；以原调用方的身份（`context.remote.on(调用方)`）经代理发出，提供者据此确定
 * 写入来源。结果原样带码：业务失败与路由层失败（目标不在、项目代次结束、写请求结果未知等）都不转成空结果。
 */

import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {RemoteFailure, RemoteFailureCode, RemoteResult, RemoteSubscribeOptions, RemoteSubscription} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";

import {encodedBytes, encodedTextBytes, FILES_FAILURES, rawUrlOf, MAX_OPERATION_ITEMS, parseFileAddress, projectFilesContract, schemesFilesContract, TEXT_BUDGET_BYTES, uploadUrlOf, userFilesContract, watchUnitKey} from "../shared/contracts";
import type {Baseline, BatchHandle, BatchResult, BatchTransfer, ChangesMessage, FileAddress, FilesFailureCode, FilesResult, FilesService, FindResult, FoundFiles, OperationDone, RootsMessage, Scheme, WatchMessage, WatchUnit} from "../shared/contracts";

import {isUploadServerFailure, UPLOAD_MAX_BYTES} from "../shared/upload";
import type {UploadResult, UploadServerFailure} from "../shared/upload";

type Remote = ActivationContext["remote"];

/** 一个调用方的文件客户端与它的释放：释放时撤回它还没释放的 `watch`。 */
export interface FilesFacade {
    readonly service: FilesService;
    release(): void;
}

/** `project` 是窗口绑定的作品与代次（字节地址要用）；没有绑定为 null。 */
/** 发 HTTP 请求的入口：浏览器里是全局 `fetch`；测试换成带真实服务端地址的。 */
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const defaultFetcher: Fetcher = (url, init) => fetch(url, init);

/**
 * 响应体里没有认得的码时按状态码兜底，显式列出：同一个状态在码表里有几个码，选哪个不靠书写顺序。路由自己回的 403 都带码；
 * 没有码的 403 是宿主分发层挡的（`Origin` 不被允许），当作“别的网页写入”。
 */
const FAILURE_OF_STATUS: Readonly<Record<number, UploadServerFailure>> = {
    400: "invalid-address",
    403: "cross-site",
    404: "not-found",
    409: "conflict",
    410: "generation-gone",
    413: "too-large",
    415: "unsupported-type",
    502: "unknown-outcome",
    503: "project-unavailable",
};

const failureOfStatus = (status: number): UploadServerFailure => FAILURE_OF_STATUS[status] ?? "io-failed";

/**
 * 上传：不发出的情形（没绑定项目、不是 `project://`、过大）在这里就返回；请求没有得到响应时，浏览器分不出“没连上”与“连接中途
 * 断了”，两者都是 `network`，调用方不要当成“一定没写”。调用方取消是 `cancelled`（图可能已经写下）。
 */
async function upload(fetcher: Fetcher, project: {readonly id: string; readonly generation: number} | null, address: string, body: Blob | Uint8Array, options: {readonly exists?: "fail" | "rename"; readonly signal?: AbortSignal} | undefined): Promise<UploadResult> {
    const url = uploadUrlOf(address, project, options?.exists);
    if (url === null) return {ok: false, code: "unavailable", detail: "没有绑定作品，或地址不是 project://"};
    const size = body instanceof Blob ? body.size : body.byteLength;
    if (size > UPLOAD_MAX_BYTES) return {ok: false, code: "too-large", detail: `图片至多 ${String(UPLOAD_MAX_BYTES)} 字节`};
    let response: Response;
    try {
        response = await fetcher(url, {method: "PUT", body: body as RequestInit["body"], ...(options?.signal === undefined ? {} : {signal: options.signal})});
    } catch (error) {
        if (options?.signal?.aborted === true) return {ok: false, code: "cancelled", detail: "已取消，图片可能已经写入作品"};
        return {ok: false, code: "network", detail: error instanceof Error ? error.message : "没有得到响应"};
    }
    // 响应头到了之后才取消或断开：读不到响应体。201 的话图已经写下，不能报成别的写入失败。
    const text = await response.text().catch(() => null);
    if (text === null && response.ok) {
        return options?.signal?.aborted === true ? {ok: false, code: "cancelled", detail: "已取消，图片可能已经写入作品"} : {ok: false, code: "network", detail: "读响应时连接断了，图片可能已经写入作品"};
    }
    let parsed: unknown = null;
    try {
        parsed = JSON.parse(text ?? "");
    } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
    }
    if (response.status === 201 && typeof parsed === "object" && parsed !== null && typeof (parsed as {address?: unknown}).address === "string") {
        return {ok: true, address: (parsed as {address: string}).address, renamed: (parsed as {renamed?: unknown}).renamed === true};
    }
    // 2xx 而响应体不认得：图已经写下，地址不知道。
    if (response.ok) return {ok: false, code: "unknown-outcome", detail: "上传成功，但响应里没有地址"};
    const failure = typeof parsed === "object" && parsed !== null ? (parsed as {error?: {code?: unknown; message?: unknown}}).error : undefined;
    const code = isUploadServerFailure(failure?.code) ? failure.code : failureOfStatus(response.status);
    return {ok: false, code, detail: typeof failure?.message === "string" ? failure.message : `HTTP ${String(response.status)}`};
}

export function createFilesClient(remote: Remote, consumer: ConsumerIdentity, watches: WatchRegistry, project: {readonly id: string; readonly generation: number} | null, fetcher: Fetcher = defaultFetcher): FilesFacade {
    // 两份本地合同的方法相同；按方案分开取，客户端类型才精确。
    const client = (scheme: Scheme) => (scheme === "project" ? remote.on(consumer).use(projectFilesContract) : remote.on(consumer).use(userFilesContract));
    const mounted = () => remote.on(consumer).use(schemesFilesContract);
    const releases = new Set<() => void>();
    const signalOf = (options: {readonly signal?: AbortSignal} | undefined) => (options?.signal === undefined ? {} : {signal: options.signal});
    /**
     * 一个地址的请求：解析后按 `kind` 交给对应的一支。挂载方案的根是虚拟目录，只有 `atRoot` 给了的方法能用它，否则为
     * `unsupported`；`mounted` 不给时这个方法挂载方案没有（活页夹与内容文件夹的方法）。
     */
    const route = async <T>(address: string, calls: {
        readonly local: (files: ReturnType<typeof client>, path: string) => Promise<RemoteResult<T, RemoteFailureCode | FilesFailureCode>>;
        readonly mounted?: (files: ReturnType<typeof mounted>, scheme: string, path: string) => Promise<RemoteResult<T, RemoteFailureCode | FilesFailureCode>>;
    }): Promise<FilesResult<T>> => {
        const parsed = parseFileAddress(address);
        if (!parsed.ok) return parsed;
        const target = parsed.address;
        let result: RemoteResult<T, RemoteFailureCode | FilesFailureCode>;
        switch (target.kind) {
            case "local":
                result = await calls.local(client(target.resource.scheme), target.resource.path);
                break;
            case "mounted":
                if (calls.mounted === undefined) return {ok: false, code: "unsupported", detail: `${address} 所在的方案不支持这个操作`};
                if (target.mount === "") return {ok: false, code: "unsupported", detail: `${target.scheme}:// 的根是虚拟目录`};
                result = await calls.mounted(mounted(), target.scheme, target.path);
                break;
        }
        return result.ok ? result : fromRemote(result);
    };
    const operate = (address: string, local: (files: ReturnType<typeof client>, path: string) => Promise<RemoteResult<OperationDone, RemoteFailureCode | FilesFailureCode>>, onMounted?: (files: ReturnType<typeof mounted>, scheme: string, path: string) => Promise<RemoteResult<OperationDone, RemoteFailureCode | FilesFailureCode>>): Promise<FilesResult<OperationDone>> => route(address, onMounted === undefined ? {local} : {local, mounted: onMounted});
    /**
     * 一次批量：先核对方案，按客户端生成的操作 id 构造出要发出的完整请求，核对它编码后的大小，再发出这同一个请求；句柄的
     * `cancel` 带着同一个 id 与方案发往同一个提供者。核对不过时不发出，`cancel` 回答没有命中。
     */
    const batch = <I>(addresses: ReadonlyArray<string>, perItem: number, build: (operation: string, paths: ReadonlyArray<string>) => I, send: {
        readonly local: (files: ReturnType<typeof client>, input: I) => Promise<RemoteResult<BatchResult, RemoteFailureCode | FilesFailureCode>>;
        readonly mounted: (files: ReturnType<typeof mounted>, input: I & {readonly scheme: string}) => Promise<RemoteResult<BatchResult, RemoteFailureCode | FilesFailureCode>>;
    }): BatchHandle => {
        const checked = sameScheme(addresses, MAX_OPERATION_ITEMS * perItem);
        const refused = (failure: Extract<FilesResult<never>, {readonly ok: false}>): BatchHandle => ({result: Promise.resolve(failure), cancel: () => Promise.resolve({ok: true, value: {found: false}})});
        if (!checked.ok) return refused(checked);
        const operation = crypto.randomUUID();
        const input = build(operation, checked.paths);
        const scheme = checked.scheme;
        const full = scheme.kind === "local" ? input : {...input, scheme: scheme.scheme};
        if (encodedBytes(full) > TEXT_BUDGET_BYTES) return refused(tooLarge);
        const settle = (result: RemoteResult<BatchResult, RemoteFailureCode | FilesFailureCode>): FilesResult<BatchResult> => (result.ok ? result : fromRemote(result));
        if (scheme.kind === "local") {
            const files = client(scheme.scheme);
            return {
                result: send.local(files, input).then(settle),
                cancel: async () => {
                    const result = await files.cancel({operation});
                    return result.ok ? result : fromRemote(result);
                },
            };
        }
        const files = mounted();
        return {
            result: send.mounted(files, {...input, scheme: scheme.scheme}).then(settle),
            cancel: async () => {
                const result = await files.cancel({operation});
                return result.ok ? result : fromRemote(result);
            },
        };
    };
    /** 这个调用方的订阅：门面释放时一起撤回。 */
    const own = (release: () => void): (() => void) => {
        const once = (): void => {
            if (releases.delete(once)) release();
        };
        releases.add(once);
        return once;
    };
    const service: FilesService = {
        list: async (address, options) => {
            const parsed = parseFileAddress(address);
            if (!parsed.ok) return parsed;
            const target = parsed.address;
            switch (target.kind) {
                case "local": {
                    const result = await client(target.resource.scheme).list({path: target.resource.path}, signalOf(options));
                    return result.ok ? result : fromRemote(result);
                }
                case "mounted": {
                    if (target.mount === "") return {ok: false, code: "unsupported", detail: `${target.scheme}:// 的根是虚拟目录，用 listRoot`};
                    const result = await mounted().list({scheme: target.scheme, path: target.path}, signalOf(options));
                    if (!result.ok) return fromRemote(result);
                    // 挂载点里的位置都是真实目录。
                    return "kind" in result.value ? {ok: false, code: "unsupported", detail: `${address} 是虚拟目录`} : {ok: true, value: result.value};
                }
            }
        },
        listRoot: async (scheme, options) => {
            const result = await mounted().list({scheme, path: ""}, signalOf(options));
            if (!result.ok) return fromRemote(result);
            return "kind" in result.value ? {ok: true, value: result.value} : {ok: false, code: "unsupported", detail: `${scheme}:// 的根不是虚拟目录`};
        },
        find: async (directory, query, options) => {
            const parsed = parseFileAddress(directory);
            if (!parsed.ok) return parsed;
            const target = parsed.address;
            const limit = options?.limit;
            const signal = signalOf(options);
            const found = (scheme: string, result: RemoteResult<FindResult, RemoteFailureCode | FilesFailureCode>): FilesResult<FoundFiles> => {
                if (!result.ok) return fromRemote(result);
                return {ok: true, value: {truncated: result.value.truncated, items: result.value.items.map((item) => ({address: `${scheme}://${item.path}`, name: item.name, ...(item.title === undefined ? {} : {title: item.title})}))}};
            };
            switch (target.kind) {
                case "local":
                    if (target.resource.path !== "") return {ok: false, code: "unsupported", detail: `${directory}：本地方案只能从根找`};
                    return found(target.resource.scheme, await client(target.resource.scheme).find({query, ...(limit === undefined ? {} : {limit})}, signal));
                case "mounted":
                    if (target.mount === "") return {ok: false, code: "unsupported", detail: `${target.scheme}:// 的根是虚拟目录，从一个挂载点里找`};
                    return found(target.scheme, await mounted().find({scheme: target.scheme, path: target.path, query, ...(limit === undefined ? {} : {limit})}, signal));
            }
        },
        schemes: async () => {
            const result = await mounted().schemes({});
            return result.ok ? result : fromRemote(result);
        },
        watchSchemes: (listener) => own(watches.addSchemes(listener)),
        watchRoot: (scheme, listener) => own(watches.addRoot(scheme, listener)),
        read: (address, options) => route(address, {
            local: (files, path) => files.read({path}, signalOf(options)),
            mounted: (files, scheme, path) => files.read({scheme, path}, signalOf(options)),
        }),
        write: async (address, text, baseline) => {
            // 超过一条 RPC 消息的保存会被断开连接、成为结果未知：在发出前拒绝。
            if (encodedTextBytes(text) > TEXT_BUDGET_BYTES) return parseFileAddress(address).ok ? {ok: false, code: "too-large", detail: `${address} 的正文超过上限`} : {ok: false, code: "invalid-address", detail: `${address} 不是合法的地址`};
            return route(address, {
                local: (files, path) => files.write({path, text, baseline}),
                mounted: (files, scheme, path) => files.write({scheme, path, text, baseline}),
            });
        },
        realPath: async (address) => {
            const result = await route(address, {
                local: (files, path) => files.realPath({path}),
                mounted: (files, scheme, path) => files.realPath({scheme, path}),
            });
            return result.ok ? {ok: true, value: result.value.path} : result;
        },
        identify: async (addresses) => {
            const batch = sameScheme(addresses);
            if (!batch.ok) return batch;
            const input = {paths: [...batch.paths]};
            if (encodedBytes(input) > TEXT_BUDGET_BYTES) return tooLarge;
            const {scheme} = batch;
            const result = scheme.kind === "local" ? await client(scheme.scheme).identify(input) : await mounted().identify({scheme: scheme.scheme, ...input});
            return result.ok ? result : fromRemote(result);
        },
        create: (address, kind, options) => operate(address, (files, path) => files.create({path, kind, ...(options?.before === undefined ? {} : {before: options.before})}), (files, scheme, path) => files.create({scheme, path, kind})),
        createContent: (address) => operate(address, (files, path) => files.createContent({path})),
        rename: (address, name, options) => operate(address, (files, path) => files.rename({path, name, ...(options?.expected === undefined ? {} : {expected: options.expected})}), (files, scheme, path) => files.rename({scheme, path, name, ...(options?.expected === undefined ? {} : {expected: options.expected})})),
        convert: (address, to, options) => operate(address, (files, path) => files.convert({path, to, ...(options?.expected === undefined ? {} : {expected: options.expected})})),
        reorder: async (directory, names) => {
            if (names.length > MAX_OPERATION_ITEMS) return tooLarge;
            return operate(directory, async (files, path) => {
                const input = {directory: path, names: [...names]};
                return encodedBytes(input) > TEXT_BUDGET_BYTES ? {ok: false, code: "too-large", detail: {detail: TOO_LARGE}} : files.reorder(input);
            });
        },
        display: (address, display) => operate(address, (files, path) => files.display({path, ...(display.title === undefined ? {} : {title: display.title}), ...(display.icon === undefined ? {} : {icon: display.icon})})),
        include: (address, options) => operate(address, (files, path) => files.include({path, ...(options?.before === undefined ? {} : {before: options.before})})),
        drop: (address) => operate(address, (files, path) => files.drop({path})),
        // 挂载方案的移动没有“放到清单里哪一项之前”：那里没有内容文件夹。
        move: (items) => batch(items.flatMap((item) => [item.source, item.target]), 2, (operation, paths) => transferInput(operation, items, paths, true), {local: (files, input) => files.move(input), mounted: (files, input) => files.move({scheme: input.scheme, operation: input.operation, items: input.items.map(({before: _before, ...item}) => item)})}),
        copy: (items) => batch(items.flatMap((item) => [item.source, item.target]), 2, (operation, paths) => transferInput(operation, items, paths, false), {local: (files, input) => files.copy(input), mounted: (files, input) => files.copy(input)}),
        delete: (items) => batch(items.map((item) => item.address), 1, (operation, paths) => ({operation, items: items.map((item, at) => ({path: paths[at] as string, ...(item.expected === undefined ? {} : {expected: item.expected})}))}), {local: (files, input) => files.delete(input), mounted: (files, input) => files.delete(input)}),
        watch: (unit, listener) => own(watches.add(unit, listener)),
        rawUrl: (address) => rawUrlOf(address, project),
        upload: (address, body, options) => upload(fetcher, project, address, body, options),
    };
    return {
        service,
        release: () => {
            for (const release of [...releases]) release();
        },
    };
}

type Listener = (message: WatchMessage) => void;

/** 一个监听者；释放即置为不活跃，之后包括结束广播在内的投递都跳过它。 */
interface Entry<M> {
    readonly listener: (message: M) => void;
    active: boolean;
}

export interface WatchRegistry {
    /** 加一个监听者；返回它的释放函数（幂等）。 */
    add(unit: WatchUnit, listener: Listener): () => void;
    /** 挂载方案根的变化（`roots` 事件）。 */
    addRoot(scheme: string, listener: (message: RootsMessage) => void): () => void;
    /** 方案集合的变化（`schemesChanged` 事件）。 */
    addSchemes(listener: () => void): () => void;
    /** 入口停止：撤回全部订阅，不再回调。 */
    close(): void;
}

/**
 * 一个窗口里的订阅：同一单位只有一条远程订阅，以 `nbook.files` 自己的身份建立（读不需要区分调用方），多个监听者共享它。第一个
 * 监听者到来时建立，最后一个释放时撤回；`ended`（建立失败、提供方结束、内核结束订阅）广播给当时的全部监听者后清空，之后再订阅会
 * 重新建立。同一项目代次内重连由内核重建订阅，这里收到 `onResync` 转成 `resync`（根与方案集合的订阅转成 `changed`：重取即可）。
 *
 * 单位：本地方案按整个根；挂载方案按挂载点（两个展开着的会话各一条，互不影响）；挂载方案的根与方案集合各一条。
 */
export function createWatchRegistry(remote: Remote, report: (error: unknown) => void): WatchRegistry {
    const changes = new Map<string, UnitWatch<ChangesMessage>>();
    const roots = new Map<string, UnitWatch<RootsMessage>>();
    let schemes: UnitWatch<RootsMessage> | null = null;
    const all = (): {close(): void}[] => [...changes.values(), ...roots.values(), ...(schemes === null ? [] : [schemes])];
    const ofUnit = (unit: WatchUnit): UnitWatch<ChangesMessage> => {
        const key = watchUnitKey(unit);
        let found = changes.get(key);
        if (found === undefined) {
            const subscribe: Subscribe<ChangesMessage> = unit.kind === "mounted"
                ? (onMessage, options) => remote.use(schemesFilesContract).events.changes.subscribe({scheme: unit.scheme, mount: unit.mount}, onMessage, options)
                : unit.scheme === "project"
                    ? (onMessage, options) => remote.use(projectFilesContract).events.changes.subscribe({}, onMessage, options)
                    : (onMessage, options) => remote.use(userFilesContract).events.changes.subscribe({}, onMessage, options);
            found = new UnitWatch(subscribe, {kind: "resync"}, report);
            changes.set(key, found);
        }
        return found;
    };
    const ofRoot = (scheme: string): UnitWatch<RootsMessage> => {
        let found = roots.get(scheme);
        if (found === undefined) {
            found = new UnitWatch<RootsMessage>((onMessage, options) => remote.use(schemesFilesContract).events.roots.subscribe({scheme}, onMessage, options), {kind: "changed"}, report);
            roots.set(scheme, found);
        }
        return found;
    };
    return {
        add: (unit, listener) => ofUnit(unit).add(listener),
        addRoot: (scheme, listener) => ofRoot(scheme).add(listener),
        addSchemes: (listener) => {
            schemes ??= new UnitWatch<RootsMessage>((onMessage, options) => remote.use(schemesFilesContract).events.schemesChanged.subscribe({}, () => onMessage({kind: "changed"}), options), {kind: "changed"}, report);
            return schemes.add((message) => {
                if (message.kind === "changed") listener();
            });
        },
        close: () => {
            for (const watch of all()) watch.close();
        },
    };
}

type Subscribe<M> = (onMessage: (message: M) => void, options: RemoteSubscribeOptions) => Promise<RemoteResult<RemoteSubscription>>;

/** 订阅消息的共同形状：先 `ready`，提供方结束时 `ended`。 */
type UnitMessage = {readonly kind: "ready"} | {readonly kind: "ended"; readonly reason: string} | {readonly kind: string};

class UnitWatch<M extends UnitMessage> {
    readonly #subscribe: Subscribe<M>;
    /** 重连后补发给监听者的消息：变更订阅是 `resync`，根与方案集合是 `changed`。 */
    readonly #resync: M;
    readonly #report: (error: unknown) => void;
    readonly #listeners = new Set<Entry<M>>();
    #subscription: RemoteSubscription | null = null;
    #establishing = false;
    #ready = false;
    /** 每次撤回或结束加一：之前那次建立迟到的结果与消息据此丢掉。 */
    #round = 0;
    #closed = false;

    constructor(subscribe: Subscribe<M>, resync: M, report: (error: unknown) => void) {
        this.#subscribe = subscribe;
        this.#resync = resync;
        this.#report = report;
    }

    add(listener: (message: M) => void): () => void {
        if (this.#closed) return () => undefined;
        // 同一个函数加两次也是两个监听者：各自释放。
        const entry: Entry<M> = {listener, active: true};
        this.#listeners.add(entry);
        if (this.#subscription === null && !this.#establishing) void this.#establish();
        else if (this.#ready) this.#deliver(entry, {kind: "ready"} as M);
        return () => this.#remove(entry);
    }

    close(): void {
        this.#closed = true;
        for (const entry of this.#listeners) entry.active = false;
        this.#listeners.clear();
        this.#reset();
    }

    #remove(entry: Entry<M>): void {
        entry.active = false;
        if (!this.#listeners.delete(entry) || this.#listeners.size > 0) return;
        this.#reset();
    }

    async #establish(): Promise<void> {
        this.#establishing = true;
        const round = this.#round;
        const result = await this.#subscribe((message) => {
            if (round === this.#round) this.#receive(message);
        }, {
            onResync: () => {
                if (round === this.#round) this.#broadcast(this.#resync);
            },
            onEnd: (reason) => {
                if (round === this.#round) this.#end(reason);
            },
        });
        this.#establishing = false;
        if (round !== this.#round) {
            // 建立期间最后一个监听者已经释放（或已结束）：撤回这次刚建好的订阅。
            if (result.ok) result.value.release();
            if (this.#listeners.size > 0 && !this.#closed) void this.#establish();
            return;
        }
        if (result.ok) this.#subscription = result.value;
        else this.#end(result.code);
    }

    #receive(message: M): void {
        if (message.kind === "ended") {
            this.#end((message as {readonly reason: string}).reason);
            return;
        }
        if (message.kind === "ready") this.#ready = true;
        this.#broadcast(message);
    }

    #end(reason: string): void {
        const ended = [...this.#listeners];
        this.#listeners.clear();
        this.#reset();
        // 一个监听者在自己的 `ended` 回调里释放了别的：被释放的不再回调。
        for (const entry of ended) {
            this.#deliver(entry, {kind: "ended", reason} as M);
            entry.active = false;
        }
    }

    #reset(): void {
        this.#round += 1;
        this.#ready = false;
        this.#subscription?.release();
        this.#subscription = null;
    }

    #broadcast(message: M): void {
        // 前一个监听者的回调里可能释放了后面的：`#deliver` 跳过已释放的。
        for (const entry of [...this.#listeners]) this.#deliver(entry, message);
    }

    #deliver(entry: Entry<M>, message: M): void {
        if (!entry.active) return;
        try {
            entry.listener(message);
        } catch (error) {
            this.#report(error);
        }
    }
}

const BUSINESS: ReadonlySet<string> = new Set(FILES_FAILURES);

const TOO_LARGE = "超过一次请求的上限";
const tooLarge = {ok: false, code: "too-large", detail: TOO_LARGE} as const;

/** 移动与复制的请求：`paths` 是源与目标交替的方案内路径；`placed` 为移动，才带 `before`（复制的合同没有这个字段）。 */
function transferInput(operation: string, items: ReadonlyArray<BatchTransfer>, paths: ReadonlyArray<string>, placed: boolean) {
    return {
        operation,
        items: items.map((item, at) => ({
            source: paths[2 * at] as string,
            target: paths[2 * at + 1] as string,
            ...(item.expected === undefined ? {} : {expected: item.expected}),
            ...(placed && item.before !== undefined ? {before: item.before} : {}),
        })),
    };
}

/**
 * 一组地址：必须同一方案（只支持方案内的操作），项数有上限。编码后的大小由调用方对要发出的完整请求核对：超过一条 RPC
 * 消息的请求会被断开连接、写请求成为结果未知（docs/specs/workspace/files.md 的“大小上限”）。
 */
/** 一组地址所在的方案：本地方案，或某个挂载方案（是否在同一挂载点由服务端判，不在时为 `outside-root`）。 */
type BatchScheme = {readonly kind: "local"; readonly scheme: Scheme} | {readonly kind: "mounted"; readonly scheme: string};

export function sameScheme(addresses: ReadonlyArray<string>, limit = MAX_OPERATION_ITEMS): {readonly ok: true; readonly scheme: BatchScheme; readonly paths: string[]} | Extract<FilesResult<never>, {readonly ok: false}> {
    if (addresses.length === 0) return {ok: false, code: "invalid-address", detail: "没有给出任何地址"};
    if (addresses.length > limit) return {ok: false, code: "too-large", detail: `一次最多 ${String(MAX_OPERATION_ITEMS)} 项`};
    const paths: string[] = [];
    let scheme: BatchScheme | null = null;
    for (const address of addresses) {
        const parsed = parseFileAddress(address);
        if (!parsed.ok) return parsed;
        const next: BatchScheme = parsed.address.kind === "local" ? {kind: "local", scheme: parsed.address.resource.scheme} : {kind: "mounted", scheme: parsed.address.scheme};
        if (scheme !== null && (scheme.kind !== next.kind || scheme.scheme !== next.scheme)) return {ok: false, code: "invalid-address", detail: "一次操作的地址必须在同一个方案里"};
        if (parsed.address.kind === "mounted" && parsed.address.mount === "") return {ok: false, code: "unsupported", detail: `${address} 是虚拟目录`};
        scheme = next;
        paths.push(parsed.address.kind === "local" ? parsed.address.resource.path : parsed.address.path);
    }
    return {ok: true, scheme: scheme as BatchScheme, paths};
}

/** 业务失败的详情已由内核按合同的 schema 校验过（`{detail}`，冲突另带 `current`）。 */
function fromRemote(failure: RemoteFailure<RemoteFailureCode | FilesFailureCode>): FilesResult<never> {
    if (BUSINESS.has(failure.code)) {
        const detail = failure.detail as {readonly detail: string; readonly current?: Baseline};
        return {ok: false, code: failure.code, detail: detail.detail, ...(detail.current === undefined ? {} : {current: detail.current})};
    }
    const reason = typeof failure.detail === "string" ? failure.detail : failure.cause === undefined ? failure.code : `${failure.code}（${failure.cause}）`;
    return {ok: false, code: failure.code, detail: reason, ...(failure.cause === undefined ? {} : {cause: failure.cause})};
}
