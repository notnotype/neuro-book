/**
 * 接上模型面板的状态（docs/specs/models/connect.md 输出 1 到 9、16 与“状态与转换”）：每个窗口一份，收起右边栏、换场景再回来时
 * 填到一半的内容还在；刷新不保留。纯逻辑加 `shallowRef`，组件只读 `view` 与调方法，Lab 与测试都直接建它。
 *
 * - 一次只有一次连接在途：换一家、返回、再点一次都让旧的作废（`AbortController`），迟到的结果不改界面。已写下的设置留着。
 * - 密钥只在内存里；共用流程报告已经存下后清掉。没接上时留在框里，用户改一处就能再试。
 * - 接好了没有不由这里说：“开始用”只把主力绑上，宿主看快照里主力绑上了才拿掉面板（输出 7 与“时序与寿命”）。
 */

import {shallowRef} from "vue";
import type {Ref} from "vue";

import type {ProviderProxy} from "@notnotype/nb-models/config";
import type {ModelRow, ModelsSnapshot, Template} from "@notnotype/nb-models/contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {parseWindow} from "./format";
import {createModelConnector, guideOf, isSiliconFlowEndpoint, orderSiliconFlowModels, reusableFor} from "../../shared/contracts";
import type {ConnectFailureCode, ConnectRequest, modelsSettingsContract} from "../../shared/contracts";

/** 只要求方法表（`RemoteClient`）：窗口的 `remote.use` 与 Lab 的内存替身都能给。 */
type Remote = RemoteClient<typeof modelsSettingsContract>;

export type ConnectPage = "pick" | "ask" | "all" | "external" | "key" | "pick-model" | "all-models";

/** 两种自己填地址的接法；其余的目标是模板 id。 */
export const LOCAL_TARGET = "local";
export const RELAY_TARGET = "relay";
/** “ChatGPT 账号”那一行：要登录、没有填密钥的一页，面板状态不认它，由放面板的页面处理。 */
export const CHATGPT_TARGET = "openai-codex";

/** 外部 Agent 的目标：前缀加它的 id。检测与登录由宿主给（`ExternalAgentConnect`），面板状态只记开着哪一个。 */
export const EXTERNAL_TARGET = "external:";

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

export interface CurrentSettings {
    readonly api: string;
    readonly apis: readonly string[];
    readonly auth: "default" | "bearer" | "none";
    readonly autoAdd: boolean;
    readonly headers: Readonly<Record<string, string>>;
}

export type DetectState = {readonly state: "running"} | {readonly state: "same"} | {readonly state: "switched"; readonly api: string} | {readonly state: "none"; readonly reason: string};

