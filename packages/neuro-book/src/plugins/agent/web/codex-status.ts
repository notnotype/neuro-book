/**
 * 用户本机那个 Codex 的状态（docs/specs/agent/external-sessions.md 输出 1、6、22、23）：能不能用、模型清单、账号与额度。整个窗口一份，
 * 对话视图、额度弹层与设置里的 Codex 一段看的是同一份：在设置里重新检查好了，对话里的提示跟着收起。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import type {ChatFailure, CodexCatalog, CodexOverview, externalChatsContract, ExternalRuntime} from "../shared/external-chats";

export interface CodexStatus {
    /** 用不了的原因；null 是还没问过或能用。 */
    readonly failure: Readonly<ShallowRef<ChatFailure | null>>;
    /** 还没问到、或用不了时为 null：用不了的那个 Codex 的清单不留着，界面上不再写它的模型名。 */
    readonly catalog: Readonly<ShallowRef<CodexCatalog | null>>;
    /** 最近一次取到的全貌；重取时留着旧的，取到再换。 */
    readonly overview: Readonly<ShallowRef<CodexOverview | null>>;
    readonly loading: Readonly<ShallowRef<boolean>>;
    /** 连 NeuroBook 自己都没问到时的码；取到就清掉。 */
    readonly unreachable: Readonly<ShallowRef<string | null>>;
    /** 只核对能不能用：不取额度，比 `load` 轻。 */
    prepare(): Promise<void>;
    /** 同上，已经知道能用时不再问。 */
    ensure(): void;
    /** 这个窗口问过没有（对话视图或设置页打开过）。 */
    asked(): boolean;
    load(options?: {readonly reconnect?: boolean}): Promise<void>;
}

export function createCodexStatus(remote: Pick<RemoteClient<typeof externalChatsContract>, "prepare" | "overview">, report: (code: string, message: string) => void, runtime: ExternalRuntime = "codex"): CodexStatus {
    const failure = shallowRef<ChatFailure | null>(null);
    const catalog = shallowRef<CodexCatalog | null>(null);
    const overview = shallowRef<CodexOverview | null>(null);
    const loading = shallowRef(false);
    const unreachable = shallowRef<string | null>(null);
    const runtimeParam = runtime === "codex" ? {} : {runtime};
    let usable: "no" | "asking" | "yes" = "no";
    // 一次发出的比一次新；先发的可能后到，后到的旧结果不要。
    let asked = 0;

    const adopt = (problem: ChatFailure | null, next: CodexCatalog): void => {
        usable = problem === null ? "yes" : "no";
        failure.value = problem;
        catalog.value = problem === null ? next : null;
    };
    const prepare = async (): Promise<void> => {
        if (usable === "asking") return;
        usable = "asking";
        asked += 1;
        const mine = asked;
        const result = await remote.prepare(runtimeParam);
        if (mine !== asked) {
            // 被 `load` 赶过：结论由它给，它还没回来时先算没问到。
            if (usable === "asking") usable = "no";
            return;
        }
        if (!result.ok) {
            usable = "no";
            report("external-chats-prepare-failed", result.code);
        } else if (result.value.ok) adopt(null, result.value.catalog);
        else adopt(result.value.failure, {models: [], configured: {model: null, effort: null}});
    };
    return {
        failure, catalog, overview, loading, unreachable,
        prepare,
        ensure: () => {
            if (usable === "no") void prepare();
        },
        asked: () => asked > 0,
        async load({reconnect = false} = {}) {
            asked += 1;
            const mine = asked;
            loading.value = true;
            const result = await remote.overview({reconnect, ...runtimeParam});
            if (mine !== asked) return;
            loading.value = false;
            unreachable.value = result.ok ? null : result.code;
            if (!result.ok) return;
            overview.value = result.value;
            adopt(result.value.failure, result.value.catalog);
        },
    };
}
