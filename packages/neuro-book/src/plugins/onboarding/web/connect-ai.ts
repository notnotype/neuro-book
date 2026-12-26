/**
 * 引导第四步“填写我自己的 AI 密钥”（docs/specs/onboarding/first-run.md“连接 AI”与输出 7）：选一家服务商、粘贴密钥、真实测一次连通、
 * 连通后把它设成“主力”角色的模型。找服务商、写密钥、等列表、挑模型、检测与失败分类都用 `nbook.models` 的共用流程
 * （`createModelConnector`，docs/specs/models/connect.md），接上模型面板用的是同一份；这里只管引导自己的视图与“主力”怎么绑。
 *
 * - 空白模板（本机服务、自定义）先用这次引导里自己建的那一家，共用流程另认同一地址的那家。
 * - 绑定“主力”只在它还没有绑定时自动做；已经绑着别的模型时不静默覆盖，连通后由用户点“设为默认写作帮手”。
 * - 失败给分好类的码，界面按码说人话（`failures.*`），不显示服务商原文里的术语。
 */

import {shallowRef} from "vue";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import {createModelConnector, guideOf, isBlankTemplate, reusableFor} from "nbook/plugins/models/shared/contracts";
import type {ConnectFailureCode, modelsSettingsContract, ModelsSnapshot} from "nbook/plugins/models/shared/contracts";

export type ProviderId = "deepseek" | "openai" | "anthropic" | "google" | "ollama" | "custom";

export interface ProviderOption {
    readonly id: ProviderId;
    /** 模型服务里的模板 id。 */
    readonly template: string;
    /** 图标表里的键；自定义没有。 */
    readonly logo: string | null;
    /** 不要密钥（本机服务）。 */
    readonly keyless: boolean;
    /** 要用户给地址：本机服务有缺省地址，自定义要自己填名称与地址。 */
    readonly address: "none" | "default" | "required";
    readonly defaultAddress?: string;
    /** 挑模型时的偏好（拿密钥的资料里那一份，接上模型面板用同一份），按顺序取第一个在这家列表里启用着的；都没有时取列表里第一个能用的。 */
    readonly prefer: ReadonlyArray<string>;
}

export const PROVIDER_OPTIONS: ReadonlyArray<ProviderOption> = [
    {id: "deepseek", template: "deepseek", logo: "deepseek", keyless: false, address: "none", prefer: guideOf("deepseek")?.prefer ?? []},
    {id: "openai", template: "openai", logo: "openai", keyless: false, address: "none", prefer: guideOf("openai")?.prefer ?? []},
    {id: "anthropic", template: "anthropic", logo: "anthropic", keyless: false, address: "none", prefer: guideOf("anthropic")?.prefer ?? []},
    {id: "google", template: "google", logo: "google", keyless: false, address: "none", prefer: guideOf("google")?.prefer ?? []},
    {id: "ollama", template: "blank-local", logo: "ollama", keyless: true, address: "default", defaultAddress: "http://localhost:11434/v1", prefer: []},
    {id: "custom", template: "blank-openai", logo: null, keyless: false, address: "required", prefer: []},
];

/** 界面按它说人话；对应 `ai.failures.<码>`。由共用流程的失败码换来（`FAILURES`），另加引导自己的“先填好名称与地址”“先粘贴密钥”。 */
export type ConnectFailure = "auth" | "network" | "address" | "quota" | "busy" | "model" | "noModel" | "needsWindow" | "address-required" | "key-required" | "unavailable" | "other";

export interface ConnectView {
    /** `choose` 是三张卡片，`form` 是六格服务商加填写区。 */
    readonly mode: "choose" | "form";
    readonly provider: ProviderId | null;
    readonly secret: string;
    readonly name: string;
    readonly address: string;
    readonly phase: "idle" | "working" | "connected" | "failed";
    readonly failure: ConnectFailure | null;
    /** 最近一次连通的结果。 */
    readonly connected: {
        readonly ms: number;
        readonly providerName: string;
        readonly reference: string;
        /** “主力”已经指向它。 */
        readonly bound: boolean;
        /** “主力”原来就绑着别的模型，没有换：界面给“设为默认写作帮手”。 */
        readonly keptMain: boolean;
    } | null;
}

export interface ConnectAi {
    readonly view: Readonly<{value: ConnectView}>;
    /** 点了六格里的一家：切到它的填写区（保留另一家已经建好的）。 */
    choose(provider: ProviderId): void;
    /** 回到三张卡片。 */
    leave(): void;
    enter(): void;
    set(field: "secret" | "name" | "address", value: string): void;
    connect(): Promise<void>;
    bindMain(): Promise<void>;
    /** 这次引导里已经连通过一家（收尾页的概况、“下一步”的写法用）。 */
    readonly everConnected: Readonly<{value: boolean}>;
    dispose(): void;
}

