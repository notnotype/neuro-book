/**
 * 一个窗口里的资源管理器（docs/specs/workbench/files-explorer.md 的“新应用的插件、命令与界面”）：入口激活时建立，活到
 * 入口停止。入口激活时就打开偏好记录（`prepare`），让首读与工作台的挂载同时进行；控制器仍在视图第一次挂上、且偏好首读
 * 结束（读到或失败）之后才建，缺省值因此不会覆盖记录；之后视图停放、移动、渲染重试只解绑再绑定同一个控制器。命令经它
 * 找到控制器与当前挂着的视图。四个视图共用这一个对象，各自挂上、各自卸下。
 */

import {computed, shallowRef, watch} from "@vue/reactivity";
import type {ComputedRef, Ref, ShallowRef} from "@vue/reactivity";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {parseFileAddress, parseResource} from "nbook/plugins/files/shared/contracts";
import type {FilesService, Scheme} from "nbook/plugins/files/shared/contracts";
import {fieldProblem} from "nbook/shared/store/problem";
import type {FieldProblem} from "nbook/shared/store/problem";

import {createExplorerController} from "./controller";
import type {ExplorerController} from "./controller";
import {EXPANDED_LIMIT, EXPANDED_SESSIONS_LIMIT, limitBranches, limitSessions} from "./preferences";
import type {ExplorerStore} from "./preferences";
import type {ExplorerConversationSource} from "../shared/contracts";
import {createSessionList} from "./sessions/session-list";
import type {SessionList, SessionScope} from "./sessions/session-list";
import {EXPLORER_VIEW_IDS} from "./tree/views";
import {addressOf, pathOf, schemeOf} from "./tree/address";
import type {CurrentConversation} from "./tree/rows";

/** 当前挂着的视图实例：命令与确认按它的代次判断回调是否过期。 */
export interface AttachedView {
    readonly id: string;
    readonly generation: number;
    readonly visible: Readonly<Ref<boolean>>;
}

export interface ExplorerSessionOptions {
    readonly files: FilesService;
    readonly commands: Pick<CommandService, "execute">;
    /** 编辑器的文档协调；编辑器没有加载时不给。 */
    readonly documents?: DocumentCoordinator;
    /** 系统剪贴板（“复制路径”）；没有时复制路径不可用。 */
    readonly clipboard?: {writeText(text: string): Promise<void>};
    readonly bound: boolean;
    /** 当前对话的会话与 Profile、设置“跟随当前对话”：交给控制器（见 `ExplorerControllerOptions`）。 */
    readonly current?: () => CurrentConversation;
    readonly follow?: () => boolean;
    /** 会话视图的来源与取数用的时钟；不给时按会话起名的方案照普通挂载方案画（Lab、官网的演示）。 */
    readonly conversations?: {readonly source: () => ExplorerConversationSource | null; readonly clock: RuntimeClock};
    /** 第一次挂上视图时调用：打开偏好记录。 */
    readonly createStore: () => ExplorerStore;
    readonly report: (error: unknown) => void;
    /** 预期之内的失败（名字被拒、目录列不出）的码与原文：界面上只写得下原因，原文记进诊断。`report` 只收意外的错误。 */
    readonly recordFailure?: (message: string) => void;
}

