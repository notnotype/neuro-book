/**
 * 浏览器访问已注册方案的远程实现（`schemesFilesContract`，docs/specs/workspace/resources.md 的“浏览器访问已注册的方案”）。
 * 按调用方门面生成：调用方是窗口里的插件，不是 Agent 会话（`agent: null`），写入来源是写作者。请求转给注册表里的
 * `MountedScheme`，授权、结构性保护与订阅都在那里；这里只校验路径的写法、按合同换失败码。
 */

import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";

import {schemesFilesContract} from "../shared/contracts";
import type {Baseline, BatchResult, ChangeSource, FilesFailureCode} from "../shared/contracts";
import {pathProblem} from "../shared/resource";
import type {SchemeCaller, ServerFilesResult} from "../shared/schemes";
import type {BatchControl} from "./batch";
import {FIND_LIMIT} from "./files-service";
import type {MountedScheme} from "./mounted";
import type {SchemeRegistry} from "./registry";

type Failure = {readonly ok: false; readonly code: FilesFailureCode; readonly detail: {readonly detail: string; readonly current?: Baseline}};

/**
 * 服务端文件服务的失败码换成合同声明的：`unsupported-capability` 是“这个方案不支持”，即 `unsupported`。`cancelled` 只在调用方
 * 已中止时出现，内核不会把这次结果交给它，换成什么都看不到，取 `io-failed`。其余（`invalid-input`、`project-unavailable` 与
 * 路由层的码）挂载方案不会给出，万一出现也按 `io-failed` 报，不把运行时保留的码当业务码交回。
 */
function failure(result: Extract<ServerFilesResult<unknown>, {ok: false}>): Failure {
    const detail = {detail: result.detail, ...(result.current === undefined ? {} : {current: result.current})};
    switch (result.code) {
        case "unsupported-capability":
            return {ok: false, code: "unsupported", detail};
        case "invalid-address": case "unknown-scheme": case "root-gone": case "outside-root": case "protected-path": case "permission-denied":
        case "not-found": case "not-a-file": case "not-a-directory": case "not-text": case "too-large": case "conflict": case "into-itself":
        case "source-changed": case "unsupported": case "invalid-order": case "busy": case "io-failed":
            return {ok: false, code: result.code, detail};
        default:
            return {ok: false, code: "io-failed", detail};
    }
}

function settle<T>(result: ServerFilesResult<T>): {readonly ok: true; readonly value: T} | Failure {
    return result.ok ? result : failure(result);
}

const invalid = (detail: string): Failure => ({ok: false, code: "invalid-address", detail: {detail}});
const unknown = (scheme: string): Failure => ({ok: false, code: "unknown-scheme", detail: {detail: `没有方案 ${scheme}://`}});

