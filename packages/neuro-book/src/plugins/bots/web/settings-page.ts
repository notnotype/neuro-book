/**
 * “Bot”页的页面模型（docs/specs/bots/bots.md 输出 14–17、26）：选中哪个 bot、名字字段的草稿与提交、失败原因一行、头像写入中、主对话与岗位、
 * 换岗位、新建与删除。
 * 组件只做呈现；这里不碰 DOM、不取文字，失败原因交出码，由组件按当前语言翻。
 *
 * 所有监听都是同步的（`flush: "sync"`）：列表一换（`botsChanged`），选中、名字字段与主对话当场跟上，不等下一轮渲染；这样测试不挂组件
 * 也能断言先后。模型自己持有一个 effect scope，`dispose` 时停掉。
 */

import {computed, effectScope, onScopeDispose, shallowRef, watch} from "vue";
import type {Component, ComputedRef, Ref, ShallowRef} from "vue";

import {normalizeBotName} from "../shared/contracts";
import type {BotAvatar, BotItem, BotNameProblem, BotUnavailable} from "../shared/contracts";
import type {EnsureResult, ListState} from "./store";

/** 一次失败的原因：远程或头像路由交回的码；名字不合时带不合的那一条；`remove-failed` 带没做成的那一步（bots.md“失败与恢复”）。 */
export interface BotFailure {
    readonly code: string;
    readonly problem?: BotNameProblem;
    readonly step?: "abort" | "mark";
}

/** 失败原因一行写什么（输出 15）：哪个动作没做成、为什么。 */
export interface FailureLine {
    readonly action: "name" | "upload" | "reset" | "remove" | "profile";
    readonly reason: BotFailure;
}

export type RenameOutcome = {readonly ok: true; readonly name: string} | {readonly ok: false; readonly failure: BotFailure};
/** 头像写入的结果：成功时是回执里的头像（bots.md 输出 11、12 的 `{avatar}`），回执读不出时 null（只等 `botsChanged`）。 */
export type AvatarWriteResult = {readonly ok: true; readonly avatar: BotAvatar | null} | {readonly ok: false; readonly failure: BotFailure};

/**
 * 主对话一组（输出 17）：取主对话与审批模式控件的过程中、失败、取到，或 bot 现在不能用（`ensureMain` 得 `bot-unavailable`，或页面开着时
 * 推来主对话是 `unavailable`；原因按 view.md 输出 7 写）。取到时控件在 `BotSettingsModel.approvalControl`。
 */
export type MainView =
    | {readonly state: "loading"}
    | {readonly state: "failed"; readonly code: string}
    | {readonly state: "unavailable"; readonly reason: BotUnavailable}
    | {readonly state: "ready"; readonly sessionId: string};

/** 目录里的一个岗位。`selectable` 为假的只用来写名字：不给人选的，与现在不能用的。 */
export interface ProfileOption {
    readonly key: string;
    readonly name: string;
    readonly description: string;
    readonly selectable: boolean;
}

export type SetProfileOutcome = {readonly ok: true} | {readonly ok: false; readonly failure: BotFailure};

/** 一个可用的预设（`presets()` 的项，输出 20）。 */
export interface PresetOption {
    readonly id: string;
    readonly name: string;
    /** 交出它的插件 id：有同名的预设时写出来区分。 */
    readonly plugin: string;
}

export type PresetsResult = {readonly ok: true; readonly presets: readonly PresetOption[]} | {readonly ok: false; readonly code: string};
export type CreateResult = {readonly ok: true; readonly botId: string} | {readonly ok: false; readonly failure: BotFailure};
export type RemoveResult = {readonly ok: true} | {readonly ok: false; readonly failure: BotFailure};

/** 新建对话框里的预设（输出 26）：取的过程中、取失败（带码）、取到。 */
export type PresetsView =
    | {readonly state: "loading"}
    | {readonly state: "failed"; readonly code: string}
    | {readonly state: "ready"; readonly presets: readonly PresetOption[]};

/**
 * `create` 交回的结果。建成时 `settled` 在列表（`botsChanged`）里出现新 bot、选中它之后 resolve 成它的 id；等的期间用户自己点了别的行时
 * 不改选中，resolve 成用户选的那一行；这一步作废（页面卸载，或又发起了别的新建、删除）时 resolve 成 null。
 */
