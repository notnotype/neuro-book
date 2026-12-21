/**
 * 接上模型面板的状态（docs/specs/models/connect.md 输出 1 到 9、16 与“状态与转换”）：每个窗口一份，收起右边栏、换场景再回来时
 * 填到一半的内容还在；刷新不保留。纯逻辑加 `shallowRef`，组件只读 `view` 与调方法，Lab 与测试都直接建它。
 *
 * - 一次只有一次连接在途：换一家、返回、再点一次都让旧的作废（`AbortController`），迟到的结果不改界面。已写下的设置留着。
 * - 密钥只在内存里；共用流程报告已经存下后清掉。
 * - 接好了没有不由这里说：“开始用”只把主力绑上，宿主看快照里主力绑上了才拿掉面板（输出 7 与“时序与寿命”）。
 */

import {shallowRef} from "vue";
import type {Ref} from "vue";

import type {ProviderProxy} from "@notnotype/nb-models/config";
import type {ModelRow, ModelsSnapshot, Template} from "@notnotype/nb-models/contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import {createModelConnector, guideOf} from "../../shared/contracts";
import type {ConnectFailureCode, ConnectRequest, modelsSettingsContract} from "../../shared/contracts";

type Remote = RemoteUse<typeof modelsSettingsContract>;

export type ConnectPage = "pick" | "ask" | "all" | "key" | "pick-model" | "all-models";

/** 两种自己填地址的接法；其余的目标是模板 id。 */
export const LOCAL_TARGET = "local";
export const RELAY_TARGET = "relay";

/** “这台电脑上的模型”能选的软件：缺省端口与下载页（输出 4）。 */
export const LOCAL_APPS = {
    ollama: {name: "Ollama", port: 11434, download: "https://ollama.com/download"},
    lmstudio: {name: "LM Studio", port: 1234, download: "https://lmstudio.ai/download"},
    vllm: {name: "vLLM", port: 8000, download: null},
} as const;
export type LocalApp = keyof typeof LOCAL_APPS;

/** 页面上的 DeepSeek 推荐卡：读 10 万字约多少钱要先取模板的单价（输出 1、16）。 */
export const RECOMMENDED = "deepseek";
/** 选一家页上推荐之下的四家。 */
export const COMMON_TARGETS = ["moonshot", "zhipu-coding-plan", "openai", "google"] as const;

export type ProxyChoice = "app" | "system" | "custom" | "direct";

export interface KeyDraft {
    readonly key: string;
    readonly region: string | null;
    readonly local: LocalApp;
    /** 现在填的接口地址；目录模板缺省是模板的地址，改过才写进设置。 */
    readonly url: string;
    /** “更多”里的各项；null 是没改过（跟随模板或服务商现在的值）。 */
    readonly api: string | null;
    readonly auth: "default" | "bearer" | "none" | null;
    readonly proxy: ProxyChoice | null;
    readonly proxyUrl: string;
    readonly headers: Readonly<Record<string, string>> | null;
    readonly modelName: string;
    readonly modelWindow: string;
    readonly autoAdd: boolean | null;
}

export interface ConnectedModel {
    readonly provider: string;
    readonly row: ModelRow;
}

export interface PanelView {
    readonly page: ConnectPage;
    /** 填密钥从哪一页来：返回回到那里（输出 2）。 */
    readonly from: "pick" | "all";
    /** 换页的方向，给过渡用。 */
    readonly direction: "forward" | "back";
    readonly target: string | null;
    readonly draft: KeyDraft;
    /** 这家在设置里已经有，而且存过密钥（或在环境变量里）：密钥框写“已经填过”，可以留空。 */
    readonly keySaved: boolean;
    readonly phase: "idle" | "connecting" | "listed" | "checking";
    readonly count: number;
    readonly failure: ConnectFailureCode | null;
    readonly raw: string | null;
    readonly connected: ConnectedModel | null;
    /** 选模型页上现在选着的那一个。 */
    readonly chosen: ModelRow | null;
    readonly binding: boolean;
    readonly bindFailed: boolean;
    readonly templates: readonly Template[];
    /** 推荐卡上用的那个模型的单价（取不到为 null，不显示价钱）。 */
    readonly recommendedPrice: readonly [number, number, number, number] | null;
}

