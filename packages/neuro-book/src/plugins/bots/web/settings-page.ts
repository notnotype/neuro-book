/**
 * “Bot”页的页面模型（docs/specs/bots/bots.md 输出 14–17）：选中哪个 bot、名字字段的草稿与提交、失败原因一行、头像写入中、主对话与岗位。
 * 组件只做呈现；这里不碰 DOM、不取文字，失败原因交出码，由组件按当前语言翻。
 *
 * 所有监听都是同步的（`flush: "sync"`）：列表一换（`botsChanged`），选中、名字字段与主对话当场跟上，不等下一轮渲染；这样测试不挂组件
 * 也能断言先后。模型自己持有一个 effect scope，`dispose` 时停掉。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {Component, ComputedRef, Ref, ShallowRef} from "vue";

import {normalizeBotName} from "../shared/contracts";
import type {BotItem, BotNameProblem} from "../shared/contracts";
import type {EnsureResult, ListState} from "./store";

/** 一次失败的原因：远程或头像路由交回的码；名字不合时带不合的那一条。 */
export interface BotFailure {
    readonly code: string;
    readonly problem?: BotNameProblem;
}

/** 失败原因一行写什么（输出 15）：哪个动作没做成、为什么。 */
export interface FailureLine {
    readonly action: "name" | "upload" | "reset";
    readonly reason: BotFailure;
}

export type RenameOutcome = {readonly ok: true; readonly name: string} | {readonly ok: false; readonly failure: BotFailure};
export type AvatarWriteResult = {readonly ok: true} | {readonly ok: false; readonly failure: BotFailure};

/** 主对话一组（输出 17）：取主对话与审批模式控件的过程中、失败、取到。取到时控件在 `BotSettingsModel.approvalControl`。 */
export type MainView =
    | {readonly state: "loading"}
    | {readonly state: "failed"; readonly code: string}
    | {readonly state: "ready"; readonly sessionId: string};

/** 页面状态（输出 14）。 */
export type PageState = "loading" | "failed" | "empty" | "ready";

/** 头像按钮的样子（输出 15、16）。 */
export type AvatarState = "preset" | "custom" | "uploading";

export interface BotSettingsDeps {
    /** bot 列表与读到没有：浏览器入口的 `BotsStore`（随 `botsChanged` 更新）。 */
    readonly items: Readonly<Ref<readonly BotItem[]>>;
    readonly listState: Readonly<Ref<ListState>>;
    reload(): void;
    ensureMain(botId: string): Promise<EnsureResult>;
    rename(botId: string, name: string): Promise<RenameOutcome>;
    uploadAvatar(botId: string, image: Blob): Promise<AvatarWriteResult>;
    resetAvatar(botId: string): Promise<AvatarWriteResult>;
    /** Profile 的 key 到名字；取不到时交回空表。 */
    profileNames(): Promise<ReadonlyMap<string, string>>;
    /** `nbook.agent` 交出的审批模式控件；`nbook.agent` 的入口不可用时为 null。 */
    approvalControl(): Promise<Component | null>;
}

export interface BotSettingsModel {
    readonly state: ComputedRef<PageState>;
    /** 读失败时的码，否则为 null。 */
    readonly failedCode: ComputedRef<string | null>;
    readonly bots: Readonly<Ref<readonly BotItem[]>>;
    readonly current: ComputedRef<BotItem | null>;
    select(botId: string): void;
    /** 列表读失败后的“重试”。 */
    retry(): void;

    /** 名字字段里显示的字。 */
    readonly name: Readonly<ShallowRef<string>>;
    nameFocus(): void;
    nameInput(value: string): void;
    /** 失去焦点：提交。 */
    nameBlur(): void;
    /** 回车：提交，焦点留在框里。 */
    nameEnter(): void;
    /** Esc：放弃这次编辑。 */
    nameCancel(): void;

