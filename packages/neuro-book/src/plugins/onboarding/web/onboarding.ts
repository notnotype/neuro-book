/**
 * 首次引导的宿主（docs/specs/onboarding/first-run.md）：什么时候打开、当前第几步、各项的值与在途值、写配置、写“看过了”的记录、收尾时按
 * 顺序写桌面与遥测。界面组件 `OnboardingWizard` 只画它交出的 `view` 并把用户的动作交回来。
 *
 * 值的写法分两种：主题、明暗、语言由别的插件声明，只有声明者能写（configuration.md 输出 11），所以经它们的切换命令写，与命令面板相同；
 * 工作台模式与 AI 辅助程度是本插件声明的用户层设置，直接写。点了先按所选显示（在途值），写完以配置服务为准；失败时在途值丢掉、控件回到
 * 配置服务的值，状态行说明原因。
 *
 * 登录、连接 AI、桌面几行、遥测的选项都是可选的伙伴：账号插件、模型服务、桌面壳、遥测不在时对应的内容就不出现，其余照常。收尾时
 * （“开始写作”）先写桌面的终端那一行、再写遥测的告知，两者都成功才关闭引导并写记录；失败留在最后一步，状态行说明原因。
 */

import {computed, reactive, watch} from "vue";
import type {ComputedRef, Ref} from "vue";
import {Type} from "typebox";

import type {TextRef} from "@notnotype/nb-ui/text";

import type {AccountWindowService} from "nbook/plugins/account/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import type {DesktopMessage, DesktopOnboarding, DesktopOnboardingView, DesktopOption} from "nbook/plugins/desktop/shared/contracts";
import {localeSetting} from "nbook/plugins/settings/shared/contracts";
import {WIZARD_STEP_RECORD_FAILED} from "nbook/plugins/telemetry/shared/contracts";
import type {NoticeOutcome, TelemetryWizardStep, WizardStepCommit} from "nbook/plugins/telemetry/shared/contracts";
import {appearanceSetting, themeSetting} from "nbook/plugins/workbench/shared/contracts";
import type {SettingsService} from "nbook/shared/settings";
import {defineRecord} from "nbook/shared/storage";
import {defineStore} from "nbook/shared/store/store";

import type {AiAssist, DefaultMode} from "../shared/contracts";
import {onboardingSettings} from "../shared/contracts";
import {onboardingText} from "../shared/text";
import type {ConnectAi, ConnectView} from "./connect-ai";

/** “看过引导”的记录：用户范围、各客户端共用（端口顺延换了客户端身份也不再出现）。只存看过的时刻。 */
export const ONBOARDING_RECORD = defineRecord({
    key: "onboarding",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({at: Type.String({minLength: 1})}, {additionalProperties: false}),
});

export const onboardingStore = defineStore("onboarding", ({persist}) => {
    const seen = persist(ONBOARDING_RECORD, {initial: {at: ""}});
    return {
        state: {seen},
        actions: {
            /**
             * 记下看过：已有记录（命令重开的引导）不重写；上一次没写成、队列暂停时先整条放弃再写，否则这次会排在暂停的那条后面一直不发。
             */
            remember: (at: string) => {
                if (seen.base?.status === "ok") return Promise.resolve("unchanged" as const);
                if (seen.save.state === "failed" || seen.save.state === "unknown") seen.discardAll();
                return seen.commit(() => ({at}));
            },
        },
    };
});

export type OnboardingRecordStore = ReturnType<typeof onboardingStore.create>;

/**
 * 切换命令的 id 是声明者的公开接口（`nbook.workbench` 的主题、明暗，`nbook.settings` 的语言）；跨插件只引对方的 `shared/contracts.ts`，
 * 这三个常量在对方的 `web/` 里，所以照抄字面量。
 */
const SWITCH_THEME = "nbook.settings.switch-theme";
const SWITCH_APPEARANCE = "nbook.settings.switch-appearance";
const SWITCH_LOCALE = "nbook.settings.switch-locale";

/** 引导的步骤，按出现顺序。 */
export const ONBOARDING_STEPS = ["appearance", "account", "preferences", "ai", "finish"] as const;
export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number];

