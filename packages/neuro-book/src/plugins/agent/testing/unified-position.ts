/**
 * 一个对话位置：真实的内置会话宿主加外部通道，经真实远程调用连着测试里的服务端。模型表由测试给。
 */

import type {ComposerModelView} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {computed, shallowRef} from "vue";

import {openTestWindow} from "nbook/server/testing/window-client";

import {externalApprovalsContract} from "../shared/external-approvals";
import {externalChatsContract, externalRuntimes} from "../shared/external-chats";
import type {ExternalRuntime} from "../shared/external-chats";
import {modelSwitchContract} from "../shared/model-switch";
import {agentSessionsContract} from "../shared/remote";
import {createCodexStatus} from "../web/codex-status";
import {createExternalApprovals} from "../web/external-approvals";
import {createExternalChats, EXTERNAL_RUNTIME_META} from "../web/external-chats";
import {createLegReader} from "../web/external-legs";
import type {ExternalEngine} from "../web/external-models";
import type {ModelPicks} from "../web/model-picks";
import {createSessionHost} from "../web/session-host";
import type {RoleOption} from "../web/session-host";
import {createUnifiedHost} from "../web/unified-host";
import type {UnifiedHost} from "../web/unified-host";

const BUILTIN: ComposerModelView = {key: "local/m", label: "M", supportsImages: true, groupId: "local"};

