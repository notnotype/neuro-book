/**
 * 引导第四步“填写我自己的 AI 密钥”的流程（docs/specs/onboarding/first-run.md“连接 AI”）：选一家服务商、粘贴密钥、真实测一次连通、
 * 连通后把它设成“主力”角色的模型。全部经 `nbook.models/settings` 远程合同，和设置里的“服务商与模型”页是同一条写入路径。纯逻辑，不碰
 * DOM：时钟与远程由入口注入，测试用真实的模型服务端加本机假端点。
 *
 * 几处刻意的选择：
 * - 不重复建服务商：同一模板在设置里已经有一家时直接用它（来回切换服务商、重试都落在同一家）；空白模板（本机服务、自定义）只复用这次
 *   引导里自己建的那一家，因为别人建的那几家地址与用途不明。
 * - 先等服务商的模型列表拉完再挑模型：设好密钥后列表是异步拉的，立刻读会读到空。
 * - 绑定“主力”只在它还没有绑定时自动做；已经绑着别的模型时不静默覆盖，连通后由用户点“设为默认写作帮手”。
 * - 失败给分好类的码，界面按码说人话（`failures.*`），不显示服务商原文里的术语。
 */

import {shallowRef} from "vue";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import type {modelsSettingsContract, ModelRow, ModelsSnapshot, Template} from "nbook/plugins/models/shared/contracts";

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
    /** 挑模型时的偏好，按顺序取第一个在这家列表里启用着的；都没有时取列表里第一个能用的。 */
    readonly prefer: ReadonlyArray<string>;
}

export const PROVIDER_OPTIONS: ReadonlyArray<ProviderOption> = [
    {id: "deepseek", template: "deepseek", logo: "deepseek", keyless: false, address: "none", prefer: ["deepseek-v4-flash", "deepseek-flash", "deepseek-v4-pro"]},
    {id: "openai", template: "openai", logo: "openai", keyless: false, address: "none", prefer: ["gpt-5.4-mini", "gpt-5-mini", "gpt-4.1-mini", "gpt-4o-mini"]},
    {id: "anthropic", template: "anthropic", logo: "anthropic", keyless: false, address: "none", prefer: ["claude-sonnet-5-5", "claude-sonnet-4-6", "claude-haiku-5-5", "claude-haiku-4-5"]},
    {id: "google", template: "google", logo: "google", keyless: false, address: "none", prefer: ["gemini-3.5-flash", "gemini-2.5-flash", "gemini-flash-latest"]},
    {id: "ollama", template: "blank-local", logo: "ollama", keyless: true, address: "default", defaultAddress: "http://localhost:11434/v1", prefer: []},
    {id: "custom", template: "blank-openai", logo: null, keyless: false, address: "required", prefer: []},
];

/** 界面按它说人话；对应 `ai.failures.<码>`。 */
export type ConnectFailure = "auth" | "network" | "address" | "quota" | "noModel" | "needsWindow" | "address-required" | "unavailable" | "other";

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
const POLL_MS = 500;
const MAIN_ROLE = "main";

/** 检测失败的类别（模型服务的 `kind`）到界面的说法；认不出的归“其它”。 */
export function failureOf(kind: string): ConnectFailure {
    if (kind === "auth" || kind === "permission" || kind === "credentials") return "auth";
    if (kind === "network" || kind === "timeout" || kind === "proxy") return "network";
    if (kind === "not-found") return "address";
    if (kind === "rate-limit" || kind === "quota" || kind === "billing") return "quota";
    return "other";
}