export interface ExplorerSession {
    readonly controller: Readonly<ShallowRef<ExplorerController | null>>;
    readonly store: Readonly<ShallowRef<ExplorerStore | null>>;
    /** 这个视图 id 此刻挂着的实例；没挂着为 null。 */
    view(viewId: string): AttachedView | null;
    /** 偏好记录此刻的问题（读不到、损坏、没保存上），给视图显示一条提示；没有为 null。 */
    readonly problem: ComputedRef<FieldProblem | null>;
    /**
     * 等控制器建好（视图挂上、记录首读完）、方案表取过一次：在这之前分不出一个挂载方案的地址归哪个视图。过了 `ms` 还没有控制器、或窗口拆掉时
     * 交回 null。
     */
    whenReady(ms: number): Promise<ExplorerController | null>;
    /** 打开偏好记录、开始首读；不建控制器。入口激活时调用，重复调用无事。 */
    prepare(): void;
    attach(view: AttachedView): () => void;
    setShowManifests(show: boolean): void;
    /** 会话视图列“开着的”还是“全部”、末尾要不要会话日志。 */
    setSessionsView(change: {readonly scope?: SessionScope; readonly showLog?: boolean}): void;
    /** 开一个新对话；没有来源时无事。 */
    newConversation(): void;
    /** 偏好提示上的“重试 / 重新读取”与“放弃”：之后树与显示按记录此刻的值。 */
    retryPreferences(): Promise<void>;
    discardPreferences(): void;
    dispose(): void;
}

