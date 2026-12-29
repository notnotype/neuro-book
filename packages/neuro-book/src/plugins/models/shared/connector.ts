/**
 * 接上模型的流程（docs/specs/models/connect.md“状态与转换”与输出 4 到 13）：找到或建出服务商、写用户改过的项、写密钥、拉一次列表
 * 并等它拉完、挑一个模型、真的连一次。接上模型面板与新手引导的“连接 AI”共用这一份。纯逻辑，不碰 DOM；全部经远程合同
 * `nbook.models/settings` 写，和设置页同一条写入路径。时钟与远程由调用方注入，测试用真实的模型服务端加本机假端点。
 *
 * 顺序有讲究：
 * - 先写地址、代理、请求头，再写密钥。密钥一写下服务端就会去拉列表，要用对的地址与代理。
 * - 总是再调一次 `refreshSource`，然后等 `refreshing` 变回 false：改了地址、沿用已存的密钥、不要密钥、关了自动更新时，服务端都不会
 *   自己去拉。旧的 `error` 在新一轮开始时不清，所以要看 `refreshing`，不能单看 `error`。
 * - 目录模板自带成员，等列表最多 `catalogWaitMs` 就往下走；空白模板只有列表里的成员，等到落定（上限 `listingTimeoutMs`）。
 *
 * 只有接上了的才留在设置里（输出 13）：这次新建的那一家，没接上或中途作废就连同密钥删掉。原来就有的那一家不删。设置页、对话与别的
 * 窗口因此看不到没验证过的服务商。
 *
 * 作废：`signal` 中止后除了收回新建的那一家，不再写任何东西，交回 null。
 */