export function schemesRemote(registry: SchemeRegistry, consumer: ConsumerIdentity): RemoteImplementation<typeof schemesFilesContract> {
    const caller: SchemeCaller = {consumer, agent: null};
    const source: ChangeSource = {kind: "user", plugin: consumer.plugin};
    /** 这个调用方在途的批量（同 `user://` 合同）：同一 id 正在执行时再发为 `busy`，结算后删除。 */
    const active = new Map<string, BatchControl>();

    /** 取方案并核对路径写法；不合格时直接交回失败。 */
    const target = (scheme: string, paths: ReadonlyArray<string>): MountedScheme | Failure => {
        for (const path of paths) {
            const problem = pathProblem(path);
            if (problem !== null) return invalid(`${scheme}://${path}：${problem}`);
        }
        return registry.get(scheme) ?? unknown(scheme);
    };
    const batch = async (operation: string, signal: AbortSignal, run: (control: BatchControl) => Promise<ServerFilesResult<BatchResult>>) => {
        if (active.has(operation)) return {ok: false as const, code: "busy" as const, detail: {detail: `操作 ${operation} 正在执行`}};
        const control: BatchControl = {operation, cancelled: false, signal};
        active.set(operation, control);
        try {
            return settle(await run(control));
        } finally {
            active.delete(operation);
        }
    };

    return {
        methods: {
            schemes: () => ({ok: true, value: registry.list()}),
            list: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                if ("ok" in scheme) return scheme;
                const listed = await scheme.list(input.path, caller, signal);
                if (!listed.ok) return failure(listed);
                const {value} = listed;
                return {ok: true, value: "kind" in value ? {kind: "virtual", description: value.description, entries: value.entries.map((entry) => ({...entry, ...(entry.meta === undefined ? {} : {meta: {...entry.meta}})}))} : value};
            },
            read: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                return "ok" in scheme ? scheme : settle(await scheme.read(input.path, caller, signal));
            },
            find: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                return "ok" in scheme ? scheme : settle(await scheme.find(input.path, input.query, input.limit ?? FIND_LIMIT, caller, signal));
            },
            realPath: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                return "ok" in scheme ? scheme : settle(await scheme.realPath(input.path, caller, signal, false));
            },
            write: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                return "ok" in scheme ? scheme : settle(await scheme.write(input.path, input.text, input.baseline, caller, source, signal));
            },
            identify: async (input, {signal}) => {
                const scheme = target(input.scheme, input.paths);
                return "ok" in scheme ? scheme : settle(await scheme.identify(input.paths, caller, signal));
            },
            create: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                return "ok" in scheme ? scheme : settle(await scheme.create(input.path, input.kind, caller, source, signal));
            },
            rename: async (input, {signal}) => {
                const scheme = target(input.scheme, [input.path]);
                if ("ok" in scheme) return scheme;
                if (input.name === "" || input.name.includes("/") || pathProblem(input.name) !== null) return invalid(`${JSON.stringify(input.name)} 不是单个名字`);
                return settle(await scheme.rename(input.path, input.name, input.expected, caller, source, signal));
            },
            move: async (input, {signal}) => {
                const scheme = target(input.scheme, input.items.flatMap((item) => [item.source, item.target]));
                return "ok" in scheme ? scheme : batch(input.operation, signal, (control) => scheme.transfer("move", input.items, caller, source, control));
            },
            copy: async (input, {signal}) => {
                const scheme = target(input.scheme, input.items.flatMap((item) => [item.source, item.target]));
                return "ok" in scheme ? scheme : batch(input.operation, signal, (control) => scheme.transfer("copy", input.items, caller, source, control));
            },
            delete: async (input, {signal}) => {
                const scheme = target(input.scheme, input.items.map((item) => item.path));
                return "ok" in scheme ? scheme : batch(input.operation, signal, (control) => scheme.remove(input.items, caller, source, control));
            },
            cancel: async (input) => {
                const control = active.get(input.operation);
                if (control !== undefined) control.cancelled = true;
                return {ok: true, value: {found: control !== undefined}};
            },
        },
        events: {
            changes: {
                subscribe: async (filter, sink, {signal}) => {
                    const scheme = registry.get(filter.scheme);
                    if (scheme === null) return sink.next({kind: "ended", reason: "unknown-scheme"});
                    if (pathProblem(filter.mount) !== null || filter.mount.includes("/")) return sink.next({kind: "ended", reason: "invalid-address"});
                    await scheme.watch(filter.mount, caller, (message) => sink.next(message), signal);
                },
            },
            roots: {
                subscribe: (filter, sink, {signal}) => {
                    const scheme = registry.get(filter.scheme);
                    if (scheme === null) return sink.next({kind: "ended", reason: "unknown-scheme"});
                    scheme.watchRoot((message) => sink.next(message), signal);
                },
            },
            schemesChanged: {
                subscribe: (_filter, sink, {signal}) => {
                    const stop = registry.onChanged(() => sink.next({}));
                    signal.addEventListener("abort", stop, {once: true});
                },
            },
        },
    };
}
