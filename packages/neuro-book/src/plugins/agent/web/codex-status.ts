/**
 * 用户本机那个外部 Agent（Codex / Antigravity）的状态（docs/specs/agent/external-sessions.md 输出 1、6、22、23）：
 * 能不能用、模型清单、账号与额度。整个窗口一份，对话视图、状态栏额度胶囊与设置页看的是同一份：
 * - 启动时只水合本机脱敏缓存（`hydrate`），绝不主动起外部子进程，且不把 `asked()` 置真；
 * - 点开额度弹层、进设置页、说完一轮对话或调起官方登录完成后才按需现查并回写缓存。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ChatFailure, CodexCatalog, CodexOverview, externalChatsContract, ExternalRuntime} from "../shared/external-chats";
import {overviewFromCache} from "./external-runtime-cache";
import type {CachedExternalRuntime, ExternalRuntimeCache} from "./external-runtime-cache";

export type CodexStatusRemote = Pick<RemoteClient<typeof externalChatsContract>, "prepare" | "overview">
    & Partial<Pick<RemoteClient<typeof externalChatsContract>, "login">>;

export interface CodexStatusOptions {
    readonly cache?: ExternalRuntimeCache | null;
    readonly now?: () => number;
}

export interface CodexStatus {
    /** 用不了的原因；null 是还没问过或能用。 */
    readonly failure: Readonly<ShallowRef<ChatFailure | null>>;
    /** 还没问到、或用不了时为 null：用不了的引擎不保留旧清单。 */
    readonly catalog: Readonly<ShallowRef<CodexCatalog | null>>;
    /** 最近一次取到的全貌（含启动水合的脱敏缓存）；重取时留着旧的，取到再换。 */
    readonly overview: Readonly<ShallowRef<CodexOverview | null>>;
    readonly loading: Readonly<ShallowRef<boolean>>;
    /** 正在等待本机官方命令行完成登录。 */
    readonly loggingIn: Readonly<ShallowRef<boolean>>;
    /** 连 NeuroBook 自己都没问到时的码；取到就清掉。 */
    readonly unreachable: Readonly<ShallowRef<string | null>>;
    /**
     * 最近一次实时核对通过，每次通过换一个新对象；缓存水合不算，还没通过过为 null。`recovered` 是能说明“坏的已经修好”的那种：
     * 用户要求重连着查（重新检测、登录之后），或上一个结论还是用不了。每轮说完的自动刷新不算：登录过期时它照样可能通过。
     */
    readonly verified: Readonly<ShallowRef<{readonly recovered: boolean} | null>>;
    /** 只核对能不能用：不取额度，比 `load` 轻。 */
    prepare(): Promise<void>;
    /** 同上，已经实时核对过能用时不再问。 */
    ensure(): void;
    /** 本机缓存读完了（读不出来也算）。 */
    readonly hydrated: Readonly<ShallowRef<boolean>>;
    /** 这个窗口是否已经向后端进程问过（仅水合本机缓存不算问过）。 */
    asked(): boolean;
    load(options?: {readonly reconnect?: boolean}): Promise<void>;
    /** 受控拉起本机官方登录命令（`codex login` / `agy login`），退出后自动重检全貌。 */
    login(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure?: ChatFailure; readonly code?: string}>;
}

