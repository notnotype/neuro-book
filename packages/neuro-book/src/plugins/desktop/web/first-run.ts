/**
 * 首次启动向导的宿主（docs/specs/runtime/desktop-shell.md 输出 34）：什么时候打开、当前第几步、各项的值与在途值、写配置、写
 * “看过了”的记录、打开两处位置。组件 `FirstRunWizard` 只画它交出的 `props` 并把用户的动作交回来。
 *
 * 值的写法分两种：主题、明暗、语言由别的插件声明，只有声明者能写（configuration.md 输出 11），所以经它们的切换命令写，与命令
 * 面板相同；桌面三项是本插件的配置项，直接写用户层。点了先按所选显示（在途值），写完以配置服务为准；失败时在途值丢掉、控件回到
 * 配置服务的值，状态行说明原因。
 *
 * 步骤是稳定的键（`FIRST_RUN_STEPS`），缺省四步；遥测交出了“发送哪些数据”这一步（`telemetry.step`）时插在“桌面”之后成为五步。那一步的
 * 开关在遥测那边，按“下一步”时才写（`commit`），成功才前进；Esc 与“上一步”不写。向导关掉、或这一页不会打开它时，经
 * `telemetry.noticeSettled` 告诉遥测结果（client.md 输出 2）：遥测据此决定发不发工作台通知。
 */

import {computed, reactive, watch} from "vue";
import type {ComputedRef, Ref} from "vue";
import {Type} from "typebox";

import type {TextRef} from "@notnotype/nb-ui/text";

import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {WIZARD_STEP_RECORD_FAILED} from "nbook/plugins/telemetry/shared/contracts";
import type {NoticeOutcome, TelemetryWizardStep, WizardStepCommit} from "nbook/plugins/telemetry/shared/contracts";
import {localeSetting} from "nbook/plugins/settings/shared/contracts";
import {appearanceSetting, themeSetting} from "nbook/plugins/workbench/shared/contracts";
import type {WindowDesktop} from "nbook/shared/host";
import type {InstallFacts} from "nbook/shared/desktop-bridge";
import type {SettingsService} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import {desktopSettings} from "../shared/contracts";
import {desktopText} from "../shared/text";

/** “看过首次启动向导”的记录：用户范围、各客户端共用（端口顺延换了客户端身份也不再出现）。只存看过的时刻。 */
export const FIRST_RUN_RECORD = defineRecord({
    key: "first-run",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({at: Type.String({minLength: 1})}, {additionalProperties: false}),
});

export const firstRunStore = defineStore("desktop-first-run", ({persist}) => {
    const seen = persist(FIRST_RUN_RECORD, {initial: {at: ""}});
    return {
        state: {seen},
        actions: {
            /**
             * 记下看过：已有记录（命令重开的向导）不重写；上一次没写成、队列暂停时先整条放弃再写，否则这次会排在暂停的那条
             * 后面一直不发。
             */
            remember: (at: string) => {
                if (seen.base?.status === "ok") return Promise.resolve("unchanged" as const);
                if (seen.save.state === "failed" || seen.save.state === "unknown") seen.discardAll();
                return seen.commit(() => ({at}));
            },
        },
    };
});

export type FirstRunRecordStore = ReturnType<typeof firstRunStore.create>;

/**
 * 切换命令的 id 是声明者的公开接口（`nbook.workbench` 的主题、明暗，`nbook.settings` 的语言）；跨插件只引对方的
 * `shared/contracts.ts`，这三个常量在对方的 `web/` 里，所以照抄字面量。
 */
const SWITCH_THEME = "nbook.settings.switch-theme";
const SWITCH_APPEARANCE = "nbook.settings.switch-appearance";
const SWITCH_LOCALE = "nbook.settings.switch-locale";