type Appearance = "light" | "dark" | "system";
export type OnboardingItem = "theme" | "appearance" | "locale" | "defaultMode" | "aiAssist";

/** 引导里改了一项（组件的 `change` 事件）。 */
export type OnboardingChange =
    | {readonly key: "theme"; readonly value: string}
    | {readonly key: "appearance"; readonly value: Appearance}
    | {readonly key: "locale"; readonly value: string}
    | {readonly key: "defaultMode"; readonly value: DefaultMode}
    | {readonly key: "aiAssist"; readonly value: AiAssist}
    | {readonly key: DesktopOption; readonly value: boolean};

/** 状态行的文字：宿主按码取好（键在本插件的目录里）。 */
export type OnboardingMessage =
    | {readonly kind: "not-saved"; readonly item: OnboardingItem; readonly cause: "unavailable" | "write-failed" | null}
    | {readonly kind: "unknown-outcome"; readonly item: OnboardingItem}
    | {readonly kind: "desktop"; readonly message: DesktopMessage}
    /** “发送哪些数据”没写成：留在最后一步。 */
    | {readonly kind: "notice-not-saved"; readonly cause: Extract<WizardStepCommit, {ok: false}>["cause"]};

export function onboardingMessageText(message: OnboardingMessage | null, t: (text: TextRef) => string): string | null {
    if (message === null) return null;
    const causeText = (cause: "unavailable" | "write-failed"): string => t(onboardingText(`errors.causes.${cause}`));
    if (message.kind === "notice-not-saved") {
        if (message.cause === "record-failed") return t(WIZARD_STEP_RECORD_FAILED);
        if (message.cause === null) return t(onboardingText("errors.noticeNotSaved"));
        return t(onboardingText("errors.noticeNotSavedBecause", {cause: causeText(message.cause)}));
    }
    if (message.kind === "desktop") {
        const inner = message.message;
        if (inner.kind === "reveal") return t(onboardingText(`errors.reveal.${inner.code}`));
        const name = t(onboardingText(inner.item === "terminalCommand" || inner.item === "desktopShortcut" || inner.item === "openAtLogin" || inner.item === "tray" ? `finish.desktop.${inner.item}.title` : "errors.items.theme"));
        if (inner.kind === "unknown-outcome") return t(onboardingText("errors.unknownOutcome", {name}));
        return inner.cause === null ? t(onboardingText("errors.notSaved", {name})) : t(onboardingText("errors.notSavedBecause", {name, cause: causeText(inner.cause)}));
    }
    const name = t(onboardingText(`errors.items.${message.item}`));
    if (message.kind === "unknown-outcome") return t(onboardingText("errors.unknownOutcome", {name}));
    return message.cause === null ? t(onboardingText("errors.notSaved", {name})) : t(onboardingText("errors.notSavedBecause", {name, cause: causeText(message.cause)}));
}

/** 遥测交给引导的：那一步（遥测不可用、环境变量关掉了遥测时为 null）与报结果的出口。 */
export interface OnboardingTelemetry {
    readonly step: TelemetryWizardStep | null;
    noticeSettled(outcome: NoticeOutcome): void;
}

export interface OnboardingOptions {
    readonly settings: SettingsService;
    readonly commands: Pick<CommandService, "execute">;
    readonly store: OnboardingRecordStore;
    /** 已接受的主题与它们的缩略图，按显示顺序；名字已按当前语言取好（语言换了重新求值）。 */
    readonly themes: ComputedRef<ReadonlyArray<{readonly id: string; readonly name: string; readonly thumbnails: {readonly light: string; readonly dark: string} | null}>>;
    readonly locales: ReadonlyArray<{readonly value: string; readonly label: string}>;
    /** 系统此刻是不是暗色（跟随系统时缩略图取哪张）。 */
    readonly systemDark: Ref<boolean>;
    /** 记录还没有时自动弹出；启动环境关掉时为假（命令照样能打开）。 */
    readonly auto: boolean;
    readonly now: () => number;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
    /** 登录步骤里要的账号窗口服务；账号插件不在时为 null，这一步只有一句话。 */
    readonly account: AccountWindowService | null;
    /** 连接 AI 的流程；模型服务不可用时为 null（这一步显示“稍后在设置里配”）。 */
    readonly connect: ConnectAi | null;
    /** 桌面壳里才有。 */
    readonly desktop: DesktopOnboarding | null;
    /** 遥测的窗口服务不在时不给：不报结果。 */
    readonly telemetry?: OnboardingTelemetry;
}