export function createConnectAi(options: ConnectAiOptions): ConnectAi {
    const {remote, clock} = options;
    const timeoutMs = options.listingTimeoutMs ?? LISTING_TIMEOUT_MS;
    const view = shallowRef<ConnectView>({mode: "choose", provider: null, secret: "", name: "", address: "", phase: "idle", failure: null, connected: null});
    const everConnected = shallowRef(false);
    /** 这次引导里自己建的服务商（空白模板按选项记，目录模板直接按模板找）。 */
    const created = new Map<ProviderId, string>();
    let stopped = false;
    let templates: ReadonlyArray<Template> | null = null;
    /** 当前这次连接的序号：中途换了服务商或离开，旧的结果作废。 */
    let attempt = 0;

    const set = (patch: Partial<ConnectView>): void => {
        if (!stopped) view.value = {...view.value, ...patch};
    };
    const optionOf = (id: ProviderId): ProviderOption => PROVIDER_OPTIONS.find((item) => item.id === id)!;
    const sleep = (ms: number): Promise<void> => new Promise((resolve) => void clock.schedule(resolve, ms));

    const fail = (failure: ConnectFailure, mine: number): void => {
        if (mine === attempt) set({phase: "failed", failure});
    };

    const snapshot = async (): Promise<ModelsSnapshot | null> => {
        const result = await remote.snapshot({});
        return result.ok ? result.value : null;
    };

    /** 取到（或建出）这家服务商的配置 id；失败交回要说的失败码。 */
    async function ensureProvider(option: ProviderOption, current: ConnectView): Promise<{readonly id: string} | {readonly failure: ConnectFailure}> {
        const known = created.get(option.id);
        const now = await snapshot();
        if (now === null) return {failure: "unavailable"};
        const address = current.address.trim();
        if (known !== undefined && now.providers.some((provider) => provider.id === known)) {
            if (option.address !== "none") {
                const existing = now.providers.find((provider) => provider.id === known)!;
                if (address !== "" && existing.baseUrl !== address) {
                    const updated = await remote.updateProvider({id: known, patch: {baseUrl: address}});
                    if (!updated.ok) return {failure: "address"};
                }
            }
            return {id: known};
        }
        if (option.address === "none") {
            const existing = now.providers.find((provider) => provider.template === option.template);
            if (existing !== undefined) return {id: existing.id};
        }
        templates ??= await (async () => {
            const result = await remote.templates({});
            return result.ok ? result.value : [];
        })();
        const template = templates.find((item) => item.id === option.template);
        if (template === undefined || !template.addable) return {failure: "other"};
        const name = option.id === "ollama" ? "Ollama" : current.name.trim();
        if (option.address === "required" && (name === "" || address === "")) return {failure: "address-required"};
        const added = await remote.addProvider({template: option.template, ...(option.address === "none" ? {} : {name, baseUrl: address})});
        if (!added.ok) return {failure: "address"};
        if (option.address !== "none") created.set(option.id, added.value.id);
        return {id: added.value.id};
    }

    /** 等这家的模型列表拉完，挑一个能用的；没有时说清为什么没有。 */
    async function pickModel(option: ProviderOption, providerId: string, mine: number): Promise<{readonly model: ModelRow} | {readonly failure: ConnectFailure}> {
        const deadline = clock.now() + timeoutMs;
        let triggered = false;
        let sawIncomplete = false;
        for (;;) {
            if (mine !== attempt || stopped) return {failure: "other"};
            const page = await remote.providerModels({provider: providerId, scope: "listed", offset: 0, limit: 200});
            const rows = page.ok ? page.value.rows : [];
            const usable = rows.filter((row) => row.enabled && row.usable);
            sawIncomplete = rows.some((row) => row.status === "incomplete");
            const now = await snapshot();
            const provider = now?.providers.find((item) => item.id === providerId);
            const refreshing = provider?.source.refreshing === true;
            // 空白模板（本机服务、自定义）没有目录里的模型，要等服务商的列表拉到；设好密钥或地址后服务端会拉，这里补一次受理，免得等不到。
            if (usable.length === 0 && !refreshing && !triggered && option.template.startsWith("blank-")) {
                triggered = true;
                await remote.refreshSource({provider: providerId});
                continue;
            }
            if (usable.length > 0 && !refreshing) {
                const preferred = option.prefer.map((id) => usable.find((row) => row.id === id)).find((row) => row !== undefined);
                return {model: preferred ?? usable[0]!};
            }
            if (clock.now() >= deadline || (!refreshing && usable.length === 0 && provider?.source.error !== null && provider?.source.error !== undefined)) break;
            await sleep(POLL_MS);
        }
        return {failure: sawIncomplete ? "needsWindow" : "noModel"};
    }

    async function connect(): Promise<void> {
        const current = view.value;
        if (current.provider === null || current.phase === "working") return;
        const option = optionOf(current.provider);
        const mine = (attempt += 1);
        set({phase: "working", failure: null, connected: null});
        const secret = current.secret.trim();
        if (!option.keyless && secret === "") {
            // 已经在这次引导里设好过密钥的服务商，重新测试不必再贴一遍。
            const known = created.get(option.id);
            const now = known === undefined ? null : await snapshot();
            if (known === undefined || now?.providers.find((provider) => provider.id === known)?.key.kind !== "stored") {
                // 目录模板可能是设置里早就配好的：下面按快照里的密钥状态再判一次。
                const existing = (await snapshot())?.providers.find((provider) => provider.template === option.template);
                if (existing?.key.kind !== "stored" && existing?.key.kind !== "env") return fail("auth", mine);
            }
        }
        const ensured = await ensureProvider(option, current);
        if (mine !== attempt) return;
        if ("failure" in ensured) return fail(ensured.failure, mine);
        const providerId = ensured.id;
        if (!option.keyless && secret !== "") {
            const written = await remote.setKey({provider: providerId, value: secret});
            if (mine !== attempt) return;
            // 密钥写下后不再留在界面状态里。
            if (!written.ok && written.code !== "partially-applied") return fail(written.code === "credentials-unavailable" ? "unavailable" : "other", mine);
            set({secret: ""});
        }
        const picked = await pickModel(option, providerId, mine);
        if (mine !== attempt) return;
        if ("failure" in picked) return fail(picked.failure, mine);

        const started = clock.now();
        const checked = await remote.check({provider: providerId, model: picked.model.id});
        if (mine !== attempt) return;
        if (!checked.ok) return fail("unavailable", mine);
        if (!checked.value.ok) return fail(failureOf(checked.value.kind), mine);
        const ms = Math.max(1, Math.round(clock.now() - started));

        const after = await snapshot();
        const provider = after?.providers.find((item) => item.id === providerId);
        const reference = `${providerId}/${picked.model.id}`;
        const main = after?.roles.find((role) => role.id === MAIN_ROLE);
        // 主力没有绑定时自动绑到这一个；已经绑着别的（含绑着但不可用）的不动。
        const free = main === undefined || main.model === null;
        let bound = main?.model === reference;
        if (free) {
            const result = await remote.setRole({id: MAIN_ROLE, model: reference});
            if (mine !== attempt) return;
            bound = result.ok;
            if (!result.ok) options.report("onboarding.bind-main-failed", "the main role could not be bound after a successful check", {failure: result.code});
        }
        everConnected.value = true;
        set({phase: "connected", connected: {ms, providerName: provider?.name ?? option.id, reference, bound, keptMain: !bound}});
    }

    return {
        view,
        everConnected,
        choose(provider) {
            attempt += 1;
            const option = optionOf(provider);
            set({provider, secret: "", name: "", address: option.defaultAddress ?? "", phase: "idle", failure: null, connected: null});
        },
        enter() {
            set({mode: "form", provider: view.value.provider ?? "deepseek", ...(view.value.provider === null ? {phase: "idle", failure: null} : {})});
        },
        leave() {
            attempt += 1;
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
            const result = await remote.setRole({id: MAIN_ROLE, model: connected.reference});
            if (result.ok) set({connected: {...connected, bound: true, keptMain: false}});
            else set({phase: "failed", failure: "unavailable"});
        },
        dispose() {
            stopped = true;
            attempt += 1;
        },
    };
}