import {isBlankTemplate} from "@notnotype/nb-models/config";
import type {ModelRow, ModelsSnapshot, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";

import {connectFailureOf, listingFailureOf} from "./connect-failure";
import type {ConnectFailureCode} from "./connect-failure";
import type {modelsSettingsContract} from "./contracts";

/** 只要求方法表（`RemoteClient`）：窗口的 `remote.use` 与 Lab 的内存替身都能给。 */
type Remote = RemoteClient<typeof modelsSettingsContract>;
type ProviderPatch = Parameters<Remote["updateProvider"]>[0]["patch"];

export interface ConnectRequest {
    readonly template: string;
    /** 调用方这次自己建过的那一家（空白模板）：先用它，不另建。 */
    readonly provider?: string;
    /** 空白模板建新的一家时的名称（中转站取地址的主机名，本机取软件名）。 */
    readonly name?: string;
    /** 有地区的模板选的地区。 */
    readonly region?: string;
    /** 密钥；空串是不改：沿用已存的，或这家不要密钥。 */
    readonly key: string;
    /** “更多”里用户改过的项；没改的不要放进来，免得把跟随模板的项写死。 */
    readonly patch?: Omit<ProviderPatch, "name" | "region">;
    /** 用户手填的模型名（与窗口）：加进这家的列表并用它，不替用户挑。 */
    readonly model?: {readonly id: string; readonly contextWindow?: number};
    /** 用户只说了一次能读多少、没说哪个模型：列表里没有一个能用时，用它补上第一个缺窗口的再接着走。 */
    readonly assumeWindow?: number;
    /** 替用户挑模型的顺序：取第一个启用且能用的，都没有时取列表里第一个能用的。 */
    readonly prefer?: readonly string[];
}

export type ConnectProgress = {readonly phase: "connecting"} | {readonly phase: "listed"; readonly count: number} | {readonly phase: "checking"};

export type ConnectResult =
    | {readonly ok: true; readonly provider: string; readonly model: ModelRow; readonly reference: string; readonly ms: number}
    /**
     * `provider` 是留在设置里的那一家，只有原来就有的才留；这次新建的已经收回，为 null。`raw` 是服务商的原话或远程调用的码，给“他们的原话”；`keySaved` 是这次
     * 给的密钥已经存下，界面可以清掉密钥框、下次不用重贴。
     */
    /**
     * `model`：试过的模型 id（失败为 `model` 时说的就是它；为 `window` 时是缺窗口、补上就能接着连的那一个）；还没挑到模型就失败时不给。
     * `incomplete`：失败为 `window` 时列表里缺窗口的那些（第一页），给用户换一个来填。
     */
    | {readonly ok: false; readonly failure: ConnectFailureCode; readonly provider: string | null; readonly raw: string | null; readonly keySaved: boolean; readonly model?: string; readonly incomplete?: readonly string[]};

export interface ModelConnector {
    /** 只做找到或建出这家、写改过的项、写密钥，不拉列表、不检测（“测一下”之前）。中止时交回 null。 */
    prepare(request: ConnectRequest, options: {readonly signal: AbortSignal}): Promise<{readonly ok: true; readonly provider: string; /** 试过不行：收回这次新建的那一家；之后又被另一次接上用着时不动它。 */ discard(): Promise<void>} | {readonly ok: false; readonly failure: ConnectFailureCode; readonly provider: string | null; readonly raw: string | null; readonly keySaved: boolean} | null>;
    connect(request: ConnectRequest, options: {readonly signal: AbortSignal; readonly progress?: (progress: ConnectProgress) => void}): Promise<ConnectResult | null>;
    /** 把主力绑到这个模型。由调用方决定什么时候绑（面板在“开始用”，引导在主力还空着时）。 */
    bindMain(reference: string): Promise<{readonly ok: true} | {readonly ok: false; readonly code: string}>;
}

export interface ModelConnectorOptions {
    readonly remote: Remote;
    readonly clock: RuntimeClock;
    /** 空白模板等列表落定的上限（毫秒）。 */
    readonly listingTimeoutMs?: number;
    /** 目录模板等列表的上限（毫秒）：它自带目录里的成员，列表没拉完也能接着走。 */
    readonly catalogWaitMs?: number;
}

const LISTING_TIMEOUT_MS = 20_000;
const CATALOG_WAIT_MS = 8_000;
const POLL_MS = 300;
const MAIN_ROLE = "main";

/** 这家连的是不是这台电脑上的服务：本机服务模板与不要密钥的目录模板（Ollama 这类）。 */
const isLocal = (template: Template | undefined, id: string): boolean => id === "blank-local" || template?.access === "keyless";

/**
 * 设置里已有的这一家能不能当作这个模板的那一家接着用：模板相同，且不是用 ChatGPT 登录的那种（它的实例模板也是 `openai`，但不收
 * 密钥，docs/specs/models/service.md 输出 33）。
 */
export function reusableFor(provider: SnapshotProvider, template: string): boolean {
    return provider.template === template && provider.key.kind !== "login";
}

export function createModelConnector(options: ModelConnectorOptions): ModelConnector {
    const {remote, clock} = options;
    let templates: readonly Template[] | null = null;
    /**
     * 新建了、还没接上的服务商归哪一次尝试。后一次尝试沿用同一家时改记成后一次：前一次作废后醒来得晚（例如在等一个连不上的地址），
     * 不能把后一次正在用的那一家删掉。
     */
    const pending = new Map<string, symbol>();
    /** 正在收回的那些；下一次尝试先等它们删完再看设置里有什么，否则会沿用一家马上要没了的。 */
    let settling: Promise<unknown> = Promise.resolve();
    async function rollback(attempt: symbol): Promise<boolean> {
        const mine = [...pending].filter(([, owner]) => owner === attempt).map(([id]) => id);
        let removed = true;
        for (const id of mine) {
            pending.delete(id);
            const removing = remote.removeProvider({id}).then((result) => result.ok || result.code === "unknown-provider", () => false);
            settling = Promise.all([settling, removing]);
            if (!await removing) removed = false;
        }
        return mine.length > 0 && removed;
    }

    const sleep = (ms: number): Promise<void> => new Promise((resolve) => void clock.schedule(resolve, ms));
    const snapshot = async (): Promise<ModelsSnapshot | null> => {
        const result = await remote.snapshot({});
        return result.ok ? result.value : null;
    };
    const templateOf = async (id: string): Promise<Template | undefined> => {
        if (templates === null) {
            const result = await remote.templates({});
            if (result.ok) templates = result.value;
        }
        return templates?.find((item) => item.id === id);
    };

    /** 用户改过、而且与这家现在的值不同的项：只写这些（输出 5）。 */
    function changedPatch(existing: SnapshotProvider, request: ConnectRequest): ProviderPatch {
        const patch: Record<string, unknown> = {};
        if (request.region !== undefined && request.region !== existing.region) patch.region = request.region;
        for (const [field, value] of Object.entries(request.patch ?? {})) {
            if (value === undefined) continue;
            const current = (existing as unknown as Record<string, unknown>)[field];
            if (JSON.stringify(current) !== JSON.stringify(value)) patch[field] = value;
        }
        return patch as ProviderPatch;
    }

    /** 已有的那一家：目录模板按模板 id；空白模板先认调用方给的 id，再认同一模板、同一地址的那家（输出 4 的最后一条）。 */
    function existingOf(now: ModelsSnapshot, request: ConnectRequest): SnapshotProvider | undefined {
        if (!isBlankTemplate(request.template)) return now.providers.find((provider) => reusableFor(provider, request.template));
        const mine = request.provider === undefined ? undefined : now.providers.find((provider) => provider.id === request.provider);
        if (mine !== undefined) return mine;
        const address = request.patch?.baseUrl;
        return address === undefined || address === null ? undefined : now.providers.find((provider) => provider.template === request.template && provider.baseUrl === address);
    }

    /** 读这家能用的模型：先按偏好，再取能用的第一个。交回列表里的总数，给“找到 N 个模型”。 */
    async function pick(provider: string, prefer: readonly string[]): Promise<{readonly row: ModelRow | null; readonly listed: number; readonly incomplete: readonly string[]} | null> {
        const listed = await remote.providerModels({provider, scope: "listed", offset: 0, limit: 200});
        if (!listed.ok) return null;
        // 只看第一页：几百个模型的服务商不至于第一页全齐而后面缺。偏好里的排前面。
        const missing = listed.value.rows.filter((row) => row.status === "incomplete").map((row) => row.id);
        const incomplete = [...prefer.filter((id) => missing.includes(id)), ...missing.filter((id) => !prefer.includes(id))];
        if (prefer.length > 0) {
            const preferred = await remote.modelsByReference({references: prefer.map((id) => `${provider}/${id}`)});
            const hit = preferred.ok ? preferred.value.find((item) => item.row !== null && item.row.enabled && item.row.usable)?.row ?? null : null;
            if (hit !== null) return {row: hit, listed: listed.value.total, incomplete};
        }
        // 列表已按系列与名字排好；取第一个启用且能用的，第一页没有时往后翻。
        let page = listed.value;
        for (;;) {
            const usable = page.rows.find((row) => row.enabled && row.usable);
            if (usable !== undefined || page.nextOffset === null) return {row: usable ?? null, listed: listed.value.total, incomplete};
            const next = await remote.providerModels({provider, scope: "listed", offset: page.nextOffset, limit: 200, revision: page.revision});
            if (!next.ok) return {row: null, listed: listed.value.total, incomplete};
            page = next.value;
        }
    }

    type Prepared = {readonly ok: true; readonly provider: string; readonly keySaved: boolean; readonly local: boolean} | {readonly ok: false; readonly failure: ConnectFailureCode; readonly provider: string | null; readonly raw: string | null; readonly keySaved: boolean};

    /** 第 1 到 3 步：找到或建出这家、写用户改过的项、写密钥。“测一下”也先走这一段（connect.md 输出 5）。中止时交回 null。 */
    async function prepare(request: ConnectRequest, signal: AbortSignal, attempt: symbol): Promise<Prepared | null> {
        await settling;
        let keySaved = false;
        const failed = (failure: ConnectFailureCode, provider: string | null, raw: string | null = null): Prepared => ({ok: false, failure, provider, raw, keySaved});
        const template = await templateOf(request.template);
        const local = isLocal(template, request.template);
        const before = await snapshot();
        if (signal.aborted) return null;
        if (before === null) return failed("unavailable", null);

        let existing = existingOf(before, request);
        let provider: string;
        if (existing === undefined) {
            const added = await remote.addProvider({
                template: request.template,
                ...(request.region === undefined ? {} : {region: request.region}),
                ...(request.name === undefined ? {} : {name: request.name}),
                ...(request.patch?.baseUrl === undefined || request.patch.baseUrl === null ? {} : {baseUrl: request.patch.baseUrl}),
                ...(request.patch?.api === undefined || request.patch.api === null ? {} : {api: request.patch.api}),
            });
            if (added.ok) pending.set(added.value.id, attempt);
            if (signal.aborted) return null;
            if (!added.ok) return failed(added.code === "invalid-value" ? "address" : added.code === "unavailable" ? "unavailable" : "other", null, added.code);
            provider = added.value.id;
            existing = (await snapshot())?.providers.find((item) => item.id === provider);
            if (signal.aborted) return null;
            if (existing === undefined) return failed("unavailable", provider);
        } else {
            provider = existing.id;
            if (pending.has(provider)) pending.set(provider, attempt);
        }

        const patch = changedPatch(existing, request);
        if (Object.keys(patch).length > 0) {
            const updated = await remote.updateProvider({id: provider, patch});
            if (signal.aborted) return null;
            if (!updated.ok) return failed(updated.code === "invalid-value" ? "address" : "unavailable", provider, updated.code);
        }
        const key = request.key.trim();
        if (key !== "") {
            const written = await remote.setKey({provider, value: key});
            if (signal.aborted) return null;
            if (!written.ok && written.code !== "partially-applied") return failed(written.code === "invalid-value" ? "auth" : "unavailable", provider, written.code);
            keySaved = written.ok || written.detail.key.kind !== "none";
        } else {
            const now = (await snapshot())?.providers.find((item) => item.id === provider);
            if (signal.aborted) return null;
            const keyless = now?.auth === "none" || now?.key.kind === "keyless";
            const hasKey = now?.key.kind === "stored" || (now?.key.kind === "env" && now.key.found);
            if (!keyless && !hasKey) return failed("auth", provider);
        }
        return {ok: true, provider, keySaved, local};
    }

    async function connect(request: ConnectRequest, options: {readonly signal: AbortSignal; readonly progress?: (progress: ConnectProgress) => void}): Promise<ConnectResult | null> {
        const attempt = Symbol(request.template);
        const result = await attemptConnect(request, options, attempt);
        if (result?.ok === true) {
            pending.delete(result.provider);
            return result;
        }
        const removed = await rollback(attempt);
        return result === null || !removed ? result : {...result, provider: null, keySaved: false};
    }

    async function attemptConnect(request: ConnectRequest, {signal, progress}: {readonly signal: AbortSignal; readonly progress?: (progress: ConnectProgress) => void}, attempt: symbol): Promise<ConnectResult | null> {
        progress?.({phase: "connecting"});
        const prepared = await prepare(request, signal, attempt);
        if (prepared === null) return null;
        if (!prepared.ok) return prepared;
        const {provider, keySaved} = prepared;
        const place = {local: prepared.local};
        const failed = (failure: ConnectFailureCode, raw: string | null = null): ConnectResult => ({ok: false, failure, provider, raw, keySaved});

        // 手填的模型名：加进列表。原来就有这一行时记下，检测说没有这个模型时只去掉这次新加的（输出 12）。
        let addedManual = false;
        if (request.model !== undefined) {
            const known = await remote.modelsByReference({references: [`${provider}/${request.model.id}`]});
            if (signal.aborted) return null;
            const row = known.ok ? known.value[0]?.row ?? null : null;
            const window = request.model.contextWindow === undefined ? {} : {contextWindow: request.model.contextWindow};
            // 原来就在列表里的只在要启用或补窗口时写，来历不改；不在的整条按手加写。
            if (row === null || !row.enabled || request.model.contextWindow !== undefined) {
                const upserted = await remote.upsertModel({provider, model: {id: request.model.id, enabled: true, ...(row === null ? {origin: "manual" as const} : {}), ...window}});
                if (signal.aborted) return null;
                if (!upserted.ok) {
                    // `model-incomplete` 是本机的码，不是服务商的原话，不带进 `raw`。
                    if (upserted.code === "model-incomplete") return {ok: false, failure: "window", provider, raw: null, keySaved, model: request.model.id};
                    return failed("unavailable", upserted.code);
                }
            }
            addedManual = known.ok && row === null;
        }

        // 4. 拉一次列表，等它拉完。`no-credentials` 不算失败：不要密钥的这家照样往下走，由检测下结论。
        const refreshed = await remote.refreshSource({provider});
        if (signal.aborted) return null;
        if (!refreshed.ok && refreshed.code !== "no-credentials") return failed("unavailable", refreshed.code);
        const template = await templateOf(request.template);
        if (signal.aborted) return null;
        const deadline = clock.now() + (isBlankTemplate(request.template) || (template?.modelCount ?? 0) === 0 ? options.listingTimeoutMs ?? LISTING_TIMEOUT_MS : options.catalogWaitMs ?? CATALOG_WAIT_MS);
        let settled: SnapshotProvider | undefined;
        for (;;) {
            settled = (await snapshot())?.providers.find((item) => item.id === provider);
            if (signal.aborted) return null;
            if (settled === undefined) return failed("unavailable");
            if (!settled.source.refreshing || clock.now() >= deadline) break;
            await sleep(POLL_MS);
            if (signal.aborted) return null;
        }

        // 5. 挑模型。
        let model: ModelRow | null;
        if (request.model !== undefined) {
            const found = await remote.modelsByReference({references: [`${provider}/${request.model.id}`]});
            model = found.ok ? found.value[0]?.row ?? null : null;
            const listed = await remote.providerModels({provider, scope: "listed", offset: 0, limit: 1});
            if (signal.aborted) return null;
            progress?.({phase: "listed", count: listed.ok ? listed.value.total : 0});
        } else {
            const picked = await pick(provider, request.prefer ?? []);
            if (signal.aborted) return null;
            if (picked === null) return failed("unavailable");
            progress?.({phase: "listed", count: picked.listed});
            model = picked.row;
            const [missing] = picked.incomplete;
            if (model === null && missing !== undefined && request.assumeWindow !== undefined) {
                const filled = await remote.upsertModel({provider, model: {id: missing, enabled: true, contextWindow: request.assumeWindow}});
                if (signal.aborted) return null;
                if (!filled.ok) return failed("unavailable", filled.code);
                const found = await remote.modelsByReference({references: [`${provider}/${missing}`]});
                if (signal.aborted) return null;
                model = found.ok ? found.value[0]?.row ?? null : null;
            }
            if (model === null) {
                // 一个能用的都没有：列表报了错就按原因说；没报错时，有缺窗口的就是缺窗口，否则是没拿到名单。
                const error = settled.source.error;
                const fromListing = error === null ? null : listingFailureOf(error.reason, place);
                if (fromListing === null && missing !== undefined) return {ok: false, failure: "window", provider, raw: null, keySaved, model: missing, incomplete: picked.incomplete};
                return failed(fromListing ?? "no-model", error?.message ?? null);
            }
        }
        if (model === null) return failed("no-model");

        // 6. 真的连一次。
        progress?.({phase: "checking"});
        const started = clock.now();
        const checked = await remote.check({provider, model: model.id});
        if (signal.aborted) return null;
        if (!checked.ok) return failed(checked.code === "unknown-model" ? "no-model" : "unavailable", checked.code);
        if (!checked.value.ok) {
            const failure = connectFailureOf(checked.value, place);
            if (failure === "model" && addedManual) await remote.removeModel({provider, id: model.id});
            return {ok: false, failure, provider, raw: checked.value.raw, keySaved, model: model.id};
        }
        return {ok: true, provider, model, reference: `${provider}/${model.id}`, ms: Math.max(1, Math.round(clock.now() - started))};
    }

    return {
        async prepare(request, {signal}) {
            const attempt = Symbol(request.template);
            const result = await prepare(request, signal, attempt);
            if (result?.ok === true) return {ok: true, provider: result.provider, discard: async () => void await rollback(attempt)};
            const removed = await rollback(attempt);
            return result === null || !removed ? result : {...result, provider: null, keySaved: false};
        },
        connect,
        async bindMain(reference) {
            const result = await remote.setRole({id: MAIN_ROLE, model: reference});
            return result.ok ? {ok: true} : {ok: false, code: result.code};
        },
    };
}