/** 向导的步骤，按出现顺序；`telemetry` 只在遥测交出了那一步时有。 */
export const FIRST_RUN_STEPS = ["welcome", "appearance", "desktop", "telemetry", "ready"] as const;
export type FirstRunStepKey = (typeof FIRST_RUN_STEPS)[number];
const DEFAULT_STEPS: ReadonlyArray<FirstRunStepKey> = FIRST_RUN_STEPS.filter((key) => key !== "telemetry");

type DesktopOption = "desktopShortcut" | "terminalCommand" | "openAtLogin" | "tray";
type Appearance = "light" | "dark" | "system";

/** 第三步出现哪几行，按这个顺序（输出 34）。 */
function shownOptionsOf(facts: InstallFacts | null): ReadonlyArray<DesktopOption> {
    if (facts?.installed !== true || !facts.defaultStateRoot) return ["tray"];
    return facts.terminalCommand ? ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"] : ["desktopShortcut", "openAtLogin", "tray"];
}

/** 向导里改了一项（组件 `FirstRunWizard` 的 `change` 事件）。 */
export type FirstRunChange =
    | {readonly key: "theme"; readonly value: string}
    | {readonly key: "appearance"; readonly value: Appearance}
    | {readonly key: "locale"; readonly value: string}
    | {readonly key: DesktopOption; readonly value: boolean};
export type RevealOutcome = "ok" | "missing" | "not-directory" | "not-accessible" | "no-desktop" | "open-failed" | "unavailable";

/** 状态行的文字：宿主按码取好（键在本插件的目录里）。 */
export type FirstRunMessage =
    | {readonly kind: "not-saved"; readonly item: "theme" | "appearance" | "locale" | DesktopOption; readonly cause: "unavailable" | "write-failed" | null}
    | {readonly kind: "unknown-outcome"; readonly item: DesktopOption}
    | {readonly kind: "reveal"; readonly code: Exclude<RevealOutcome, "ok" | "missing">}
    /** “发送哪些数据”那一步按“下一步”没写成：留在这一步。 */
    | {readonly kind: "notice-not-saved"; readonly cause: Extract<WizardStepCommit, {ok: false}>["cause"]};

/** 状态行的文字键：失败的那一项按它在向导里的名字说。 */
const ITEM_NAME = {
    theme: "firstRun.appearance.theme",
    appearance: "firstRun.appearance.scheme",
    locale: "firstRun.appearance.locale",
    desktopShortcut: "firstRun.desktop.desktopShortcut.title",
    terminalCommand: "firstRun.desktop.terminalCommand.title",
    openAtLogin: "firstRun.desktop.openAtLogin.title",
    tray: "firstRun.desktop.tray.title",
} as const;

/**
 * 状态行的文字，`t` 是窗口的翻译。“发送哪些数据”那一步只差告知记录没写下（`record-failed`）时，两个设置已经写下，不说“没有保存”，
 * 用遥测给的说法。
 */
export function firstRunMessageText(message: FirstRunMessage | null, t: (text: TextRef) => string): string | null {
    if (message === null) return null;
    if (message.kind === "reveal") return t(desktopText(`firstRun.errors.reveal.${message.code}`));
    if (message.kind === "notice-not-saved") {
        if (message.cause === "record-failed") return t(WIZARD_STEP_RECORD_FAILED);
        if (message.cause === null) return t(desktopText("firstRun.errors.noticeNotSaved"));
        return t(desktopText("firstRun.errors.noticeNotSavedBecause", {cause: t(desktopText(`firstRun.errors.causes.${message.cause}`))}));
    }
    const name = t(desktopText(ITEM_NAME[message.item]));
    if (message.kind === "unknown-outcome") return t(desktopText("firstRun.errors.unknownOutcome", {name}));
    if (message.cause === null) return t(desktopText("firstRun.errors.notSaved", {name}));
    return t(desktopText("firstRun.errors.notSavedBecause", {name, cause: t(desktopText(`firstRun.errors.causes.${message.cause}`))}));
}

/** 遥测交给向导的：那一步（遥测不可用、环境变量关掉了遥测时为 null）与报结果的出口。 */
export interface FirstRunTelemetry {
    readonly step: TelemetryWizardStep | null;
    noticeSettled(outcome: NoticeOutcome): void;
}