export function createCodexStatus(
    remote: CodexStatusRemote,
    report: (code: string, message: string) => void,
    runtime: ExternalRuntime = "codex",
    options: CodexStatusOptions = {},
): CodexStatus {
    const failure = shallowRef<ChatFailure | null>(null);
    const catalog = shallowRef<CodexCatalog | null>(null);
    const overview = shallowRef<CodexOverview | null>(null);
    const loading = shallowRef(false);
    const loggingIn = shallowRef(false);
    const unreachable = shallowRef<string | null>(null);
    const verified = shallowRef<{readonly recovered: boolean} | null>(null);
    const runtimeParam = runtime === "codex" ? {} : {runtime};
    const cache = options.cache ?? null;
    const now = options.now ?? (() => Date.now());
    const hydrated = shallowRef(cache === null);
    let usable: "no" | "asking" | "yes" = "no";
    // `asked` / `adopted` 单调追踪实时请求对 `failure` 与 `catalog` 的结论；`loadAsked` 与 `activeLoads` 独立管理 `overview` 与 `loading`，
    // 防止交错的 `prepare()` 抢走序号后让 `loading` 永远停在 true。
    let asked = 0;
    let adopted = 0;
    let loadAsked = 0;
    let activeLoads = 0;
    /** 要求过重连着查、结论还没到：这次重查可能被后发的一次普通刷新顶掉，结论由后到的那次给。 */
    let rechecking = false;

    const adopt = (problem: ChatFailure | null, next: CodexCatalog, rechecked = false): void => {
        const recovered = rechecked || failure.value !== null;
        usable = problem === null ? "yes" : "no";
        failure.value = problem;
        catalog.value = problem === null ? next : null;
        if (problem === null) verified.value = {recovered};
    };

    const hydrate = (cached: CachedExternalRuntime | null): void => {
        // 仅在窗口尚未发出或采纳任何实时请求时水合缓存，绝不覆盖更新的实时结果，也不把 `usable` / `asked` 置成已核对。
        if (cached === null || adopted > 0 || overview.value !== null) return;
        overview.value = overviewFromCache(cached);
        failure.value = cached.failure;
        catalog.value = cached.failure === null && cached.catalog.models.length > 0 ? cached.catalog : null;
    };

    if (cache !== null) {
        void cache.read(runtime).then(hydrate).catch(() => undefined).finally(() => {
            hydrated.value = true;
        });
    }

    const prepare = async (): Promise<void> => {
        if (usable === "asking" || activeLoads > 0) return;
        usable = "asking";
        asked += 1;
        const mine = asked;
        try {
            const result = await remote.prepare(runtimeParam);
            if (mine < adopted) return;
            if (!result.ok) {
                usable = "no";
                report("external-chats-prepare-failed", result.code);
                return;
            }
            adopted = mine;
            if (result.value.ok) {
                adopt(null, result.value.catalog);
                cache?.writeCatalog(runtime, result.value.catalog, now());
            } else {
                const problem = result.value.failure;
                adopt(problem, {models: [], configured: {model: null, effort: null}});
                if (problem.code === "not-logged-in" || problem.code === "not-installed") {
                    const at = now();
                    if (overview.value !== null) {
                        overview.value = {
                            ...overview.value,
                            ...(problem.code === "not-installed" ? {executable: null, version: null} : {}),
                            failure: problem,
                            account: null,
                            catalog: {models: [], configured: {model: null, effort: null}},
                            usage: {state: "none"},
                            at,
                        };
                    }
                    cache?.writeFailure?.(runtime, problem, at);
                }
            }
        } finally {
            if (usable === "asking") usable = "no";
        }
    };

    const load = async ({reconnect = false}: {readonly reconnect?: boolean} = {}): Promise<void> => {
        asked += 1;
        loadAsked += 1;
        activeLoads += 1;
        loading.value = true;
        if (reconnect) rechecking = true;
        const mine = asked;
        const myLoad = loadAsked;
        try {
            const result = await remote.overview({reconnect, ...runtimeParam});
            if (myLoad !== loadAsked) return;
            const rechecked = rechecking;
            rechecking = false;
            unreachable.value = result.ok ? null : result.code;
            if (!result.ok) return;
            overview.value = result.value;
            cache?.writeFromOverview(runtime, result.value);
            if (mine >= adopted) {
                adopted = mine;
                adopt(result.value.failure, result.value.catalog, rechecked);
            }
        } finally {
            activeLoads -= 1;
            loading.value = activeLoads > 0;
        }
    };

    const login = async (): Promise<{readonly ok: true} | {readonly ok: false; readonly failure?: ChatFailure; readonly code?: string}> => {
        if (remote.login === undefined) return {ok: false, code: "unsupported"};
        if (loggingIn.value) return {ok: false, code: "busy"};
        loggingIn.value = true;
        try {
            const result = await remote.login(runtimeParam);
            if (!result.ok) {
                report("external-chats-login-failed", result.code);
                return {ok: false, code: result.code};
            }
            if (!result.value.ok) {
                await load({reconnect: true});
                return {ok: false, failure: result.value.failure};
            }
            await load({reconnect: true});
            return {ok: true};
        } finally {
            loggingIn.value = false;
        }
    };

    return {
        failure,
        catalog,
        overview,
        loading,
        loggingIn,
        unreachable,
        verified,
        prepare,
        ensure: () => {
            if (usable === "no") void prepare();
        },
        hydrated,
        asked: () => asked > 0,
        load,
        login,
    };
}