export type CreateOutcome = {readonly ok: true; readonly botId: string; readonly settled: Promise<string | null>} | {readonly ok: false; readonly failure: BotFailure};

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
    /** 岗位目录；取不到时交回空表。 */
    profiles(): Promise<readonly ProfileOption[]>;
    /** 目录变了（新建、改了、删了岗位）；交回退订。 */
    onProfilesChanged(listener: () => void): () => void;
    /** 远程 `setProfile`（输出 33），失败码同合同。 */
    setProfile(botId: string, profile: string): Promise<SetProfileOutcome>;
    /** `nbook.agent` 交出的审批模式控件；`nbook.agent` 的入口不可用时为 null。 */
    approvalControl(): Promise<Component | null>;
    /** 写一条诊断（页面入口的 `bots.<code>` 警告）：上面几个调用意外抛错时，界面写失败与重试，原因进这里。 */
    report(code: string, message: string): void;
    /** 远程 `presets()`、`create`、`remove`（输出 20、21、23），失败码同合同。 */
    presets(): Promise<PresetsResult>;
    create(preset: string, name: string): Promise<CreateResult>;
    remove(botId: string): Promise<RemoveResult>;
    /** 删的不是选中的 bot 时失败：失败行只写选中的 bot，这条发工作台通知（输出 26）。 */
    notifyFailure(botId: string, line: FailureLine): void;
}

export interface BotSettingsModel {
    readonly state: ComputedRef<PageState>;
    /** 读失败时的码，否则为 null。 */
    readonly failedCode: ComputedRef<string | null>;
    /** bot 列表：`items` 加上还没等到推送的回执（见 `build` 里的“回执”）。 */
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
    /** 给 `botId` 换头像：调用方传选文件那一刻选中的 bot，之后换了选中也传给它；它已经不在列表里时不传。 */
    uploadAvatar(botId: string, image: Blob): Promise<void>;
    resetAvatar(): Promise<void>;
    /** 换头像在上传之前就没做成（文件不合、解不出、编不出）：同上传失败写进 `botId` 的失败原因一行。 */
    avatarRejected(botId: string, reason: BotFailure): void;
    /** 选中的 bot 有写入在进行：头像按钮停用。 */
    readonly avatarBusy: ComputedRef<boolean>;

    readonly main: Readonly<ShallowRef<MainView>>;
    /** 嵌进“审批模式”一行的控件；`main` 是 `ready` 时一定不是 null。 */
    readonly approvalControl: Readonly<ShallowRef<Component | null>>;
    /**
     * “岗位”一行能选的：目录里可选的，加上此刻用着的（不在目录里时名字写 key，`selectable` 为假）；还没取到目录时为 null。
     */
    readonly profileOptions: ComputedRef<readonly ProfileOption[] | null>;
    /** 选中的 bot 此刻的岗位；正在换时是要换成的那个。 */
    readonly profile: ComputedRef<string>;
    /** 正在换，或 bot 记录里的这一项不能用：不能再选。 */
    readonly profileLocked: ComputedRef<boolean>;
    /** 换岗位（输出 33）：与现在的相同时不发请求。 */
    setProfile(key: string): Promise<void>;
    retryMain(): void;

    /** 新建对话框的预设；`loadPresets` 之前是 loading。 */
    readonly presets: Readonly<ShallowRef<PresetsView>>;
    /** 取一次 `presets()`：对话框打开时与“重试”。 */
    loadPresets(): void;
    /** 新建（输出 26）：名字先按输出 15 的规则核对，不合的不发请求。 */
    create(preset: string, name: string): Promise<CreateOutcome>;
    /** 还剩不止一个 bot：删除按钮可用。 */
    readonly canRemove: ComputedRef<boolean>;
    /** 选中的 bot 正在删：删除按钮转圈，详情不能编辑。 */
    readonly removing: ComputedRef<boolean>;
    /**
     * 删除 `botId`（输出 26）。成功后等列表里不再有它，再交回焦点该去的 bot 的 id：删的是选中的 bot 时是选中的第一个，否则是被删
     * 那一格的下一格（没有就上一格），选中不变；等的期间用户自己点了别的时是用户选的那一格，选中不变。失败（写进失败行或发通知）、没发请求（只剩一个、已经在删）或这一步作废时交回 null。
     */
    remove(botId: string): Promise<string | null>;