export interface ConnectPanelState {
    readonly view: Readonly<Ref<PanelView>>;
    /** 第一次显示时读模板表与推荐的单价；已读过不再读。 */
    load(): Promise<void>;
    go(page: "ask" | "all"): void;
    choose(target: string): Promise<void>;
    /** 返回（输出 2）。在选一家页上返回交给宿主：交回 true 表示要离开面板。 */
    back(): boolean;
    set<Field extends keyof KeyDraft>(field: Field, value: KeyDraft[Field]): void;
    connect(): Promise<void>;
    /** 选模型页的菜单：这家常用的几个（按偏好）。 */
    commonModels(): Promise<readonly ModelRow[]>;
    /** 全部模型页：这家能用的模型，按名字过滤。 */
    allModels(): Promise<readonly ModelRow[]>;
    pickModel(row: ModelRow): void;
    openAllModels(): void;
    use(): Promise<void>;
    reset(): void;
    dispose(): void;
}

export interface ConnectPanelOptions {
    readonly remote: Remote;
    readonly clock: RuntimeClock;
    readonly listingTimeoutMs?: number;
}

const emptyDraft = (): KeyDraft => ({key: "", region: null, local: "ollama", url: "", api: null, auth: null, proxy: null, proxyUrl: "", headers: null, modelName: "", modelWindow: "", autoAdd: null});
const initialView = (): PanelView => ({
    page: "pick", from: "pick", direction: "forward", target: null, draft: emptyDraft(), keySaved: false, phase: "idle", count: 0, failure: null, raw: null,
    connected: null, chosen: null, binding: false, bindFailed: false, templates: [], recommendedPrice: null,
});

const localUrl = (app: LocalApp): string => `http://localhost:${String(LOCAL_APPS[app].port)}/v1`;

/** 中转站的名称取地址的主机名，不另问（输出 4）。地址不合规时交回 null。 */
export function relayName(url: string): string | null {
    try {
        const parsed = new URL(url.trim());
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.hostname : null;
    } catch {
        return null;
    }
}