export interface FirstRunOptions {
    readonly settings: SettingsService;
    readonly commands: Pick<CommandService, "execute">;
    readonly desktop: WindowDesktop;
    readonly store: FirstRunRecordStore;
    /** 已接受的主题与它们的缩略图，按显示顺序；名字已按当前语言取好（语言换了重新求值）。 */
    readonly themes: ComputedRef<ReadonlyArray<{readonly id: string; readonly name: string; readonly thumbnails: {readonly light: string; readonly dark: string} | null}>>;
    readonly locales: ReadonlyArray<{readonly value: string; readonly label: string}>;
    /** 系统此刻是不是暗色（跟随系统时缩略图取哪张）。 */
    readonly systemDark: Ref<boolean>;
    readonly library: () => Promise<string | null>;
    readonly revealLibrary: () => Promise<RevealOutcome>;
    readonly now: () => number;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 遥测的窗口服务不在时不给：向导是四步，也不报结果。 */
    readonly telemetry?: FirstRunTelemetry;
}

export interface FirstRun {
    /** 组件要的属性（`error` 是结构化的，组件外层按码取文字）。 */
    readonly view: ComputedRef<{
        readonly open: boolean;
        /** 第几步，从 1 起，对应 `steps` 里的位置。 */
        readonly step: number;
        readonly steps: ReadonlyArray<FirstRunStepKey>;
        readonly themes: FirstRunOptions["themes"]["value"];
        readonly theme: string;
        readonly appearance: Appearance;
        readonly dark: boolean;
        readonly locales: FirstRunOptions["locales"];
        readonly locale: string;
        readonly options: Readonly<Record<DesktopOption, boolean>>;
        readonly shownOptions: ReadonlyArray<DesktopOption>;
        readonly places: {readonly stateRoot: string | null; readonly library: string | null};
        readonly libraryMissing: boolean;
        readonly message: FirstRunMessage | null;
        /** “发送哪些数据”那一步的写入还没结算：“下一步”显示进行中，“上一步”停用。 */
        readonly busy: boolean;
    }>;
    /** 命令面板的“打开桌面版欢迎向导”：不看记录；已开着时什么也不做。 */
    show(): void;
    /** 在“发送哪些数据”那一步：写下两个开关与告知，成功才前进；结算之前再按不另发。 */
    next(): void;
    back(): void;
    /** 跳过、Esc 与最后一步的“开始写作”：关掉并写记录。 */
    close(): void;
    change(change: FirstRunChange): void;
    openPlace(place: "state-root" | "library"): void;
    dispose(): void;
}