    /** 选中的 bot 的失败原因一行；没有时为 null。 */
    readonly failure: ComputedRef<FailureLine | null>;
    readonly avatarState: ComputedRef<AvatarState>;
    uploadAvatar(image: Blob): Promise<void>;
    resetAvatar(): Promise<void>;
    /** 换头像在上传之前就没做成（文件不合、解不出、编不出）：同上传失败写进失败原因一行。 */
    avatarRejected(reason: BotFailure): void;
    /** 选中的 bot 有写入在进行：头像按钮停用。 */
    readonly avatarBusy: ComputedRef<boolean>;

    readonly main: Readonly<ShallowRef<MainView>>;
    /** 嵌进“审批模式”一行的控件；`main` 是 `ready` 时一定不是 null。 */
    readonly approvalControl: Readonly<ShallowRef<Component | null>>;
    /** “岗位”一行的说明：岗位 Profile 的名字，解析不到时是 key；还没取到 Profile 列表时为 null。 */
    readonly profileLabel: ComputedRef<string | null>;
    retryMain(): void;

    /** 页面卸载：没提交的名字按失去焦点提交，停掉监听。 */
    dispose(): void;
}

export function createBotSettingsModel(deps: BotSettingsDeps): BotSettingsModel {
    const scope = effectScope(true);
    const model = scope.run(() => build(deps))!;
    return {
        ...model,
        dispose: () => {
            model.nameBlur();
            scope.stop();
        },
    };
}