export function createConnectPanel(options: ConnectPanelOptions): ConnectPanelState {
    const {remote} = options;
    const connector = createModelConnector({remote, clock: options.clock, ...(options.listingTimeoutMs === undefined ? {} : {listingTimeoutMs: options.listingTimeoutMs})});
    const view = shallowRef<PanelView>(initialView());
    /** 这个面板自己建过的服务商（中转站、本机按目标记），再接时沿用。 */
    const created = new Map<string, string>();
    let inflight: AbortController | null = null;
    let loaded: Promise<void> | null = null;
    let disposed = false;

    const patch = (next: Partial<PanelView>): void => {
        if (!disposed) view.value = {...view.value, ...next};
    };
    const cancel = (): void => {
        inflight?.abort();
        inflight = null;
    };
    const templateOf = (id: string): Template | undefined => view.value.templates.find((template) => template.id === id);
    const templateIdOf = (target: string): string => (target === LOCAL_TARGET ? "blank-local" : target === RELAY_TARGET ? "blank-openai" : target);
    const defaultUrl = (target: string, draft: KeyDraft): string => {
        if (target === LOCAL_TARGET) return localUrl(draft.local);
        if (target === RELAY_TARGET) return "";
        const template = templateOf(target);
        return template?.regions.find((region) => region.id === draft.region)?.baseUrl ?? template?.routes[0]?.baseUrl ?? "";
    };
    const snapshot = async (): Promise<ModelsSnapshot | null> => {
        const result = await remote.snapshot({});
        return result.ok ? result.value : null;
    };

    function load(): Promise<void> {
        loaded ??= (async () => {
            const templates = await remote.templates({});
            const prefer = guideOf(RECOMMENDED)?.prefer ?? [];
            const rows = prefer.length === 0 ? null : await remote.templateModels({template: RECOMMENDED, ids: [...prefer]});
            const priced = rows?.ok === true ? prefer.map((id) => rows.value.find((row) => row.id === id)).find((row) => row !== undefined) : undefined;
            patch({templates: templates.ok ? templates.value : [], recommendedPrice: priced?.price ?? null});
        })();
        return loaded;
    }

    /** 换页时收掉上一页的结论：失败说明、进度。 */
    const leaveKey = (): Partial<PanelView> => ({phase: "idle", failure: null, raw: null});

    async function choose(target: string): Promise<void> {
        cancel();
        const draft0 = emptyDraft();
        const template = templateOf(target);
        const draft: KeyDraft = {...draft0, region: template !== undefined && template.regions.length > 0 ? template.regions.find((region) => region.id === "cn")?.id ?? template.regions[0]!.id : null};
        const from = view.value.page === "all" ? "all" : "pick";
        patch({page: "key", from, direction: "forward", target, draft: {...draft, url: defaultUrl(target, draft)}, keySaved: false, ...leaveKey(), connected: null, chosen: null, bindFailed: false});
        // 同一模板在设置里已经有一家：沿用它，存过密钥时框里写“已经填过”（输出 4）。
        const now = await snapshot();
        if (view.value.target !== target) return;
        const existing = now?.providers.find((provider) => (created.get(target) ?? null) === provider.id || (target !== LOCAL_TARGET && target !== RELAY_TARGET && provider.template === target));
        if (existing === undefined) return;
        const keySaved = existing.key.kind === "stored" || (existing.key.kind === "env" && existing.key.found);
        let draftNow = view.value.draft;
        if (existing.baseUrl !== null && (target === LOCAL_TARGET || target === RELAY_TARGET)) draftNow = {...draftNow, url: existing.baseUrl};
        if (existing.region !== null) draftNow = {...draftNow, region: existing.region, url: defaultUrl(target, {...draftNow, region: existing.region})};
        patch({keySaved, draft: draftNow});
    }

    function back(): boolean {
        const current = view.value;
        cancel();
        switch (current.page) {
            case "pick": return true;
            case "ask":
            case "all": patch({page: "pick", direction: "back"}); return false;
            case "key": patch({page: current.from, direction: "back", ...leaveKey()}); return false;
            case "pick-model": patch({page: "key", direction: "back", ...leaveKey()}); return false;
            case "all-models": patch({page: "pick-model", direction: "back"}); return false;
        }
    }

    function set<Field extends keyof KeyDraft>(field: Field, value: KeyDraft[Field]): void {
        const current = view.value;
        let draft: KeyDraft = {...current.draft, [field]: value};
        // 换了本机软件或地区：地址跟着换成那一个的缺省地址（用户改过地址的也换，与定稿一致：选哪个就填哪个的地址）。
        if ((field === "local" || field === "region") && current.target !== null) draft = {...draft, url: defaultUrl(current.target, draft)};
        // 改了输入，上一次的失败说明作废（输出 6）。密钥框里清掉的“已经填过”不变。
        patch({draft, ...(current.failure !== null && current.phase === "idle" ? {failure: null, raw: null} : {})});
    }

    /** 现在填的内容换成共用流程的请求；只放改过的项（输出 5）。 */
    function requestOf(target: string, draft: KeyDraft): ConnectRequest | null {
        const template = templateIdOf(target);
        const url = draft.url.trim();
        const patchOf: Record<string, unknown> = {};
        if (target === LOCAL_TARGET || target === RELAY_TARGET) patchOf.baseUrl = url;
        else if (url !== "" && url !== defaultUrl(target, draft)) patchOf.baseUrl = url;
        if (draft.api !== null) patchOf.api = draft.api;
        if (draft.auth !== null) patchOf.auth = draft.auth;
        if (draft.headers !== null) patchOf.headers = draft.headers;
        if (draft.autoAdd !== null) patchOf.followSource = draft.autoAdd;
        if (draft.proxy !== null) {
            const proxy: ProviderProxy | null = draft.proxy === "app" ? null : draft.proxy === "custom" ? (draft.proxyUrl.trim() === "" ? null : {mode: "custom", url: draft.proxyUrl.trim()}) : {mode: draft.proxy};
            patchOf.proxy = proxy;
        }
        const name = target === LOCAL_TARGET ? LOCAL_APPS[draft.local].name : target === RELAY_TARGET ? relayName(url) : undefined;
        if (name === null) return null;
        const window = Number(draft.modelWindow.trim());
        const modelId = draft.modelName.trim();
        const mine = created.get(target);
        return {
            template,
            ...(mine === undefined ? {} : {provider: mine}),
            ...(name === undefined ? {} : {name}),
            ...(draft.region === null ? {} : {region: draft.region}),
            key: draft.key,
            patch: patchOf as ConnectRequest["patch"] & object,
            ...(modelId === "" ? {} : {model: {id: modelId, ...(Number.isInteger(window) && window > 0 ? {contextWindow: window} : {})}}),
            prefer: guideOf(template)?.prefer ?? [],
        };
    }

    async function connect(): Promise<void> {
        const current = view.value;
        if (current.target === null || current.phase !== "idle") return;
        const target = current.target;
        const request = requestOf(target, current.draft);
        if (request === null) {
            patch({failure: "address", raw: null});
            return;
        }
        cancel();
        const mine = new AbortController();
        inflight = mine;
        patch({phase: "connecting", count: 0, failure: null, raw: null});
        const result = await connector.connect(request, {signal: mine.signal, progress: (step) => {
            if (!mine.signal.aborted) patch(step.phase === "listed" ? {phase: "listed", count: step.count} : {phase: step.phase});
        }});
        if (result === null || mine.signal.aborted) return;
        inflight = null;
        if (result.provider !== null && (target === LOCAL_TARGET || target === RELAY_TARGET)) created.set(target, result.provider);
        if (!result.ok) {
            const keySaved = view.value.keySaved || result.keySaved;
            patch({phase: "idle", failure: result.failure, raw: result.raw, keySaved, ...(result.keySaved ? {draft: {...view.value.draft, key: ""}} : {})});
            return;
        }
        patch({phase: "idle", page: "pick-model", direction: "forward", connected: {provider: result.provider, row: result.model}, chosen: result.model, keySaved: true, draft: {...view.value.draft, key: ""}, bindFailed: false});
    }

    async function usableRows(provider: string): Promise<ModelRow[]> {
        const rows: ModelRow[] = [];
        let revision: string | undefined;
        for (let offset: number | null = 0; offset !== null;) {
            const page = await remote.providerModels({provider, scope: "listed", offset, limit: 200, ...(revision === undefined ? {} : {revision})});
            if (!page.ok) break;
            revision = page.value.revision;
            rows.push(...page.value.rows.filter((row) => row.enabled && row.usable));
            offset = page.value.nextOffset;
        }
        return rows;
    }

    return {
        view,
        load,
        go(page) {
            cancel();
            patch({page, direction: "forward"});
        },
        choose,
        back,
        set,
        connect,
        async commonModels() {
            const connected = view.value.connected;
            if (connected === null) return [];
            const prefer = guideOf(templateIdOf(view.value.target ?? ""))?.prefer ?? [];
            if (prefer.length > 0) {
                const found = await remote.modelsByReference({references: prefer.map((id) => `${connected.provider}/${id}`)});
                const rows = found.ok ? found.value.flatMap((item) => (item.row !== null && item.row.enabled && item.row.usable ? [item.row] : [])) : [];
                if (rows.length > 0) return rows;
            }
            return (await usableRows(connected.provider)).slice(0, 3);
        },
        async allModels() {
            const connected = view.value.connected;
            return connected === null ? [] : usableRows(connected.provider);
        },
        pickModel(row) {
            patch({chosen: row, bindFailed: false, ...(view.value.page === "all-models" ? {page: "pick-model", direction: "back"} : {})});
        },
        openAllModels() {
            patch({page: "all-models", direction: "forward"});
        },
        async use() {
            const current = view.value;
            if (current.connected === null || current.chosen === null || current.binding) return;
            patch({binding: true, bindFailed: false});
            const result = await connector.bindMain(`${current.connected.provider}/${current.chosen.id}`);
            patch({binding: false, bindFailed: !result.ok});
        },
        reset() {
            cancel();
            view.value = {...initialView(), templates: view.value.templates, recommendedPrice: view.value.recommendedPrice};
        },
        dispose() {
            cancel();
            disposed = true;
        },
    };
}