export interface Position {
    readonly host: UnifiedHost;
    readonly picks: {starred: string[]; recent: string[]};
    readonly notices: string[];
    readonly setups: string[];
    readonly copied: string[];
    readonly sessions: RemoteClient<typeof agentSessionsContract>;
    readonly chats: RemoteClient<typeof externalChatsContract>;
    readonly switches: RemoteClient<typeof modelSwitchContract>;
    close(): void;
    /** 引擎问到能不能用、有哪些模型；产品里启动时读本机缓存。 */
    detect(runtime: ExternalRuntime): Promise<void>;
    login(runtime: ExternalRuntime): Promise<unknown>;
    archive(chat: string): Promise<unknown>;
    unhealthy(runtime: ExternalRuntime, code: "not-logged-in" | null): void;
    /** 窗口里看到这个引擎在设置里关着。服务端的那一份另外写设置。 */
    turnOff(runtime: ExternalRuntime): void;
    /** 视图藏起来或露出来；对话组件不卸载。 */
    show(visible: boolean): void;
}
let windows = 0;
/** 一个对话位置。`drafts` 与 `recent` 传同一份就是重新打开页面。 */
export async function openPosition(serverUrl: string, {builtin = true, models = [BUILTIN], drafts = new Map<string, string>(), imagesReady = Promise.resolve(), builtinUploads = () => true, roles = null, recent = {current: null}}: {readonly builtin?: boolean; readonly models?: readonly ComposerModelView[]; readonly drafts?: Map<string, string>; readonly imagesReady?: Promise<void>; readonly builtinUploads?: () => boolean; readonly roles?: readonly RoleOption[] | null; readonly recent?: {current: string | null}} = {}): Promise<Position> {
    const origin = (): string => new URL(serverUrl).origin;
    windows += 1;
    const page = await openTestWindow(`${origin()}/`, `unified-${String(windows)}`);
    const stop = new AbortController();
    const notices: string[] = [];
    const setups: string[] = [];
    const fail = (code: string, message: string): void => {
        // 收场时还在路上的读取会因为断开而失败，不是产品报的错。
        if (stop.signal.aborted) return;
        throw new Error(`${code}: ${message}`);
    };
    const text = {t: (value: unknown) => (typeof value === "string" ? value : (value as {key: string}).key), variants: () => []} as never;
    const draftStore = {read: async (id: string) => drafts.get(id) ?? null, write: (id: string, value: string) => void drafts.set(id, value)};
    const upload = async (path: string, file: File) => {
        const response = await fetch(`${origin()}/api/nbook.agent/${path}`, {method: "POST", body: file, headers: {"Content-Type": file.type, "X-Attachment-Name": encodeURIComponent(file.name)}});
        return response.ok ? {ok: true as const, value: await response.json() as never} : {ok: false as const, code: `http-${String(response.status)}`};
    };
    const chatsRemote = page.remote.use(externalChatsContract);
    const sessions = page.remote.use(agentSessionsContract);
    const switches = page.remote.use(modelSwitchContract);
    const copied: string[] = [];
    const statuses = {codex: createCodexStatus(chatsRemote, fail, "codex"), antigravity: createCodexStatus(chatsRemote, fail, "antigravity")};
    const broken = shallowRef<Partial<Record<ExternalRuntime, "not-logged-in">>>({});
    const off = shallowRef<ReadonlySet<ExternalRuntime>>(new Set());
    const engines = computed((): readonly ExternalEngine[] => externalRuntimes.map((runtime) => ({
        runtime,
        name: EXTERNAL_RUNTIME_META[runtime].name,
        enabled: !off.value.has(runtime),
        failure: broken.value[runtime] === undefined ? statuses[runtime].failure.value : {code: broken.value[runtime]},
        catalog: statuses[runtime].catalog.value,
        overview: statuses[runtime].overview.value,
        loading: statuses[runtime].loading.value,
        loggingIn: false,
        installing: false,
        overrides: {},
    })));
    const record = shallowRef<{starred: string[]; recent: string[]}>({starred: [], recent: []});
    const picks: ModelPicks = {
        current: () => record.value,
        star: () => undefined,
        used: (key) => {
            record.value = {...record.value, recent: [key, ...record.value.recent.filter((item) => item !== key)]};
        },
    };
    const approvals = createExternalApprovals({
        remote: page.remote.use(externalApprovalsContract), sessions, card: () => undefined, translate: (ref) => ref.key,
        notify: (message) => void notices.push(message.key), report: (message) => fail("approvals", message),
        isShown: (chat) => host.external.shownChat.value === chat,
    });
    const schedule = (): (() => void) => () => undefined;
    const recentStore = {read: async () => recent.current, write: (id: string | null) => void (recent.current = id)};
    const native = createSessionHost({
        remote: sessions, project: null, projectName: null, now: () => Date.now(), schedule, text, newId: () => crypto.randomUUID(),
        recent: recentStore,
        warnCost: () => 0, resumeMode: () => "merge", rememberRules: async () => ({ok: true}),
        models: () => (builtin ? [...models] : []), roles: () => roles, groups: () => [{id: "local", name: "本机"}], providers: () => null,
        drafts: draftStore,
        attachments: {upload: async (session, file) => (builtinUploads() ? await upload(`sessions/${encodeURIComponent(session)}/attachments`, file) : {ok: false, code: "http-500"})},
        profiles: () => [], copy: () => undefined, openSettings: () => undefined, openRequests: () => undefined, openAddress: () => undefined, openLink: () => undefined,
        skills: {selected: () => undefined, address: () => null}, ownerRoots: new Map(), picks,
        report: fail,
    });
    const viewVisible = shallowRef(true);
    const host = createUnifiedHost({
        native,
        createLane: (lane) => createExternalChats({
            remote: chatsRemote, approvals, project: null, now: () => Date.now(), schedule, text, formatTime: String, drafts: draftStore, lane, runtimes: statuses,
            attachments: {upload: (scope, file) => upload(`external-chats/attachments/${encodeURIComponent(scope)}`, file)},
            copy: () => undefined, openLink: () => undefined, openAddress: () => undefined, openManager: () => undefined,
            defaults: () => ({model: null, effort: null}), executable: () => "", notify: (message) => void notices.push(message.key), report: fail,
        }),
        switches,
        recent: recentStore,
        legs: createLegReader({remote: chatsRemote, failureText: (failure) => failure.code, report: fail}),
        schedule: (run, delay) => {
            const timer = setTimeout(run, delay);
            return () => clearTimeout(timer);
        },
        copy: (value) => void copied.push(value),
        draftKey: "external-new-test",
        engines: () => engines.value,
        builtinModel: () => builtin,
        picks, text, formatTime: String, now: () => Date.now(), newId: () => crypto.randomUUID(),
        readImage: async (uri) => {
            await imagesReady;
            const inside = /^sessions:\/\/([^/]+)\/home\/attachments\/(.+)$/u.exec(uri);
            const outside = /^extchat-media:\/\/([^/]+)\/(.+)$/u.exec(uri);
            const path = inside !== null ? `sessions/${inside[1]!}/attachments/${inside[2]!}` : `external-chats/media/${outside![1]!}/${outside![2]!}`;
            const response = await fetch(`${origin()}/api/nbook.agent/${path}`);
            return response.ok ? new File([await response.blob()], "image.png", {type: "image/png"}) : null;
        },
        setup: (runtime, action) => void setups.push(`${runtime}:${action}`),
        openExternalSettings: () => void setups.push("settings"),
        notify: (message) => void notices.push(message.key),
        report: fail,
        viewVisible, pageVisible: shallowRef(true),
    });
    await Promise.all([approvals.start(stop.signal), host.start(stop.signal)]);
    const giveBack = host.borrow();
    return {
        host, notices, setups, copied, sessions, chats: chatsRemote, switches,
        close: () => {
            giveBack();
            host.dispose();
            stop.abort();
            page.close();
        },
        get picks() {
            return record.value;
        },
        detect: (runtime) => statuses[runtime].load(),
        login: (runtime) => statuses[runtime].login(),
        archive: (chat) => chatsRemote.archive({chat, archived: true}),
        turnOff: (runtime) => {
            off.value = new Set([...off.value, runtime]);
        },
        show: (visible) => {
            viewVisible.value = visible;
        },
        unhealthy: (runtime, code) => {
            broken.value = code === null ? {} : {[runtime]: code};
        },
    };
}