    /** 页面卸载：没提交的名字按失去焦点提交，停掉监听。 */
    dispose(): void;
}

export function createBotSettingsModel(deps: BotSettingsDeps): BotSettingsModel {
    const scope = effectScope(true);
    const model = scope.run(() => build(deps))!;
    const {cancel, ...rest} = model;
    return {
        ...rest,
        dispose: () => {
            model.nameBlur();
            cancel();
            scope.stop();
        },
    };
}

const sameAvatar = (a: BotAvatar, b: BotAvatar): boolean => a.version === b.version && a.custom === b.custom;

/** 一份回执：写入开始时列表里是 `base`，回执说现在是 `value`。 */
interface Receipt<T> {
    readonly base: T;
    readonly value: T;
}

interface Receipts {
    readonly name?: Receipt<string>;
    readonly avatar?: Receipt<BotAvatar>;
    readonly profile?: Receipt<string>;
}

const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

function build(deps: BotSettingsDeps): Omit<BotSettingsModel, "dispose"> & {readonly cancel: () => void} {
    // ---- 回执 ----
    // 改名、换头像与换岗位的回执说“现在是什么”，`botsChanged` 随后才把列表换掉。两条通道（RPC 回执与推送、HTTP 回包与推送）谁先到没有保证：回执
    // 先到时，列表里还是写入之前的值，读列表的地方（名字框、头像状态、“恢复预设头像”）会先退回旧值再前进，名字框还会在失焦时把旧名
    // 提交回去。所以回执先到时用回执里的值盖住列表里的那个字段，直到列表里这个字段变了（推送到了，或别处又改了）就不再盖、以列表为准。
    // 写入期间列表已经变了（推送先到，或别处同时在改）的不记：那时列表比回执新或一样新。
    const receipts = shallowRef<ReadonlyMap<string, Receipts>>(new Map());
    const remember = (botId: string, receipt: Receipts): void => {
        receipts.value = new Map([...receipts.value, [botId, {...receipts.value.get(botId), ...receipt}]]);
    };
    // 列表一变就核对：字段已经不是写入前的样子的，那份回执作废。不能只在读的时候比较：列表之后又变回写入前的值时，回执会被错当成仍然有效。
    watch(deps.items, (items) => {
        if (receipts.value.size === 0) return;
        const kept = new Map<string, Receipts>();
        for (const [botId, receipt] of receipts.value) {
            const item = items.find((candidate) => candidate.id === botId);
            if (item === undefined) continue;
            const name = receipt.name !== undefined && item.name === receipt.name.base ? receipt.name : undefined;
            const avatar = receipt.avatar !== undefined && sameAvatar(item.avatar, receipt.avatar.base) ? receipt.avatar : undefined;
            const profile = receipt.profile !== undefined && item.profile === receipt.profile.base ? receipt.profile : undefined;
            if (name !== undefined || avatar !== undefined || profile !== undefined) kept.set(botId, {...(name === undefined ? {} : {name}), ...(avatar === undefined ? {} : {avatar}), ...(profile === undefined ? {} : {profile})});
        }
        receipts.value = kept;
    }, {flush: "sync"});
    const listed = (botId: string): BotItem | undefined => deps.items.value.find((item) => item.id === botId);
    const bots = computed((): readonly BotItem[] => {
        const pending = receipts.value;
        if (pending.size === 0) return deps.items.value;
        return deps.items.value.map((item) => {
            const receipt = pending.get(item.id);
            if (receipt === undefined) return item;
            return {...item, ...(receipt.name === undefined ? {} : {name: receipt.name.value}), ...(receipt.avatar === undefined ? {} : {avatar: receipt.avatar.value}), ...(receipt.profile === undefined ? {} : {profile: receipt.profile.value})};
        });
    });

    // ---- 列表与选中 ----
    const chosen = shallowRef<string | null>(null);
    /** 用户点选的次数：新建、删除期间换过选中，建完、删完选中与焦点都留给用户选的那一行。 */
    let picks = 0;
    const current = computed(() => {
        const items = bots.value;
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
        return bots.value.length === 0 ? "empty" : "ready";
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
    /** 写失败行。换选中时失败行就清掉，所以不是选中的 bot 的失败不写（也不盖掉选中的 bot 正显示的那条）。 */
    const fail = (botId: string, action: FailureLine["action"], reason: BotFailure): void => {
        if (botId === current.value?.id) failed.value = {botId, action, reason};
    };

    // 正在删的 bot：删除按钮转圈、名字与头像不写，直到回执与列表跟上（见下面“新建与删除”）。
    const removingIds = shallowRef<ReadonlySet<string>>(new Set());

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

    /**
     * 存着的名字，框里要“回到”或拿来比较的都是它。改名在路上时是提交的那个，不是列表里的旧名：这时列表还没跟上，回到旧名的话，
     * 结果到了也认不出框里的字是旧的（见 commitName 末尾），旧名就一直留在框里。改名失败时那里换回原名。
     */
    const storedName = (bot: BotItem): string => (inFlight?.botId === bot.id ? inFlight.name : bot.name);

    async function commitName(): Promise<void> {
        const bot = current.value;
        if (bot === null) return;
        const stored = storedName(bot);
        if (removingIds.value.has(bot.id)) {
            name.value = bot.name;
            return;
        }
        const checked = normalizeBotName(name.value);
        if (!checked.ok && checked.problem === "empty") {
            name.value = stored;
            return;
        }
        // 同一个名字在路上时也走这里：不再发一次。
        if (checked.ok && checked.name === stored) {
            name.value = stored;
            return;
        }
        begin();
        if (!checked.ok) {
            failed.value = {botId: bot.id, action: "name", reason: {code: "invalid-name", problem: checked.problem}};
            name.value = stored;
            return;
        }
        const submitted = {botId: bot.id, name: checked.name};
        const base = listed(bot.id)?.name;
        inFlight = submitted;
        name.value = submitted.name;
        const result = await deps.rename(submitted.botId, submitted.name);
        if (inFlight === submitted) inFlight = null;
        if (!result.ok) fail(submitted.botId, "name", result.failure);
        else if (base !== undefined && listed(submitted.botId)?.name === base && result.name !== base) remember(submitted.botId, {name: {base, value: result.name}});
        // 框里还是提交的那个名字时换成存着的（成功是回执里的新名字，失败是原名）；这期间又改了的不动。
        const now = current.value;
        if (now?.id === submitted.botId && name.value === submitted.name) name.value = now.name;
    }

    // ---- 头像 ----
    const writing = shallowRef<ReadonlySet<string>>(new Set());
    const avatarBusy = computed(() => current.value !== null && (writing.value.has(current.value.id) || removingIds.value.has(current.value.id)));
    const avatarState = computed((): AvatarState => {
        const bot = current.value;
        if (bot === null) return "preset";
        if (writing.value.has(bot.id)) return "uploading";
        return bot.avatar.custom ? "custom" : "preset";
    });
    async function writeAvatar(botId: string, action: "upload" | "reset", run: (botId: string) => Promise<AvatarWriteResult>): Promise<void> {
        const bot = bots.value.find((item) => item.id === botId);
        if (bot === undefined || writing.value.has(bot.id) || removingIds.value.has(bot.id)) return;
        if (action === "reset" && !bot.avatar.custom) return;
        // 失败行只有一行、跟着选中的 bot：给选中之外的 bot 写时不清别人的失败。
        if (bot.id === current.value?.id) begin();
        const base = listed(bot.id)?.avatar;
        writing.value = new Set([...writing.value, bot.id]);
        const result = await run(bot.id);
        writing.value = new Set([...writing.value].filter((id) => id !== bot.id));
        if (!result.ok) fail(bot.id, action, result.failure);
        else {
            const now = listed(bot.id)?.avatar;
            if (result.avatar !== null && base !== undefined && now !== undefined && sameAvatar(now, base) && !sameAvatar(result.avatar, base)) remember(bot.id, {avatar: {base, value: result.avatar}});
        }
    }

    // ---- 主对话 ----
    const main = shallowRef<MainView>({state: "loading"});
    let generation = 0;
    const control = shallowRef<Component | null>(null);
    // 推来选中的 bot 的主对话是 `held` 或 `none` 的次数。`ensureMain` 在途时恢复的推送先到、回执（调用时还是 `bot-unavailable`）
    // 后到，回执比推送旧：调用前后这个数变了，就当回执过时、再调一次，不停在已经过去的原因上。
    let recoveries = 0;
    /** 持有状态里的原因（去掉 `state`）。 */
    const reasonOf = ({code, profile, problem}: BotUnavailable): BotUnavailable => (problem === undefined ? {code, profile} : {code, profile, problem});
    /** 选中的 bot 在列表里此刻不能用时的原因；能用时 null。 */
    const unavailableNow = (): BotUnavailable | null => {
        const now = current.value?.main;
        return now?.state === "unavailable" ? reasonOf(now) : null;
    };
    async function openMain(): Promise<void> {
        const bot = current.value;
        const mine = (generation += 1);
        const since = recoveries;
        main.value = {state: "loading"};
        if (bot === null) return;
        // 两步都可能抛错（连接断了、控件的按需加载取不到新块）：都落到“失败加重试”，原因进诊断，不留在 loading。
        const ensuring = (async (): Promise<EnsureResult> => {
            try {
                return await deps.ensureMain(bot.id);
            } catch (error) {
                deps.report("ensure-main-failed", `打不开主对话：${describe(error)}`);
                return {ok: false, code: "unavailable"};
            }
        })();
        const loading = (async (): Promise<Component | null> => {
            if (control.value !== null) return control.value;
            try {
                return await deps.approvalControl();
            } catch (error) {
                deps.report("approval-control-failed", `审批模式控件加载失败：${describe(error)}`);
                return null;
            }
        })();
        const [ensured, component] = await Promise.all([ensuring, loading]);
        // 换了 bot 或重试之后才到的旧结果不盖新的。
        if (mine !== generation) return;
        // 不能用的原因先于控件取不到：bot 不能用时没有控件可放。
        if (!ensured.ok && ensured.unavailable !== undefined) {
            if (since !== recoveries) void openMain();
            else main.value = {state: "unavailable", reason: ensured.unavailable};
            return;
        }
        if (component === null) {
            main.value = {state: "failed", code: "control-unavailable"};
            return;
        }
        control.value = component;
        if (!ensured.ok) {
            main.value = {state: "failed", code: ensured.code};
            return;
        }
        // 回执之后推来的 `unavailable` 比回执新：不放控件，写原因。
        const reason = unavailableNow();
        main.value = reason === null ? {state: "ready", sessionId: ensured.sessionId} : {state: "unavailable", reason};
    }
    watch(() => current.value?.id ?? null, (id) => {
        if (id !== null) void openMain();
    }, {flush: "sync", immediate: true});
    // 页面开着时主对话的持有状态变了（`botsChanged`）。只看同一个 bot：换选中由上面那条监听重新取。
    watch(current, (bot, previous) => {
        if (bot === null || previous === null || bot.id !== previous.id || bot.main === previous.main) return;
        const now = bot.main;
        if (now.state === "unavailable") {
            // 放下审批模式控件（组件卸载时退订主对话的帧），写原因；原因变了跟着换。取的过程中不动，回执到时按上面的判。
            if (main.value.state !== "loading") main.value = {state: "unavailable", reason: reasonOf(now)};
            return;
        }
        // 只在确定能用的结果（`held`、`none`）上自己重取；`opening` 还没定，等它推成 `held`。
        if (now.state !== "held" && now.state !== "none") return;
        recoveries += 1;
        if (main.value.state === "unavailable") void openMain();
    }, {flush: "sync"});

    // ---- 岗位 ----
    const profiles = shallowRef<readonly ProfileOption[] | null>(null);
    let profilesGeneration = 0;
    // 取不到时交回空表（岗位写 key，输出 17），原因进诊断。
    async function loadProfiles(): Promise<void> {
        const mine = (profilesGeneration += 1);
        let listing: readonly ProfileOption[];
        try {
            listing = await deps.profiles();
        } catch (error) {
            deps.report("profile-names-failed", `取不到 Profile 列表：${describe(error)}`);
            listing = [];
        }
        if (mine === profilesGeneration) profiles.value = listing;
    }
    onScopeDispose(deps.onProfilesChanged(() => void loadProfiles()));
    void loadProfiles();
    /** 正在换岗位的 bot 与要换成的。 */
    const switching = shallowRef<ReadonlyMap<string, string>>(new Map());
    const profile = computed(() => {
        const bot = current.value;
        return bot === null ? "" : switching.value.get(bot.id) ?? bot.profile;
    });
    const profileOptions = computed((): readonly ProfileOption[] | null => {
        const listing = profiles.value;
        if (listing === null) return null;
        const selectable = listing.filter((item) => item.selectable);
        const key = profile.value;
        if (key === "" || selectable.some((item) => item.key === key)) return selectable;
        return [listing.find((item) => item.key === key) ?? {key, name: key, description: "", selectable: false}, ...selectable];
    });
    const profileLocked = computed(() => {
        const bot = current.value;
        if (bot === null || switching.value.has(bot.id)) return true;
        return bot.main.state === "unavailable" && (bot.main.code === "record-invalid" || bot.main.code === "unsupported-runtime");
    });
    async function setProfile(key: string): Promise<void> {
        const bot = current.value;
        if (bot === null || profileLocked.value || removingIds.value.has(bot.id) || bot.profile === key) return;
        begin();
        const base = listed(bot.id)?.profile;
        switching.value = new Map([...switching.value, [bot.id, key]]);
        let result: SetProfileOutcome;
        try {
            result = await deps.setProfile(bot.id, key);
        } catch (error) {
            deps.report("set-profile-failed", `换岗位失败：${describe(error)}`);
            result = {ok: false, failure: {code: "unavailable"}};
        }
        // 先记回执再放下“正在换”：列表还没跟上时不闪回旧岗位。
        if (!result.ok) fail(bot.id, "profile", result.failure);
        else if (base !== undefined && base !== key && listed(bot.id)?.profile === base) remember(bot.id, {profile: {base, value: key}});
        switching.value = new Map([...switching.value].filter(([id]) => id !== bot.id));
    }

    // ---- 新建与删除 ----
    const presets = shallowRef<PresetsView>({state: "loading"});
    let presetsGeneration = 0;
    async function loadPresets(): Promise<void> {
        const mine = (presetsGeneration += 1);
        presets.value = {state: "loading"};
        let result: PresetsResult;
        try {
            result = await deps.presets();
        } catch (error) {
            deps.report("presets-failed", `取不到预设：${describe(error)}`);
            result = {ok: false, code: "unavailable"};
        }
        if (mine !== presetsGeneration) return;
        presets.value = result.ok ? {state: "ready", presets: result.presets} : {state: "failed", code: result.code};
    }

    // 建、删的回执与 `botsChanged` 谁先到没有保证（见上面“回执”），选中与焦点要等列表里出现或不再有这个 id 再定。同一时间只认最近发起的
    // 那一次：又发起了新建或删除、页面卸载时，前一次的等待作废（resolve 成 null），免得一次迟到的推送把选中与焦点拉回去。
    const operation = shallowRef(0);
    /** 等到 `ready()` 成立交回 true；等的期间 `operation` 变了交回 false。 */
    function until(mine: number, ready: () => boolean): Promise<boolean> {
        return new Promise((resolve) => {
            if (mine !== operation.value) return resolve(false);
            if (ready()) return resolve(true);
            // 不进模型的 effect scope：等待自己收尾，`dispose` 先改 `operation` 让它停下。
            const stop = watch([deps.items, operation], () => {
                if (mine !== operation.value) {
                    stop();
                    resolve(false);
                } else if (ready()) {
                    stop();
                    resolve(true);
                }
            }, {flush: "sync"});
        });
    }

    async function create(preset: string, raw: string): Promise<CreateOutcome> {
        const checked = normalizeBotName(raw);
        if (!checked.ok) return {ok: false, failure: {code: "invalid-name", problem: checked.problem}};
        const mine = (operation.value += 1);
        const picked = picks;
        let result: CreateResult;
        try {
            result = await deps.create(preset, checked.name);
        } catch (error) {
            deps.report("create-failed", `新建 bot 失败：${describe(error)}`);
            result = {ok: false, failure: {code: "unavailable"}};
        }
        if (!result.ok) return result;
        const botId = result.botId;
        const settled = until(mine, () => listed(botId) !== undefined).then((arrived) => {
            if (!arrived) return null;
            // 等的期间用户自己点了别的行：选中与焦点都留在用户选的那一行，同删除。
            if (picked !== picks) return current.value?.id ?? null;
            chosen.value = botId;
            return botId;
        });
        return {ok: true, botId, settled};
    }

    const canRemove = computed(() => bots.value.length > 1);
    const removing = computed(() => current.value !== null && removingIds.value.has(current.value.id));
    const settle = (botId: string): void => {
        removingIds.value = new Set([...removingIds.value].filter((id) => id !== botId));
    };
    // 回执说删成了、列表里还有它的：列表跟上时才放下“正在删”。不跟着 `operation` 作废，发起了别的写入也照样等到它离开列表。
    const leaving = new Set<string>();
    watch(deps.items, () => {
        for (const botId of leaving) {
            if (listed(botId) !== undefined) continue;
            leaving.delete(botId);
            settle(botId);
        }
    }, {flush: "sync"});
    async function remove(botId: string): Promise<string | null> {
        if (removingIds.value.has(botId) || listed(botId) === undefined || !canRemove.value) return null;
        const mine = (operation.value += 1);
        const order = deps.items.value.map((item) => item.id);
        const wasCurrent = current.value?.id === botId;
        const picked = picks;
        removingIds.value = new Set([...removingIds.value, botId]);
        let result: RemoveResult;
        try {
            result = await deps.remove(botId);
        } catch (error) {
            deps.report("remove-failed", `删除 bot 失败：${describe(error)}`);
            result = {ok: false, failure: {code: "unavailable"}};
        }
        if (!result.ok) {
            settle(botId);
            const line: FailureLine = {action: "remove", reason: result.failure};
            if (botId === current.value?.id) fail(botId, line.action, line.reason);
            else deps.notifyFailure(botId, line);
            return null;
        }
        // 成功了也保持忙，直到列表里不再有它：回执先到时它还在列表里，不能让人在这期间再改它。
        if (listed(botId) === undefined) settle(botId);
        else leaving.add(botId);
        if (!(await until(mine, () => listed(botId) === undefined))) return null;
        // 等的期间用户自己点了别的行：选中与焦点都留在用户选的那一行。
        if (picked !== picks) return current.value?.id ?? null;
        if (wasCurrent) {
            const first = bots.value[0] ?? null;
            chosen.value = first?.id ?? null;
            return first?.id ?? null;
        }
        // 被删那一行的下一行；没有就上一行。按发起删除时的次序找，跳过这期间也不在了的。
        const at = order.indexOf(botId);
        const after = order.slice(at + 1).find((id) => listed(id) !== undefined);
        const before = order.slice(0, at).reverse().find((id) => listed(id) !== undefined);
        return after ?? before ?? null;
    }

    return {
        state,
        failedCode,
        bots,
        current,
        select: (botId) => {
            picks += 1;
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
            name.value = current.value === null ? "" : storedName(current.value);
        },
        failure,
        avatarState,
        avatarBusy,
        uploadAvatar: (botId, image) => writeAvatar(botId, "upload", (id) => deps.uploadAvatar(id, image)),
        resetAvatar: async () => {
            const bot = current.value;
            if (bot !== null) await writeAvatar(bot.id, "reset", (id) => deps.resetAvatar(id));
        },
        avatarRejected: (botId, reason) => fail(botId, "upload", reason),
        main,
        approvalControl: control,
        profileOptions,
        profile,
        profileLocked,
        setProfile,
        retryMain: () => void openMain(),
        presets,
        loadPresets: () => void loadPresets(),
        create,
        canRemove,
        removing,
        remove,
        cancel: () => {
            operation.value += 1;
        },
    };
}