export function createFirstRun(options: FirstRunOptions): FirstRun {
    const {settings, desktop, store} = options;
    const telemetry = options.telemetry ?? null;
    const steps: ReadonlyArray<FirstRunStepKey> = (telemetry?.step ?? null) === null ? DEFAULT_STEPS : FIRST_RUN_STEPS;
    const state = reactive({
        open: false,
        step: 1,
        /** 这一次打开里按“下一步”写下过“发送哪些数据”那一步：关掉时告诉遥测告知过了。 */
        passedTelemetry: false,
        /** “发送哪些数据”那一步的写入还没结算。 */
        committing: false,
        /** 写入没结算时向导就关了：结算后再告诉遥测（见 `settleClosed`）。 */
        settleAfterCommit: false,
        /** 这一页里打开过向导；没打开过、记录已有时告诉遥测向导不会打开。 */
        opened: false,
        settledWillNotOpen: false,
        /** 这一页里关过向导：之后记录写不成也不再自己打开（下次打开桌面版时再出现）。 */
        dismissed: false,
        pending: {} as Partial<Record<FirstRunChange["key"], string | boolean>>,
        /**
         * “在终端里使用 nbook”那一行显示配置里的值，而不是初值开：写入成功过，或这次打开不是首次启动（命令重开）。写失败不算：
         * 失败后用户点的值还留在 `pending` 里，显示与重试写入的都是它（`terminalValue`）。
         */
        terminalCommitted: false,
        message: null as FirstRunMessage | null,
        facts: desktop.facts() as InstallFacts | null,
        library: null as string | null,
        libraryMissing: false,
    });
    const stopFacts = desktop.onFacts((facts) => {
        state.facts = facts;
    });

    // 出现条件（输出 34 的表）：记录读到了、是“没有”，用户层配置可用（否则控件按缺省值显示），这一页还没关过。
    const seen = computed(() => store.state.seen);
    const shouldOpen = computed(() => {
        const field = seen.value;
        if (!desktop.available || state.dismissed || !field.ready || field.base?.status !== "missing") return false;
        return settings.inspect(desktopSettings.zoom).user.status === "ok";
    });
    /**
     * `firstLaunch`：由记录缺失触发的首次出现。只有这时终端那一行的初值是开（新装并走完向导的人才改 PATH）；命令重开不是首次启动，
     * 这一行与别的三行一样显示当前设置值，按“下一步”写回的也是它，不会悄悄把用户关掉的 PATH 重新打开。
     */
    const open = (firstLaunch: boolean): void => {
        state.open = true;
        state.opened = true;
        state.step = 1;
        state.passedTelemetry = false;
        // 上一次打开时点过又没离开那一步的选择不带到这一次。
        delete state.pending.terminalCommand;
        state.terminalCommitted = !firstLaunch;
        telemetry?.step?.reset();
    };
    /** 终端那一行显示的值，也是离开“桌面”这一步时写入的值：两处共用，显示的就是会写的。 */
    const terminalValue = (): boolean => (state.pending.terminalCommand as boolean | undefined) ?? (state.terminalCommitted ? settings.get(desktopSettings.terminalCommand) : true);
    /**
     * 关掉向导时告诉遥测：这一次打开里经过了“发送哪些数据”就是告知过了。那一步的写入还没结算时（按了“下一步”又按 Esc、跳过，或另一个
     * 窗口写了记录）结果还不知道，等结算（`commitTelemetry`）再报：写下了是告知过，没写下是关掉、没告知。
     */
    const settleClosed = (): void => {
        if (state.committing) {
            state.settleAfterCommit = true;
            return;
        }
        telemetry?.noticeSettled(state.passedTelemetry ? "wizard-showed-notice" : "wizard-closed-without-notice");
    };
    const stopOpen = watch(shouldOpen, (should) => {
        if (!should || state.open) return;
        open(true);
    }, {immediate: true});
    // 另一个窗口写了记录：这一页开着的向导随之关掉；坏记录、别的版本写的当作看过，记一条诊断。这一页还没打开过向导时，记录已有
    // （含坏记录）就是向导不会打开。
    const stopSeen = watch(() => seen.value.base?.status, (status) => {
        if (status === "ok" && state.open && !state.dismissed) {
            state.open = false;
            state.dismissed = true;
            settleClosed();
        }
        if (status !== undefined && status !== "missing" && !state.opened && !state.settledWillNotOpen) {
            state.settledWillNotOpen = true;
            telemetry?.noticeSettled("wizard-will-not-open");
        }
        if (status === "corrupt" || status === "unsupported-version") options.report("desktop.first-run.record-unreadable", `The first-run record is ${status}; treating it as seen`);
    }, {immediate: true});

    const appearance = computed(() => (state.pending.appearance as Appearance | undefined) ?? (settings.get(appearanceSetting) as Appearance));
    const view = computed(() => ({
        open: state.open,
        step: state.step,
        steps,
        themes: options.themes.value,
        theme: (state.pending.theme as string | undefined) ?? String(settings.get(themeSetting)),
        appearance: appearance.value,
        dark: appearance.value === "dark" || (appearance.value === "system" && options.systemDark.value),
        locales: options.locales,
        locale: (state.pending.locale as string | undefined) ?? String(settings.get(localeSetting)),
        options: {
            desktopShortcut: (state.pending.desktopShortcut as boolean | undefined) ?? settings.get(desktopSettings.desktopShortcut),
            // 首次启动时这一行的初值是开，不是配置里的缺省（关）：离开“桌面”这一步时才写（`commitDesktopStep`），跳过向导的不写。
            terminalCommand: terminalValue(),
            openAtLogin: (state.pending.openAtLogin as boolean | undefined) ?? settings.get(desktopSettings.openAtLogin),
            tray: (state.pending.tray as boolean | undefined) ?? settings.get(desktopSettings.closeLastWindow) === "tray",
        },
        // 桌面快捷方式与开机自启只对安装版、缺省状态根生效（输出 27、33）；“在终端里使用 nbook”另要 Windows 与正式标识，壳算好交来
        // （`facts.terminalCommand`，输出 41）。安装事实还没到时只给关窗去向。
        shownOptions: shownOptionsOf(state.facts),
        places: {stateRoot: state.facts?.stateRoot ?? null, library: state.library},
        libraryMissing: state.libraryMissing,
        message: state.message,
        busy: state.committing,
    }));

    /** 写一项：在途值先显示；写完（不论成败）丢掉在途值，配置服务的值就是结果。 */
    const write = async (change: Exclude<FirstRunChange, {key: "terminalCommand"}>): Promise<void> => {
        state.pending[change.key] = change.value;
        state.message = null;
        let message: FirstRunMessage | null = null;
        try {
            if (change.key === "theme" || change.key === "appearance" || change.key === "locale") {
                const command = change.key === "theme" ? SWITCH_THEME : change.key === "appearance" ? SWITCH_APPEARANCE : SWITCH_LOCALE;
                const result = await options.commands.execute(command, {[change.key]: change.value});
                if (!result.ok) {
                    // 命令的失败码只分得出连不上；写入失败、结果未知都并成 execution-error，不另说原因。
                    message = {kind: "not-saved", item: change.key, cause: result.code === "unavailable" ? "unavailable" : null};
                    options.report("desktop.first-run.write-failed", `Switching ${change.key} failed: ${result.code}`, {reason: result.reason});
                }
            } else {
                const result = change.key === "tray"
                    ? await settings.update(desktopSettings.closeLastWindow, change.value ? "tray" : "quit", {layer: "user"})
                    : await settings.update(change.key === "desktopShortcut" ? desktopSettings.desktopShortcut : desktopSettings.openAtLogin, change.value, {layer: "user"});
                if (!result.ok) {
                    message = result.code === "unknown-outcome"
                        ? {kind: "unknown-outcome", item: change.key}
                        : {kind: "not-saved", item: change.key, cause: result.code === "unavailable" || result.code === "write-failed" ? result.code : null};
                    options.report("desktop.first-run.write-failed", `Writing ${change.key} failed: ${result.code}`, {detail: result.detail});
                }
            }
        } finally {
            // 只在没有更新的点选覆盖时清：快速连点两张卡片，后一次的在途值不该被前一次的结果抹掉。
            if (state.pending[change.key] === change.value) delete state.pending[change.key];
            if (message !== null) state.message = message;
        }
    };

    const loadLibrary = async (): Promise<void> => {
        const path = await options.library();
        if (path !== null) state.library = path;
    };
    const keyOf = (step: number): FirstRunStepKey => steps[step - 1]!;
    const advance = (): void => {
        if (state.step >= steps.length) return;
        state.step += 1;
        state.message = null;
        if (keyOf(state.step) === "ready") void loadLibrary();
    };
    /**
     * “桌面”那一步按“下一步”，并且“在终端里使用 nbook”这一行出现着：把这一行显示的值写进用户层，写下才前进（输出 34 第 3 步）。别的开关点了就写，
     * 这一行不同：它的初值是开，只有走过这一步的人才该被改 PATH，跳过向导的保持缺省关。写失败时留在这一步，显示的值不变（用户点的
     * 仍是点的），重试写同一个值。按“下一步”就是确认这一步：写入发出后即使立刻按 Esc，写入仍会完成，这是预期，不撤销。
     */
    const commitDesktopStep = async (): Promise<void> => {
        state.committing = true;
        state.message = null;
        const value = terminalValue();
        let advanced = false;
        try {
            const result = await settings.update(desktopSettings.terminalCommand, value, {layer: "user"});
            if (result.ok) {
                delete state.pending.terminalCommand;
                state.terminalCommitted = true;
                advanced = state.open && keyOf(state.step) === "desktop";
            } else if (state.open && keyOf(state.step) === "desktop") {
                state.message = result.code === "unknown-outcome"
                    ? {kind: "unknown-outcome", item: "terminalCommand"}
                    : {kind: "not-saved", item: "terminalCommand", cause: result.code === "unavailable" || result.code === "write-failed" ? result.code : null};
                options.report("desktop.first-run.write-failed", `Writing terminalCommand failed: ${result.code}`, {detail: result.detail});
            }
        } finally {
            state.committing = false;
            if (state.settleAfterCommit) {
                state.settleAfterCommit = false;
                settleClosed();
            }
        }
        if (advanced) advance();
    };
    /** “发送哪些数据”那一步按“下一步”：写下才前进。结算时向导已关（别的窗口写了记录）或已不在这一步时，只记下告知过。 */
    const commitTelemetry = async (step: TelemetryWizardStep): Promise<void> => {
        state.committing = true;
        state.message = null;
        try {
            const result = await step.commit();
            if (result.ok) {
                state.passedTelemetry = true;
                if (state.open && keyOf(state.step) === "telemetry") advance();
            } else if (state.open && keyOf(state.step) === "telemetry") {
                state.message = {kind: "notice-not-saved", cause: result.cause};
            }
        } finally {
            state.committing = false;
            if (state.settleAfterCommit) {
                state.settleAfterCommit = false;
                settleClosed();
            }
        }
    };

    return {
        view,
        show() {
            if (state.open) return;
            open(false);
            state.message = null;
        },
        next() {
            if (state.committing) return;
            const step = telemetry?.step ?? null;
            if (keyOf(state.step) === "telemetry" && step !== null) {
                void commitTelemetry(step);
                return;
            }
            if (keyOf(state.step) === "desktop" && shownOptionsOf(state.facts).includes("terminalCommand")) {
                void commitDesktopStep();
                return;
            }
            advance();
        },
        back() {
            if (state.step <= 1 || state.committing) return;
            state.step -= 1;
            state.message = null;
        },
        close() {
            if (!state.open) return;
            state.open = false;
            state.dismissed = true;
            state.message = null;
            settleClosed();
            void store.actions.remember(new Date(options.now()).toISOString()).then((result) => {
                // 别的窗口先写了也算成功：commit 遇到冲突会在新快照上重放，结果仍是 saved。
                if (result !== "failed" && result !== "unknown") return;
                const save = store.state.seen.save;
                options.report("desktop.first-run.record-failed", `Writing the first-run record ended ${result}; the wizard shows again next time`, {code: "code" in save ? save.code : null});
            });
        },
        change(change) {
            if (change.key === "terminalCommand") {
                // 只记下显示的值，离开这一步时才写（`commitDesktopStep`）。
                state.pending.terminalCommand = change.value;
                state.message = null;
                return;
            }
            void write(change);
        },
        openPlace(place) {
            state.message = null;
            if (place === "state-root") {
                desktop.openStateRoot();
                return;
            }
            void options.revealLibrary().then((outcome) => {
                state.libraryMissing = outcome === "missing";
                if (outcome !== "ok" && outcome !== "missing") state.message = {kind: "reveal", code: outcome};
            });
        },
        dispose() {
            stopFacts();
            stopOpen();
            stopSeen();
        },
    };
}