export interface OnboardingView {
    readonly open: boolean;
    /** 第几步，从 1 起，对应 `steps` 里的位置。 */
    readonly step: number;
    readonly steps: ReadonlyArray<OnboardingStepKey>;
    readonly themes: OnboardingOptions["themes"]["value"];
    readonly theme: string;
    readonly appearance: Appearance;
    readonly dark: boolean;
    readonly locales: OnboardingOptions["locales"];
    readonly locale: string;
    readonly defaultMode: DefaultMode;
    readonly aiAssist: AiAssist;
    /** 纯手搓时第四步先收起，用户点“看看 AI 连接方式”后展开。 */
    readonly aiRevealed: boolean;
    readonly ai: ConnectView | null;
    readonly aiConnected: boolean;
    readonly account: {readonly available: boolean; readonly phase: string | null; readonly name: string | null};
    readonly desktop: DesktopOnboardingView | null;
    /** 遥测交出了“发送哪些数据”：收尾步里放它的内容。 */
    readonly hasTelemetry: boolean;
    readonly message: OnboardingMessage | null;
    /** 收尾的写入还没结算：“开始写作”显示进行中，别的按钮停用。 */
    readonly busy: boolean;
}

export interface Onboarding {
    readonly view: ComputedRef<OnboardingView>;
    /** 命令“打开新手引导”：不看记录，回到第一步；已开着时什么也不做。 */
    show(): void;
    /** 接着上次收起的那一步打开；已开着时什么也不做。 */
    resume(): void;
    next(): void;
    back(): void;
    /** 跳过引导：关掉并写记录，以后不再自己出现。 */
    close(): void;
    /**
     * Esc：先收起来，不写记录，下次打开应用还会出现。Esc 是随手一按，不能替用户决定永远不看。交回“以后还会不会自己出现”：
     * 已经看过、由命令重开的引导按 Esc 就是关掉，为假。
     */
    postpone(): boolean;
    /** 收尾步的“开始写作”：写桌面与遥测，成功才关。 */
    finish(): void;
    change(change: OnboardingChange): void;
    revealAi(): void;
    openPlace(place: "state-root" | "library"): void;
    dispose(): void;
}