export interface ConnectAiOptions {
    readonly remote: RemoteUse<typeof modelsSettingsContract>;
    readonly clock: RuntimeClock;
    /** 等模型列表拉完的上限（毫秒）；测试给小的。 */
    readonly listingTimeoutMs?: number;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

const LISTING_TIMEOUT_MS = 20_000;
const MAIN_ROLE = "main";

/** 共用流程的失败码到引导的说法（`ai.failures.<码>`）。引导没有单独的“本机没回应”，与连不上同一句。 */
const FAILURES: Readonly<Record<ConnectFailureCode, ConnectFailure>> = {
    auth: "auth", quota: "quota", network: "network", local: "network", model: "model", busy: "busy", address: "address",
    "no-model": "noModel", window: "needsWindow", unavailable: "unavailable", other: "other",
};

export function createConnectAi(options: ConnectAiOptions): ConnectAi {
    const {remote, clock} = options;
    const connector = createModelConnector({remote, clock, listingTimeoutMs: options.listingTimeoutMs ?? LISTING_TIMEOUT_MS});
    const view = shallowRef<ConnectView>({mode: "choose", provider: null, secret: "", name: "", address: "", phase: "idle", failure: null, connected: null});
    const everConnected = shallowRef(false);
    /** 这次引导里自己建的服务商（空白模板按选项记；目录模板由共用流程按模板找）。 */
    const created = new Map<ProviderId, string>();
    let stopped = false;
    /** 在途的这次连接：换了服务商、离开或再点一次，旧的作废。 */
    let inflight: AbortController | null = null;
    const cancel = (): void => {
        inflight?.abort();
        inflight = null;
    };

    const set = (patch: Partial<ConnectView>): void => {
        if (!stopped) view.value = {...view.value, ...patch};
    };
    const optionOf = (id: ProviderId): ProviderOption => PROVIDER_OPTIONS.find((item) => item.id === id)!;

    /** 这一家在设置里已经有密钥（或本来就不要密钥）：留空可以重测；读不到状态时为 null。 */
    async function hasSavedKey(option: ProviderOption, known: string | undefined, address: string): Promise<boolean | null> {
        const now = await remote.snapshot({});
        if (!now.ok) return null;
        const provider = now.value.providers.find((item) => (isBlankTemplate(option.template) ? item.id === known || (item.template === option.template && item.baseUrl === address) : reusableFor(item, option.template)));
        if (provider === undefined) return false;
        return provider.auth === "none" || provider.key.kind === "keyless" || provider.key.kind === "stored" || (provider.key.kind === "env" && provider.key.found);
    }

    async function connect(): Promise<void> {
        const current = view.value;
        if (current.provider === null || current.phase === "working") return;
        const option = optionOf(current.provider);
        cancel();
        const mine = new AbortController();
        inflight = mine;
        set({phase: "working", failure: null, connected: null});
        const address = current.address.trim();
        const name = option.id === "ollama" ? "Ollama" : current.name.trim();
        if (option.address === "required" && (name === "" || address === "")) {
            set({phase: "failed", failure: "address-required"});
            return;
        }
        const known = created.get(option.id);
        if (!option.keyless && current.secret.trim() === "") {
            const saved = await hasSavedKey(option, known, address);
            if (mine.signal.aborted) return;
            // 没填、以前也没存过：不建服务商、不发请求，直接说要先粘贴。读不到状态时照常往下走，由共用流程说连不上。
            if (saved === false) {
                set({phase: "failed", failure: "key-required"});
                return;
            }
        }
        const result = await connector.connect({
            template: option.template,
            ...(known === undefined ? {} : {provider: known}),
            ...(option.address === "none" ? {} : {name, patch: {baseUrl: address}}),
            key: option.keyless ? "" : current.secret,
            prefer: option.prefer,
        }, {signal: mine.signal});
        if (result === null || mine.signal.aborted) return;
        if (result.provider === null) created.delete(option.id);
        else if (option.address !== "none") created.set(option.id, result.provider);
        if (!result.ok) {
            // 新建的那一家没接上就收回了，密钥留在框里；原来就有的那一家已经存下新密钥，界面状态里不再留。
            set({phase: "failed", failure: FAILURES[result.failure], ...(result.keySaved ? {secret: ""} : {})});
            return;
        }
        set({secret: ""});
        const after = await remote.snapshot({});
        if (mine.signal.aborted) return;
        const snapshot: ModelsSnapshot | null = after.ok ? after.value : null;
        const provider = snapshot?.providers.find((item) => item.id === result.provider);
        const main = snapshot?.roles.find((role) => role.id === MAIN_ROLE);
        // 主力没有绑定时自动绑到这一个；已经绑着别的（含绑着但不可用）的不动。
        const free = main === undefined || main.model === null;
        let bound = main?.model === result.reference;
        if (free) {
            const outcome = await connector.bindMain(result.reference);
            if (mine.signal.aborted) return;
            bound = outcome.ok;
            if (!outcome.ok) options.report("onboarding.bind-main-failed", "the main role could not be bound after a successful check", {failure: outcome.code});
        }
        everConnected.value = true;
        set({phase: "connected", connected: {ms: result.ms, providerName: provider?.name ?? option.id, reference: result.reference, bound, keptMain: !bound}});
    }

    return {
        view,
        everConnected,
        choose(provider) {
            cancel();
            const option = optionOf(provider);
            set({provider, secret: "", name: "", address: option.defaultAddress ?? "", phase: "idle", failure: null, connected: null});
        },
        enter() {
            set({mode: "form", provider: view.value.provider ?? "deepseek", ...(view.value.provider === null ? {phase: "idle", failure: null} : {})});
        },
        leave() {
            cancel();
            set({mode: "choose", phase: view.value.phase === "working" ? "idle" : view.value.phase, secret: ""});
        },
        set(field, value) {
            // 改了输入，上一次的结论作废：失败提示收起，连通的结果也不再对得上输入。
            set({[field]: value, ...(view.value.phase === "failed" ? {phase: "idle", failure: null} : {})} as Partial<ConnectView>);
        },
        connect,
        async bindMain() {
            const connected = view.value.connected;
            if (connected === null || connected.bound) return;
            const result = await connector.bindMain(connected.reference);
            if (result.ok) set({connected: {...connected, bound: true, keptMain: false}});
            else set({phase: "failed", failure: "unavailable"});
        },
        dispose() {
            stopped = true;
            cancel();
        },
    };
}