export function createExplorerSession(options: ExplorerSessionOptions): ExplorerSession {
    const controller = shallowRef<ExplorerController | null>(null);
    const store = shallowRef<ExplorerStore | null>(null);
    const views = shallowRef<ReadonlyMap<string, AttachedView>>(new Map());
    let stopWaiting: (() => void) | null = null;
    let disposed = false;
    /** `whenReady` 里还在等的几处。 */
    const waiting = new Set<() => void>();
    /** 视图挂上过：控制器在这之后才建（Spec：入口在视图第一次挂上时建控制器）。 */
    const attachedOnce = shallowRef(false);

    let list: SessionList | null = null;
    const fieldsOf = (current: ExplorerStore) => [current.state.preferences, current.state.sessionsView, ...(current.state.expanded === null ? [] : [current.state.expanded]), current.state.userExpanded, current.state.mountedExpanded];

    /**
     * 记录 schema 已挡住结构上非法的路径；剩下字符数没超、按 UTF-8 字节超出上限的，在这里丢掉并报告，不让它在建控制器时
     * 抛出、把视图停在加载占位上。
     */
    const expandedOf = (current: ExplorerStore): string[] => {
        const addresses: string[] = [];
        const take = (scheme: Scheme, paths: ReadonlyArray<string>): void => {
            for (const path of paths) {
                const address = addressOf(scheme, path);
                const parsed = parseResource(address);
                if (parsed.ok) addresses.push(address);
                else options.report(new RangeError(`展开记录里的 ${parsed.detail}，已忽略`));
            }
        };
        take("project", current.state.expanded?.display.paths ?? []);
        take("user", current.state.userExpanded.display.paths);
        for (const address of current.state.mountedExpanded.display.addresses) {
            const parsed = parseFileAddress(address);
            if (parsed.ok && parsed.address.kind === "mounted") addresses.push(address);
            else options.report(new RangeError(`挂载方案的展开记录里的 ${address} 不是挂载方案的地址，已忽略`));
        }
        return addresses;
    };
    /**
     * 控制器的显示与展开是记录的一份拷贝，平时由控制器改、再存回记录；重读与放弃反过来改了记录的显示值，要拷回控制器，
     * 否则提示消失了、树却还是被放弃的样子，之后的保存又把它带回去。拷回时展开集合与记录相同，不会再触发保存。
     */
    const adopt = (): void => {
        const current = store.value;
        const active = controller.value;
        if (current === null || active === null) return;
        active.setShowManifests(current.state.preferences.display.showManifests);
        active.model.setExpanded(expandedOf(current));
    };

    const start = (current: ExplorerStore): void => {
        const {state, actions} = current;
        const initial = expandedOf(current);
        const conversations = options.conversations;
        const scope = (): SessionScope => current.state.sessionsView.display.scope;
        if (conversations !== undefined) list = createSessionList({source: conversations.source, scope, visible: () => views.value.get(EXPLORER_VIEW_IDS.sessions)?.visible.value === true, clock: conversations.clock});
        controller.value = createExplorerController({
            ...(conversations === undefined || list === null ? {} : {sessions: {list, scope, showLog: () => current.state.sessionsView.display.showLog, focus: (sessionId: string) => conversations.source()?.focus(sessionId)}}),
            files: options.files,
            ...(options.documents === undefined ? {} : {documents: options.documents}),
            ...(options.clipboard === undefined ? {} : {clipboard: options.clipboard}),
            commands: options.commands,
            bound: options.bound,
            ...(options.current === undefined ? {} : {current: options.current}),
            ...(options.follow === undefined ? {} : {follow: options.follow}),
            expanded: initial,
            showManifests: state.preferences.display.showManifests,
            onExpandedChange: (expanded) => {
                const paths = (scheme: "project" | "user"): string[] => limitBranches([...expanded].filter((address) => schemeOf(address) === scheme), EXPANDED_LIMIT).map((address) => pathOf(address));
                actions.saveExpanded("expanded", paths("project"));
                actions.saveExpanded("userExpanded", paths("user"));
                const sessionSchemes = new Set((controller.value?.model.roots.value ?? []).filter((root) => root.mounts === "session").map((root) => root.scheme));
                const mounted = [...expanded].filter((address) => schemeOf(address) !== "project" && schemeOf(address) !== "user");
                actions.saveMountedExpanded(limitBranches(limitSessions(mounted, (scheme) => sessionSchemes.has(scheme), EXPANDED_SESSIONS_LIMIT), EXPANDED_LIMIT));
            },
            report: options.report,
            ...(options.recordFailure === undefined ? {} : {recordFailure: options.recordFailure}),
        });
    };

    const acquire = (): void => {
        if (store.value !== null) return;
        const current = options.createStore();
        store.value = current;
        // 首读结束（读到或失败）之前不建控制器：缺省值不能先显示、再被当成修改保存。
        const settled = computed(() => attachedOnce.value && fieldsOf(current).every((field) => field.ready || field.failure !== null));
        stopWaiting = watch(settled, (done) => {
            if (!done || controller.value !== null || disposed) return;
            stopWaiting?.();
            stopWaiting = null;
            start(current);
        }, {immediate: true});
    };

    return {
        controller,
        store,
        view: (viewId) => views.value.get(viewId) ?? null,
        problem: computed(() => {
            const current = store.value;
            if (current === null) return null;
            for (const field of fieldsOf(current)) {
                const problem = fieldProblem(field);
                if (problem !== null) return problem;
            }
            return null;
        }),
        whenReady: (ms) => new Promise((resolve) => {
            const ready = (): boolean => controller.value?.model.schemesLoaded.value === true;
            if (ready() || disposed) {
                resolve(controller.value);
                return;
            }
            const settle = (): void => {
                stop();
                clearTimeout(timer);
                waiting.delete(settle);
                resolve(controller.value);
            };
            const stop = watch(ready, settle);
            const timer = setTimeout(settle, ms);
            waiting.add(settle);
        }),
        prepare: acquire,
        attach: (attached) => {
            acquire();
            attachedOnce.value = true;
            views.value = new Map(views.value).set(attached.id, attached);
            return () => {
                if (views.value.get(attached.id) !== attached) return;
                const next = new Map(views.value);
                next.delete(attached.id);
                views.value = next;
            };
        },
        setShowManifests: (show) => {
            const current = controller.value;
            if (current === null) return;
            current.setShowManifests(show);
            store.value?.actions.setShowManifests(show);
        },
        setSessionsView: (change) => store.value?.actions.setSessionsView(change),
        newConversation: () => options.conversations?.source()?.create(),
        retryPreferences: async () => {
            await store.value?.actions.retry();
            adopt();
        },
        discardPreferences: () => {
            store.value?.actions.discard();
            adopt();
        },
        dispose: () => {
            disposed = true;
            stopWaiting?.();
            for (const settle of [...waiting]) settle();
            controller.value?.dispose();
            controller.value = null;
            list?.dispose();
            list = null;
            views.value = new Map();
        },
    };
}