export const until = <T>(what: string, check: () => T): Promise<T> => waitUntil(what, check, {timeoutMs: 20_000}) as Promise<T>;
export const ctx = ({host}: Position) => host.ctx.value;
export const model = (place: Position, key: string) => ctx(place).composer.models.find((item) => item.key === key);
export const choose = async (place: Position, modelKey: string): Promise<void> => {
    place.host.act({type: "model.set", modelKey});
    await until(`换到 ${modelKey}`, () => ctx(place).composer.modelKey === modelKey);
};
export const say = (place: Position, text: string): void => {
    place.host.act({type: "composer.draftChanged", text});
    place.host.act({type: "composer.submit", text, delivery: "prompt"});
};
export const answered = (place: Position, count: number) => until(`答完 ${String(count)} 句`, () => ctx(place).run.status === "idle" && ctx(place).messages.filter((item) => item.kind === "assistant" && item.text !== "").length === count);
/** 清单里第一个外部模型。 */
export const firstOf = (place: Position, runtime: ExternalRuntime): string => ctx(place).composer.models.find((item) => item.groupId === `external:${runtime}`)!.key;
/** 从前在独立视图里开的一场：没有承载它的会话。 */
export async function legacy(place: Position, text: string): Promise<string> {
    const created = await place.chats.create({project: null});
    if (!created.ok) throw new Error(created.code);
    const {chat} = created.value;
    const sent = await place.chats.send({chat, text});
    if (!sent.ok) throw new Error(sent.code);
    await until("旧对话答完", async () => {
        const list = await place.chats.list({});
        const found = list.ok ? list.value.items.find((item) => item.id === chat) : undefined;
        return found?.running === false && found.outcome === "completed";
    });
    return chat;
}
export const sessionCount = async (place: Position): Promise<number> => {
    const list = await place.sessions.list({});
    return list.ok ? list.value.length : -1;
};