const ALL_APIS = ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"] as const;
const BLANK_DEFAULT_API: Readonly<Record<string, string>> = {"blank-openai": "openai-completions", "blank-anthropic": "anthropic-messages", "blank-gemini": "google-generative-ai", "blank-local": "openai-completions"};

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
    /** 接不上时试过的模型 id（“没有这个模型”“不知道一次能读多少”说的就是它）；没挑到模型就失败时为 null。 */
    readonly failedModel: string | null;
    /** 失败为 `window` 时，列表里同样缺窗口、可以换来填的模型。 */
    readonly incomplete: readonly string[];
    readonly connected: ConnectedModel | null;
    /** 选模型页上现在选着的那一个。 */
    readonly chosen: ModelRow | null;
    readonly binding: boolean;
    readonly bindFailed: boolean;
    readonly templates: readonly Template[];
    /** “更多”里各项现在生效的值（这家已有时取它的，否则取模板的），草稿里没改的项按它显示。 */
    readonly current: CurrentSettings;
    /** “测一下”的结果；改了地址、密钥、格式或认证后收掉（输出 5）。 */
    readonly detect: DetectState | null;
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
    /** “测一下”：按现在填的先存下，再试四种接口格式；别的通过时换成那一种（输出 5）。 */
    detect(): Promise<void>;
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
    page: "pick", from: "pick", direction: "forward", target: null, draft: emptyDraft(), keySaved: false, phase: "idle", count: 0, failure: null, raw: null, failedModel: null, incomplete: [],
    connected: null, chosen: null, binding: false, bindFailed: false, templates: [], recommendedPrice: null,
    current: {api: "openai-completions", apis: ALL_APIS, auth: "default", autoAdd: true, headers: {}}, detect: null,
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
    const leaveKey = (): Partial<PanelView> => ({phase: "idle", failure: null, raw: null, failedModel: null, incomplete: []});

    async function choose(target: string): Promise<void> {
        cancel();
        if (target.startsWith(EXTERNAL_TARGET)) {
            patch({page: "external", direction: "forward", target, ...leaveKey()});
            return;
        }
        const draft0 = emptyDraft();
        const template = templateOf(target);
        const draft: KeyDraft = {...draft0, region: template !== undefined && template.regions.length > 0 ? template.regions.find((region) => region.id === "cn")?.id ?? template.regions[0]!.id : null};
        const from = view.value.page === "all" ? "all" : "pick";
        const templateId = templateIdOf(target);
        const tpl = templateOf(templateId);
        const blankApi = BLANK_DEFAULT_API[templateId];
        const fromTemplate: CurrentSettings = {
            api: blankApi ?? tpl?.routes[0]?.api ?? "openai-completions",
            apis: blankApi !== undefined ? ALL_APIS : (tpl?.routes.map((route) => route.api) ?? ALL_APIS),
            auth: templateId === "blank-local" || tpl?.access === "keyless" ? "none" : "default",
            autoAdd: true,
            headers: {},
        };
        patch({page: "key", from, direction: "forward", target, draft: {...draft, url: defaultUrl(target, draft)}, keySaved: false, ...leaveKey(), connected: null, chosen: null, bindFailed: false, current: fromTemplate, detect: null});
        // 同一模板在设置里已经有一家：沿用它，存过密钥时框里写“已经填过”（输出 4）。
        const now = await snapshot();
        if (view.value.target !== target) return;
        const existing = now?.providers.find((provider) => (created.get(target) ?? null) === provider.id || (target !== LOCAL_TARGET && target !== RELAY_TARGET && reusableFor(provider, target)));
        if (existing === undefined) return;
        const keySaved = existing.key.kind === "stored" || (existing.key.kind === "env" && existing.key.found);
        let draftNow = view.value.draft;
        if (existing.baseUrl !== null && (target === LOCAL_TARGET || target === RELAY_TARGET)) draftNow = {...draftNow, url: existing.baseUrl};
        if (existing.region !== null) draftNow = {...draftNow, region: existing.region, url: defaultUrl(target, {...draftNow, region: existing.region})};
        const api = existing.api ?? existing.templateApi ?? fromTemplate.api;
        patch({keySaved, draft: draftNow, current: {api, apis: fromTemplate.apis.includes(api) ? fromTemplate.apis : [...fromTemplate.apis, api], auth: existing.auth, autoAdd: existing.followSource, headers: existing.headers}});
    }

    function back(): boolean {
        const current = view.value;
        cancel();
        switch (current.page) {
            case "pick": return true;
            case "ask":
            case "all": patch({page: "pick", direction: "back"}); return false;
            case "external": patch({page: "all", direction: "back"}); return false;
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
        // 正在补“一次能读多少”时除外：那一格就在失败说明里，刚敲一个字就把它收掉，用户永远填不完。
        const answering = current.failure === "window" && (field === "modelWindow" || field === "modelName");
        const connection = field === "url" || field === "key" || field === "api" || field === "auth" || field === "headers" || field === "region" || field === "local";
        patch({draft, ...(current.failure !== null && current.phase === "idle" && !answering ? {failure: null, raw: null, incomplete: []} : {}), ...(connection && current.detect?.state !== "running" ? {detect: null} : {})});
    }

    /** 现在填的内容换成共用流程的请求；只放改过的项（输出 5）。`asked` 是失败说明里正在问窗口的那个模型，用户没改名字时填的就是它的。 */
    function requestOf(target: string, draft: KeyDraft, asked: string | null = null): ConnectRequest | null {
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
        const window = parseWindow(draft.modelWindow);
        const modelId = draft.modelName.trim() || (asked ?? "");
        const mine = created.get(target);
        return {
            template,
            ...(mine === undefined ? {} : {provider: mine}),
            ...(name === undefined ? {} : {name}),
            ...(draft.region === null ? {} : {region: draft.region}),
            key: draft.key,
            patch: patchOf as ConnectRequest["patch"] & object,
            ...(modelId !== "" ? {model: {id: modelId, ...(window === null ? {} : {contextWindow: window})}} : window === null ? {} : {assumeWindow: window}),
            prefer: guideOf(template)?.prefer ?? [],
        };
    }

    /** 中转站与本机：再接时沿用这个面板建过、还在设置里的那一家。 */
    function remember(target: string, provider: string | null): void {
        if (target !== LOCAL_TARGET && target !== RELAY_TARGET) return;
        if (provider === null) created.delete(target);
        else created.set(target, provider);
    }

    async function connect(): Promise<void> {
        const current = view.value;
        if (current.target === null || current.phase !== "idle") return;
        const target = current.target;
        const request = requestOf(target, current.draft, current.failure === "window" ? current.failedModel : null);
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
        remember(target, result.provider);
        if (!result.ok) {
            // 密钥不对时框里留着刚贴的那一把，也不写“已经填过”：存着的就是这一把错的。
            const wrongKey = result.failure === "auth";
            const keySaved = !wrongKey && (result.provider === null ? false : view.value.keySaved || result.keySaved);
            patch({phase: "idle", failure: result.failure, raw: result.raw, failedModel: result.model ?? null, incomplete: result.incomplete ?? (result.failure === "window" ? current.incomplete : []), keySaved, ...(result.keySaved && !wrongKey ? {draft: {...view.value.draft, key: ""}} : {})});
            return;
        }
        patch({phase: "idle", page: "pick-model", direction: "forward", connected: {provider: result.provider, row: result.model}, chosen: result.model, keySaved: true, draft: {...view.value.draft, key: ""}, bindFailed: false});
    }

    async function detect(): Promise<void> {
        const current = view.value;
        if (current.target === null || current.phase !== "idle" || current.detect?.state === "running") return;
        const request = requestOf(current.target, current.draft);
        if (request === null) {
            patch({failure: "address", raw: null});
            return;
        }
        cancel();
        const mine = new AbortController();
        inflight = mine;
        patch({detect: {state: "running"}});
        const prepared = await connector.prepare(request, {signal: mine.signal});
        if (prepared === null) return;
        if (mine.signal.aborted) {
            if (prepared.ok) await prepared.discard();
            return;
        }
        if (!prepared.ok) {
            patch({detect: null, failure: prepared.failure, raw: prepared.raw, ...(prepared.keySaved ? {keySaved: true, draft: {...view.value.draft, key: ""}} : {})});
            return;
        }
        const target = current.target;
        remember(target, prepared.provider);
        /** 四种格式都不通、或试到一半作废：新建的那一家不留。 */
        const discard = async (): Promise<void> => {
            await prepared.discard();
            const kept = (await snapshot())?.providers.some((provider) => provider.id === prepared.provider) === true;
            if (!kept && created.get(target) === prepared.provider) created.delete(target);
        };
        const modelId = current.draft.modelName.trim();
        const result = await remote.detectApi({provider: prepared.provider, ...(modelId === "" ? {} : {model: modelId})});
        if (mine.signal.aborted) {
            await discard();
            return;
        }
        if (!result.ok) {
            await discard();
            if (mine.signal.aborted) return;
            inflight = null;
            patch({detect: {state: "none", reason: result.code}});
            return;
        }
        const api = current.draft.api ?? current.current.api;
        if (result.value.results.some((row) => row.api === api && row.ok)) {
            patch({detect: {state: "same"}});
            return;
        }
        const working = result.value.results.find((row) => row.ok);
        if (working === undefined) {
            await discard();
            if (mine.signal.aborted) return;
            inflight = null;
            const first = result.value.results.find((row) => row.api === api) ?? result.value.results[0];
            patch({detect: {state: "none", reason: first === undefined ? "" : first.status === null ? first.code ?? first.message : `${String(first.status)} ${first.message}`.trim()}});
            return;
        }
        const adopted = await remote.adoptApi({provider: prepared.provider, api: working.api, connection: working.connection});
        if (mine.signal.aborted) return;
        if (!adopted.ok) {
            patch({detect: {state: "none", reason: adopted.code}});
            return;
        }
        // 已经写进设置：草稿里不再算改动，显示的现值换成它。
        patch({detect: {state: "switched", api: working.api}, draft: {...view.value.draft, api: null}, current: {...view.value.current, api: working.api, apis: view.value.current.apis.includes(working.api) ? view.value.current.apis : [...view.value.current.apis, working.api]}});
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
        const target = view.value.target ?? "";
        const siliconFlow = isSiliconFlowEndpoint(templateIdOf(target), view.value.draft.url || defaultUrl(target, view.value.draft));
        return [...orderSiliconFlowModels(rows, siliconFlow)];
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
        detect,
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