function build(deps: BotSettingsDeps): Omit<BotSettingsModel, "dispose"> {
    // ---- 列表与选中 ----
    const chosen = shallowRef<string | null>(null);
    const current = computed(() => {
        const items = deps.items.value;
        return items.find((item) => item.id === chosen.value) ?? items[0] ?? null;
    });
    // 选中的不在了时回到第一个，之后它回来也不跳回去：选中跟着显示的那个走。
    watch(() => current.value?.id ?? null, (id) => {
        chosen.value = id;
    }, {flush: "sync", immediate: true});
    const state = computed((): PageState => {
        const list = deps.listState.value;
        if (list.kind === "loading") return "loading";
        if (list.kind === "failed") return "failed";
        return deps.items.value.length === 0 ? "empty" : "ready";
    });
    const failedCode = computed(() => {
        const list = deps.listState.value;
        return list.kind === "failed" ? list.code : null;
    });

    // ---- 失败原因一行 ----
    const failed = shallowRef<(FailureLine & {readonly botId: string}) | null>(null);
    const failure = computed((): FailureLine | null => {
        const line = failed.value;
        return line === null || line.botId !== current.value?.id ? null : {action: line.action, reason: line.reason};
    });
    /** 一次改名、换头像或恢复开始：清掉上一次的失败。 */
    const begin = (): void => {
        failed.value = null;
    };

    // ---- 名字 ----
    const name = shallowRef("");
    let focused = false;
    /** 在路上的改名：结果回来之前同一个名字不再发。 */
    let inFlight: {readonly botId: string; readonly name: string} | null = null;
    watch([() => current.value?.id ?? null, () => current.value?.name ?? ""], ([id, stored], previous) => {
        // 换了选中的 bot：失败行清掉，框里换成它的名字。
        if (previous === undefined || id !== previous[0]) {
            failed.value = null;
            name.value = stored;
            return;
        }
        // 别处改了名字：有焦点时不动框里的字；改名在路上时由结果处理。
        if (!focused && inFlight === null) name.value = stored;
    }, {flush: "sync", immediate: true});

    async function commitName(): Promise<void> {
        const bot = current.value;
        if (bot === null) return;
        const checked = normalizeBotName(name.value);
        if (!checked.ok && checked.problem === "empty") {
            name.value = bot.name;
            return;
        }
        if (checked.ok && checked.name === bot.name) {
            name.value = bot.name;
            return;
        }
        if (checked.ok && inFlight?.botId === bot.id && inFlight.name === checked.name) return;
        begin();
        if (!checked.ok) {
            failed.value = {botId: bot.id, action: "name", reason: {code: "invalid-name", problem: checked.problem}};
            name.value = bot.name;
            return;
        }
        const submitted = {botId: bot.id, name: checked.name};
        inFlight = submitted;
        name.value = submitted.name;
        const result = await deps.rename(submitted.botId, submitted.name);
        if (inFlight === submitted) inFlight = null;
        if (!result.ok) failed.value = {botId: submitted.botId, action: "name", reason: result.failure};
        // 框里还是提交的那个名字时换成存着的（成功是新名字，失败是原名）；这期间又改了的不动。
        const now = current.value;
        if (now?.id === submitted.botId && name.value === submitted.name) name.value = now.name;
    }

    // ---- 头像 ----
    const writing = shallowRef<ReadonlySet<string>>(new Set());
    const avatarBusy = computed(() => current.value !== null && writing.value.has(current.value.id));
    const avatarState = computed((): AvatarState => {
        const bot = current.value;
        if (bot === null) return "preset";
        if (writing.value.has(bot.id)) return "uploading";
        return bot.avatar.custom ? "custom" : "preset";
    });
    async function writeAvatar(action: "upload" | "reset", run: (botId: string) => Promise<AvatarWriteResult>): Promise<void> {
        const bot = current.value;
        if (bot === null || writing.value.has(bot.id)) return;
        if (action === "reset" && !bot.avatar.custom) return;
        begin();
        writing.value = new Set([...writing.value, bot.id]);
        const result = await run(bot.id);
        writing.value = new Set([...writing.value].filter((id) => id !== bot.id));
        if (!result.ok) failed.value = {botId: bot.id, action, reason: result.failure};
    }

    // ---- 主对话 ----
    const main = shallowRef<MainView>({state: "loading"});
    let generation = 0;
    const control = shallowRef<Component | null>(null);
    async function openMain(): Promise<void> {
        const bot = current.value;
        const mine = (generation += 1);
        main.value = {state: "loading"};
        if (bot === null) return;
        const [ensured, component] = await Promise.all([deps.ensureMain(bot.id), control.value === null ? deps.approvalControl() : Promise.resolve(control.value)]);
        // 换了 bot 或重试之后才到的旧结果不盖新的。
        if (mine !== generation) return;
        if (component === null) {
            main.value = {state: "failed", code: "control-unavailable"};
            return;
        }
        control.value = component;
        main.value = ensured.ok ? {state: "ready", sessionId: ensured.sessionId} : {state: "failed", code: ensured.code};
    }
    watch(() => current.value?.id ?? null, (id) => {
        if (id !== null) void openMain();
    }, {flush: "sync", immediate: true});

    const profileNames = shallowRef<ReadonlyMap<string, string> | null>(null);
    void deps.profileNames().then((names) => {
        profileNames.value = names;
    });
    const profileLabel = computed(() => {
        const bot = current.value;
        const names = profileNames.value;
        if (bot === null || names === null) return null;
        return names.get(bot.profile) ?? bot.profile;
    });

    return {
        state,
        failedCode,
        bots: deps.items,
        current,
        select: (botId) => {
            chosen.value = botId;
        },
        retry: () => deps.reload(),
        name,
        nameFocus: () => {
            focused = true;
        },
        nameInput: (value) => {
            name.value = value;
        },
        nameBlur: () => {
            focused = false;
            void commitName();
        },
        nameEnter: () => void commitName(),
        nameCancel: () => {
            name.value = current.value?.name ?? "";
        },
        failure,
        avatarState,
        avatarBusy,
        uploadAvatar: (image) => writeAvatar("upload", (botId) => deps.uploadAvatar(botId, image)),
        resetAvatar: () => writeAvatar("reset", (botId) => deps.resetAvatar(botId)),
        avatarRejected: (reason) => {
            const bot = current.value;
            if (bot !== null) failed.value = {botId: bot.id, action: "upload", reason};
        },
        main,
        approvalControl: control,
        profileLabel,
        retryMain: () => void openMain(),
    };
}
