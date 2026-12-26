/**
 * 会话的资源视图（docs/specs/agent/resources.md）：单数地址的改写，与经写入接口的读写（注明代表这个会话，输出 10）。
 * 也给内核的资源接口（`SessionEnv.resources`）用。权限由文件服务按调用方（挂载方案的授权）判定，这里不另判。
 *
 * 它只在 `nbook.agent` 里按内核给的会话上下文构造：会话 id 与当前 Profile 来自内核，所以 Files 收到的“代表哪个会话”可信。
 * 若经共享的 `AgentService` 交出构造函数，任何依赖 `agentKey` 的插件都能自填会话 id 替别的会话读写。
 */

import {randomUUID} from "node:crypto";

import type {ToolSessionContext} from "@notnotype/nb-harness/kernel/contracts";
import {decodeText, isLocalPath} from "@notnotype/nb-harness/kit/files";
import type {FileResult, SessionFiles, SessionFilesFactory, SessionLayout} from "@notnotype/nb-harness/kit/files";
import {expandLocalPath, localPaths} from "@notnotype/nb-harness/kit/files/absolute";
import type {LocalPaths} from "@notnotype/nb-harness/kit/files/absolute";

import {baselineOf, parseAddress, pathProblem, renderVirtual} from "nbook/plugins/files/shared/contracts";
import type {CallOptions, Listing, ServerFilesResult, VirtualListing, WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {agentGlobalAddress} from "../shared/addresses";
import {ownerRootAddress, ownLayoutOf} from "../shared/owner-roots";
import type {OwnerRoots} from "../shared/owner-roots";
import type {Expanded, SessionArtifacts, SessionCalls, SessionResources} from "../shared/resources";
import {HOST_WRITTEN} from "./host-written";
import type {ProjectNames} from "./project-names";

const join = (base: string, path: string): string => (path === "" ? base : `${base}/${path}`);

/**
 * `toolId`：构造它的工具，作 `call(ctx)` 的分组缺省标题；内核的资源接口不属于哪个工具，为 null。`roots`：入口激活时挑出的归属插件登记
 * （resources.md 输出 22）；同一会话的工具、内核资源接口、审批钩子与预览都要传同一份，同一个地址才改写成同一个全局地址。`names` 是同一份
 * 登记表的短名，每次改写时现查、不在这里存一份（resources.md 输出 1）。
 */
export function sessionResources(files: WorkspaceFiles, context: ToolSessionContext, toolId: string | null, roots: OwnerRoots, names: ProjectNames): SessionResources {
    const expand = (address: string): Expanded => {
        // 指向作品里的绝对路径改写成作品地址：写锁、来源、`.nbook/` 保护与 `project://` 的规则对两种写法一样（输出 25）。
        if (isLocalPath(address)) {
            const local = expandLocalPath(address);
            if (!local.ok) return {ok: false, code: "invalid-address", detail: local.detail};
            const inside = names.locate(local.address);
            return {ok: true, address: inside === null || pathProblem(inside.inner) !== null ? local.address : join(`projects://${inside.project}`, inside.inner)};
        }
        const parsed = parseAddress(address);
        if (!parsed.ok) return parsed;
        const {scheme, path} = parsed.address;
        if (scheme === "project") {
            if (context.project === undefined) return {ok: false, code: "no-project", detail: "这个会话不属于任何作品，project:// 不可用"};
            return {ok: true, address: join(`projects://${context.project}`, path)};
        }
        // 审批按改写后的字符串比规则与免问的根（permissions.md 输出 8）：本书的短名写法若不换成 id，`project://` 的规则就拦不住它。
        // 短名每次现查：工具的视图按会话活着，审批每次调用现建视图，两边若各存一份，作品移出再加回换了短名后会判到不同的书。
        if (scheme === "projects" && context.project !== undefined) {
            const slash = path.indexOf("/");
            if ((slash < 0 ? path : path.slice(0, slash)) === names.nameOf(context.project)) return {ok: true, address: join(`projects://${context.project}`, slash < 0 ? "" : path.slice(slash + 1))};
        }
        // 只给地址、不给权限：能不能写由登记的方案的授权判；方案此刻不在时照样改写，请求得 `unknown-scheme`（输出 22）。
        const owned = ownerRootAddress(scheme, path, context.owner, roots);
        if (owned !== null) return owned;
        return {ok: true, address: agentGlobalAddress(scheme, path, {sessionId: context.sessionId, profile: context.profile}) ?? address};
    };

    const self = {session: context.sessionId, profile: context.profile};
    const locals = localPaths({guard: async (real, address, access) => ((await names.protects(real, access)) ? {ok: false, code: "protected-path", detail: `${address} 在作品的控制目录 .nbook/ 里，文件工具不改它`} : null)});
    const view: View = {expand, project: context.project, locals};
    return {
        expand,
        ...bind(files, view, {agent: self}, undefined),
        call: (call, info) => {
            // 分组在第一次用到时建一次，这次调用里的全部写入共用它。代码里调的工具（`within`，resources.md 输出 17）按父调用共用
            // 一个组：一段 eval 里的十次写入是一次操作；来源条目仍是各自的嵌套调用。
            const within = call.within;
            let grouped: Promise<WorkspaceFiles> | null = null;
            const scoped = (): Promise<WorkspaceFiles> => {
                if (within !== undefined) return nestedGroup(`${context.sessionId}/${within.invocation}`, () => files.group({title: within.tool}, async (group) => group));
                return (grouped ??= files.group({title: info?.title ?? toolId ?? "Agent", ...(info?.note === undefined ? {} : {note: info.note})}, async (group) => group));
            };
            return bind(lazy(scoped), view, {agent: {...self, entry: call.invocation}}, call.signal);
        },
    };
}

/**
 * 父调用（eval 的一次执行）到它的嵌套写入共用的组。每个工具各有一份资源视图，组得放在它们之外；按“会话/父调用”记，只留最近的
 * 一批：父调用活不过它的运行，旧的组不会再有人要。
 */
const NESTED_GROUP_LIMIT = 256;
const nestedGroups = new Map<string, Promise<WorkspaceFiles>>();
function nestedGroup(key: string, open: () => Promise<WorkspaceFiles>): Promise<WorkspaceFiles> {
    let group = nestedGroups.get(key);
    if (group === undefined) {
        group = open();
        nestedGroups.set(key, group);
        if (nestedGroups.size > NESTED_GROUP_LIMIT) nestedGroups.delete(nestedGroups.keys().next().value!);
    }
    return group;
}

/**
 * 宿主写全文（docs/specs/agent/resources.md 输出 11）。不带 `as`：来源是 `nbook.agent` 自己，绕开的是 Agent 不能写 `artifacts/` 的
 * 规则。单数地址只有资源视图认，所以这里拼全局地址。文件名不用工具调用 id：它只保证同一条回复里不重复，换一次请求就可能再出现。
 */
export function sessionArtifacts(files: WorkspaceFiles, context: ToolSessionContext): SessionArtifacts {
    return {
        save: async (label, write) => {
            if (label === "" || label === "." || label === ".." || /[/\\]/u.test(label)) return {ok: false, code: "invalid-address", detail: `artifact label must be a single segment: ${label}`};
            const address = `sessions://${context.sessionId}/home/artifacts/${label}-${randomUUID()}.log`;
            const saved = await files.stage(address, write, {expect: "absent", createParents: true});
            return saved.ok ? {ok: true, value: {address}} : saved;
        },
    };
}

/** 一个等到第一次调用才取到的写入接口（分组的门面）。 */
function lazy(get: () => Promise<WorkspaceFiles>): WorkspaceFiles {
    return new Proxy({} as WorkspaceFiles, {
        get: (_target, key: keyof WorkspaceFiles) => async (...args: unknown[]) => {
            const files = await get();
            return (files[key] as (...rest: unknown[]) => unknown)(...args);
        },
    });
}

/** 绑定写入接口要的会话信息：地址怎么改写，主项目是哪个（`projects://` 的根按它改写）。 */
interface View {
    readonly expand: (address: string) => Expanded;
    readonly project: string | undefined;
    /** 作品以外的本机绝对路径（输出 25）：不经文件服务，由套件的实现读写。 */
    readonly locals: LocalPaths;
}

/** 套件的失败码是开放字符串；`localPaths` 交回的都在文件服务的码里。 */
const served = <T>(result: FileResult<T>): ServerFilesResult<T> => result as ServerFilesResult<T>;

/** `update` 遇到冲突时重读重算的次数，同文件服务。 */
const UPDATE_ATTEMPTS = 3;

/** 本机绝对路径上的整份写、流式写与读改写；文件服务的其它操作（改名、移动、建目录……）是作品的整理动作，不收绝对路径。 */
function localCalls(locals: LocalPaths) {
    const write = async (address: string, content: Uint8Array | string, options: Parameters<WorkspaceFiles["write"]>[2]) => served(await locals.write(address, content, options));
    return {
        write,
        stage: async (address: string, fill: Parameters<WorkspaceFiles["stage"]>[1], options: Parameters<WorkspaceFiles["stage"]>[2]) => {
            const chunks: Uint8Array[] = [];
            try {
                await fill({write: async (chunk) => {
                    options.signal?.throwIfAborted();
                    chunks.push(chunk.slice());
                }});
            } catch (error) {
                if (options.signal?.aborted === true) return {ok: false, code: "cancelled", detail: `writing ${address} was cancelled`} as const;
                return {ok: false, code: "io-failed", detail: error instanceof Error ? error.message : String(error)} as const;
            }
            return await write(address, Buffer.concat(chunks), options);
        },
        update: async (address: string, edit: (text: string) => string, options: CallOptions): Promise<ServerFilesResult<{readonly baseline: {readonly hash: string}}>> => {
            for (let attempt = 1; ; attempt += 1) {
                const read = served(await locals.read(address, options.signal));
                if (!read.ok) return read;
                const text = decodeText(read.value.bytes);
                if (text === null) return {ok: false, code: "not-text", detail: `${address} is not UTF-8 text`};
                const written = await write(address, edit(text), {...options, expect: read.value.baseline});
                if (written.ok || written.code !== "conflict" || attempt === UPDATE_ATTEMPTS) return written;
            }
        },
    };
}

const isProjectsRoot = (global: string): boolean => {
    const parsed = parseAddress(global);
    return parsed.ok && parsed.address.scheme === "projects" && parsed.address.path === "";
};

/**
 * Agent 看到的 `projects://` 根（docs/specs/agent/resources.md 输出 23）：条目不带项目 id，主项目那一项写 `project://`。
 * 项目 id 是 Agent 的地址里不该出现的东西（builtin-tools.md 输出 1）；文件服务自己的根还给浏览器用，不改它。
 */
function agentProjectsRoot(listing: VirtualListing, project: string | undefined): VirtualListing {
    return {...listing, entries: listing.entries.map((entry) => {
        const {id, ...meta} = entry.meta ?? {};
        return {...entry, ...(id !== undefined && id === project ? {address: "project://"} : {}), meta};
    })};
}

/**
 * 把写入接口按会话绑定：每个地址先改写（改写失败直接交回），调用都带上 `as` 与合进来的 `signal`。调用方给的 `as` 被覆盖：
 * 代表哪个会话只由构造它的 `nbook.agent` 决定。
 */
function bind(files: WorkspaceFiles, view: View, as: NonNullable<CallOptions["as"]>, signal: AbortSignal | undefined): SessionCalls {
    const {expand} = view;
    const with_ = <O extends CallOptions>(options: O | undefined): O => {
        const signals = [signal, options?.signal].filter((value): value is AbortSignal => value !== undefined);
        return {...(options ?? {}), as, ...(signals.length === 0 ? {} : {signal: signals.length === 1 ? signals[0] : AbortSignal.any(signals)})} as O;
    };
    const {locals} = view;
    const local = localCalls(locals);
    const unsupported = (address: string) => ({ok: false, code: "unsupported-capability", detail: `${address} 是本机绝对路径，这个操作只能用在资源地址上`} as const);
    /** `onLocal`：地址改写后仍是本机绝对路径（不在作品里）时怎么做；不给的操作不支持它。 */
    const at = <T>(address: string, run: (global: string) => Promise<T>, onLocal?: (path: string) => Promise<T>): Promise<T | Extract<Expanded, {ok: false}> | ReturnType<typeof unsupported>> => {
        const expanded = expand(address);
        if (!expanded.ok) return Promise.resolve(expanded);
        if (!isLocalPath(expanded.address)) return run(expanded.address);
        return onLocal === undefined ? Promise.resolve(unsupported(expanded.address)) : onLocal(expanded.address);
    };
    /** 批量：每一项的地址都改写，有一项改写不了就整批交回那一项的失败。 */
    const all = <I, T>(items: ReadonlyArray<I>, map: (item: I, rewrite: (address: string) => string) => I, run: (rewritten: I[]) => Promise<T>): Promise<T | Extract<Expanded, {ok: false}> | ReturnType<typeof unsupported>> => {
        let failed: Extract<Expanded, {ok: false}> | ReturnType<typeof unsupported> | null = null;
        const rewritten = items.map((item) => map(item, (address) => {
            const expanded = expand(address);
            if (expanded.ok && !isLocalPath(expanded.address)) return expanded.address;
            failed ??= expanded.ok ? unsupported(expanded.address) : expanded;
            return address;
        }));
        return failed === null ? run(rewritten) : Promise.resolve(failed);
    };
    const calls: SessionCalls = {
        // `projects://` 的根：读到的文字按改写后的列表来画，与列出的条目写法一致（resources.md 输出 23）。
        read: (address, options) => at(address, async (global) => {
            if (!isProjectsRoot(global)) return files.read(global, with_(options));
            const listed = await calls.list(global, options);
            if (!listed.ok) return listed;
            if (!("kind" in listed.value)) return files.read(global, with_(options));
            const bytes = new TextEncoder().encode(renderVirtual(listed.value));
            return {ok: true, value: {bytes, baseline: await baselineOf(bytes)}};
        }, async (path) => served(await locals.read(path, with_(options).signal))),
        // 绝对路径按原样解析，不先改写成作品地址：在书架的上级目录里搜索时逐个命中都要过这里，改写会把每部作品都打开。
        readPath: async (address, options) => (isLocalPath(address) ? served(await locals.readPath(address)) : at(address, (global) => files.readPath(global, with_(options)))),
        list: (address, options) => at(address, async (global) => {
            const listed = await files.list(global, with_(options));
            return listed.ok && "kind" in listed.value && isProjectsRoot(global) ? {ok: true, value: agentProjectsRoot(listed.value, view.project)} : listed;
        }, async (path) => served(await locals.list(path)) as ServerFilesResult<Listing>),
        stage: (address, write, options) => at(address, (global) => files.stage(global, write, with_(options)), (path) => local.stage(path, write, with_(options))),
        write: (address, content, options) => at(address, (global) => files.write(global, content, with_(options)), (path) => local.write(path, content, with_(options))),
        update: (address, edit, options) => at(address, (global) => files.update(global, edit, with_(options)), (path) => local.update(path, edit, with_(options))),
        identify: (addresses, options) => all(addresses, (address, rewrite) => rewrite(address), (rewritten) => files.identify(rewritten, with_(options))),
        create: (address, kind, options) => at(address, (global) => files.create(global, kind, with_(options))),
        createContent: (address, options) => at(address, (global) => files.createContent(global, with_(options))),
        rename: (address, name, options) => at(address, (global) => files.rename(global, name, with_(options))),
        convert: (address, to, options) => at(address, (global) => files.convert(global, to, with_(options))),
        reorder: (directory, names, options) => at(directory, (global) => files.reorder(global, names, with_(options))),
        display: (address, display, options) => at(address, (global) => files.display(global, display, with_(options))),
        include: (address, options) => at(address, (global) => files.include(global, with_(options))),
        drop: (address, options) => at(address, (global) => files.drop(global, with_(options))),
        move: (items, options) => all(items, (item, rewrite) => ({...item, source: rewrite(item.source), target: rewrite(item.target)}), (rewritten) => files.move(rewritten, with_(options))),
        copy: (items, options) => all(items, (item, rewrite) => ({...item, source: rewrite(item.source), target: rewrite(item.target)}), (rewritten) => files.copy(rewritten, with_(options))),
        delete: (items, options) => all(items, (item, rewrite) => ({...item, address: rewrite(item.address)}), (rewritten) => files.delete(rewritten, with_(options))),
        group: (info, run) => files.group(info, (scoped, group) => run(bind(scoped, view, as, signal), group)),
    };
    return calls;
}

/**
 * 这个会话在套件看来的地址布局（docs/specs/harness/host-kit.md 输出 10）。自有目录是会话目录与临时目录，宿主写的子目录除外
 * （docs/specs/agent/permissions.md 输出 26）。`project://` 只在有主项目时出现：工作目录与 `auto`
 * 下写入工具免问的根都跟着它。
 */
export function sessionLayout(context: ToolSessionContext, roots: OwnerRoots): SessionLayout {
    const project = context.project !== undefined;
    // 归属插件的自有根（resources.md 输出 22）只给改写得了的会话：根展开不了时整份自有目录作废（host-kit.md 输出 10）。
    const owned = ownLayoutOf(context.owner, roots);
    return {
        working: project ? "project://" : "session://",
        own: {roots: ["session://", "tmp://", ...owned.roots], except: [...HOST_WRITTEN.map((name) => `session://${name}`), ...owned.except]},
        autoWrites: project ? ["project://"] : [],
        confirmWrites: [],
        sharedWrites: owned.shared,
        shellEnv: {...(project ? {NBOOK_PROJECT: "project://"} : {}), NBOOK_SESSION: "session://"},
        // 项目根的 `.nbook/` 不露出，直接不扫，省下无谓的读（授权仍以 `readPath` 为准）。
        searchExcludes: (root) => {
            const parsed = parseAddress(root);
            return parsed.ok && parsed.address.scheme === "projects" && !parsed.address.path.includes("/") ? ["/.nbook"] : [];
        },
    };
}

/**
 * 资源视图加上布局，就是套件要的文件访问：返回类型的标注就是编译期检查，`SessionResources` 的方法与接口一失配就编译失败。
 * 有主项目时给 `present`：工具结果与失败文字里主项目写 `project://`（docs/specs/agent/builtin-tools.md 输出 1）。`expand` 把
 * `project://` 改写成同一个 `projects://<主项目>`，换法才能往返（host-kit.md 输出 14）。`present` 不进 `SessionResources`：
 * 只有套件的格式化出口用它，插件工具拿到的资源视图不变。
 */
export const sessionFiles = (resources: SessionResources, context: ToolSessionContext, roots: OwnerRoots): SessionFiles => ({
    ...resources,
    layout: sessionLayout(context, roots),
    ...(context.project === undefined ? {} : {present: {global: `projects://${context.project}`, local: "project://"}}),
});

/**
 * 审批钩子、放回与内核资源接口用的工厂：在 `agent.ts` 建一次。只在 `nbook.agent` 内部传递，不进 `AgentService`：别的插件拿不到
 * 能代表会话的读写（见文件头）。
 */
export const filesFor = (files: WorkspaceFiles, roots: OwnerRoots, names: ProjectNames): SessionFilesFactory => (context, owner) => sessionFiles(sessionResources(files, context, owner, roots, names), context, roots);