export function createOnboarding(options: OnboardingOptions): Onboarding {
    const {settings, store, desktop, connect, account} = options;
    const telemetry = options.telemetry ?? null;
    const steps = ONBOARDING_STEPS;
    const state = reactive({
        open: false,
        step: 1,
        /** 这一次打开里“发送哪些数据”写下过：关掉时告诉遥测告知过了。 */
        passedTelemetry: false,
        /** 收尾的写入还没结算。 */
        committing: false,
        /** 写入没结算时引导就关了：结算后再告诉遥测（见 `settleClosed`）。 */
        settleAfterCommit: false,
        /** 这一页里打开过引导；没打开过、记录已有时告诉遥测引导不会打开。 */
        opened: false,
        settledWillNotOpen: false,
        /** 这一页里关过引导：之后记录写不成也不再自己打开（下次打开应用时再出现）。 */
        dismissed: false,
        pending: {} as Partial<Record<"theme" | "appearance" | "locale" | "defaultMode" | "aiAssist", string>>,
        aiRevealed: false,
        message: null as OnboardingMessage | null,
    });

    // 出现条件：记录读到了、是“没有”，用户层配置可用（否则控件按缺省值显示），环境没有关掉自动弹出，这一页还没关过。
    const seen = computed(() => store.state.seen);
    const shouldOpen = computed(() => {
        const field = seen.value;
        if (!options.auto || state.dismissed || !field.ready || field.base?.status !== "missing") return false;
        return settings.inspect(onboardingSettings.aiAssist).user.status === "ok";
    });
    const open = (firstLaunch: boolean): void => {
        state.open = true;
        state.opened = true;
        state.step = 1;
        state.passedTelemetry = false;
        state.aiRevealed = false;
        state.message = null;
        desktop?.begin(firstLaunch);
        telemetry?.step?.reset();
        connect?.leave();
    };
    /**
     * 关掉引导时告诉遥测：这一次打开里写下过“发送哪些数据”就是告知过了。写入还没结算时（按了“开始写作”又按 Esc）结果还不知道，
     * 等结算再报：写下了是告知过，没写下是关掉、没告知。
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
    // 自动弹出被环境关掉：引导不会打开，遥测不必再等。
    if (!options.auto) telemetry?.noticeSettled("wizard-will-not-open");
    // 另一个窗口写了记录：这一页开着的引导随之关掉；坏记录、别的版本写的当作看过，记一条诊断。这一页还没打开过引导时，记录已有
    // （含坏记录）就是引导不会打开。
    const stopSeen = watch(() => seen.value.base?.status, (status) => {
        if (status === "ok" && state.open && !state.dismissed) {
            state.open = false;
            state.dismissed = true;
            settleClosed();
        }
        if (options.auto && status !== undefined && status !== "missing" && !state.opened && !state.settledWillNotOpen) {
            state.settledWillNotOpen = true;
            telemetry?.noticeSettled("wizard-will-not-open");
        }
        if (status === "corrupt" || status === "unsupported-version") options.report("onboarding.record-unreadable", `The onboarding record is ${status}; treating it as seen`);
    }, {immediate: true});

    const appearance = computed(() => (state.pending.appearance as Appearance | undefined) ?? (settings.get(appearanceSetting) as Appearance));
    const accountView = computed(() => {
        const current = account?.view.value ?? null;
        const status = current?.status ?? null;
        return {available: account !== null, phase: current === null || current.unavailable || status === null ? null : status.phase, name: status?.account?.name ?? status?.account?.username ?? null};
    });
    const view = computed((): OnboardingView => ({
        open: state.open,
        step: state.step,
        steps,
        themes: options.themes.value,
        theme: state.pending.theme ?? String(settings.get(themeSetting)),
        appearance: appearance.value,
        dark: appearance.value === "dark" || (appearance.value === "system" && options.systemDark.value),
        locales: options.locales,
        locale: state.pending.locale ?? String(settings.get(localeSetting)),
        defaultMode: (state.pending.defaultMode as DefaultMode | undefined) ?? settings.get(onboardingSettings.defaultMode),
        aiAssist: (state.pending.aiAssist as AiAssist | undefined) ?? settings.get(onboardingSettings.aiAssist),
        aiRevealed: state.aiRevealed,
        ai: connect?.view.value ?? null,
        aiConnected: connect?.everConnected.value ?? false,
        account: accountView.value,
        desktop: desktop?.view.value ?? null,
        hasTelemetry: (telemetry?.step ?? null) !== null,
        message: state.message ?? (desktop?.view.value.message === null || desktop === null ? null : {kind: "desktop", message: desktop.view.value.message}),
        busy: state.committing,
    }));

    /** 写一项：在途值先显示；写完（不论成败）丢掉在途值，配置服务的值就是结果。 */
    const write = async (change: Exclude<OnboardingChange, {key: DesktopOption}>): Promise<void> => {
        state.pending[change.key] = change.value;
        state.message = null;
        let message: OnboardingMessage | null = null;
        try {
            if (change.key === "defaultMode" || change.key === "aiAssist") {
                const result = change.key === "defaultMode"
                    ? await settings.update(onboardingSettings.defaultMode, change.value as DefaultMode, {layer: "user"})
                    : await settings.update(onboardingSettings.aiAssist, change.value as AiAssist, {layer: "user"});
                if (!result.ok) {
                    message = result.code === "unknown-outcome"
                        ? {kind: "unknown-outcome", item: change.key}
                        : {kind: "not-saved", item: change.key, cause: result.code === "unavailable" || result.code === "write-failed" ? result.code : null};
                    options.report("onboarding.write-failed", `Writing ${change.key} failed: ${result.code}`, {detail: result.detail});
                }
            } else {
                const command = change.key === "theme" ? SWITCH_THEME : change.key === "appearance" ? SWITCH_APPEARANCE : SWITCH_LOCALE;
                const result = await options.commands.execute(command, {[change.key]: change.value});
                if (!result.ok) {
                    // 命令的失败码只分得出连不上；写入失败、结果未知都并成 execution-error，不另说原因。
                    message = {kind: "not-saved", item: change.key, cause: result.code === "unavailable" ? "unavailable" : null};
                    options.report("onboarding.write-failed", `Switching ${change.key} failed: ${result.code}`, {reason: result.reason});
                }
            }
        } finally {
            // 只在没有更新的点选覆盖时清：快速连点两张卡片，后一次的在途值不该被前一次的结果抹掉。
            if (state.pending[change.key] === change.value) delete state.pending[change.key];
            if (message !== null) state.message = message;
        }
    };

    const keyOf = (step: number): OnboardingStepKey => steps[step - 1]!;
    const advance = (): void => {
        if (state.step >= steps.length) return;
        state.step += 1;
        state.message = null;
        if (keyOf(state.step) === "finish") void desktop?.loadPlaces();
    };
    const hide = (): void => {
        state.open = false;
        state.dismissed = true;
        state.message = null;
        settleClosed();
    };
    const closeNow = (): void => {
        hide();
        void store.actions.remember(new Date(options.now()).toISOString()).then((result) => {
            // 别的窗口先写了也算成功：commit 遇到冲突会在新快照上重放，结果仍是 saved。
            if (result !== "failed" && result !== "unknown") return;
            const save = store.state.seen.save;
            options.report("onboarding.record-failed", `Writing the onboarding record ended ${result}; the guide shows again next time`, {code: "code" in save ? save.code : null});
        });
    };

    /**
     * 收尾步按“开始写作”：先写桌面的终端那一行，再写遥测的告知，都成功才关闭。按下即确认：写入发出后即使立刻按 Esc，写入仍会完成，
     * 这是预期，不撤销。
     */
    const finishNow = async (): Promise<void> => {
        state.committing = true;
        state.message = null;
        let done = false;
        try {
            if (desktop !== null) {
                const written = await desktop.commit();
                if (!written.ok) return;
            }
            const step = telemetry?.step ?? null;
            if (step !== null) {
                const result = await step.commit();
                if (!result.ok) {
                    if (state.open) state.message = {kind: "notice-not-saved", cause: result.cause};
                    return;
                }
                state.passedTelemetry = true;
            }
            done = true;
        } finally {
            state.committing = false;
            if (state.settleAfterCommit) {
                state.settleAfterCommit = false;
                settleClosed();
            }
        }
        if (done && state.open) closeNow();
    };

    return {
        view,
        show() {
            if (state.open) return;
            open(false);
        },
        next() {
            if (state.committing) return;
            // 没登录就往下走等于“先不登录”：记下，之后不再用登录来打扰（正在等授权的不动，授权完成时状态自己会变）。
            const phase = accountView.value.phase;
            if (keyOf(state.step) === "account" && account !== null && (phase === "signed-out" || phase === "expired")) void account.skip(true);
            if (keyOf(state.step) === "finish") {
                void finishNow();
                return;
            }
            advance();
        },
        back() {
            if (state.step <= 1 || state.committing) return;
            state.step -= 1;
            state.message = null;
        },
        resume() {
            if (state.open) return;
            const step = state.step;
            open(false);
            state.step = step;
            if (keyOf(step) === "finish") void desktop?.loadPlaces();
        },
        close() {
            if (!state.open) return;
            closeNow();
        },
        postpone() {
            if (!state.open) return false;
            hide();
            return seen.value.base?.status === "missing";
        },
        finish() {
            if (state.open && !state.committing) void finishNow();
        },
        change(change) {
            if (change.key === "desktopShortcut" || change.key === "terminalCommand" || change.key === "openAtLogin" || change.key === "tray") {
                desktop?.change(change.key, change.value);
                return;
            }
            void write(change as Exclude<OnboardingChange, {key: DesktopOption}>);
        },
        revealAi() {
            state.aiRevealed = true;
        },
        openPlace(place) {
            desktop?.openPlace(place);
        },
        dispose() {
            stopOpen();
            stopSeen();
        },
    };
}
