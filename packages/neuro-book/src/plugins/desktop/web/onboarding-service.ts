/**
 * 引导收尾步里的桌面几行（docs/specs/onboarding/first-run.md“收尾”，docs/specs/runtime/desktop-shell.md 输出 34）：显示什么、各项的在途值、
 * 写用户层配置、打开两处位置。组件在 `nbook.onboarding`，只画 `view` 并把动作交回来。
 *
 * 点了先按所选显示（在途值），写完以配置服务为准；失败时在途值丢掉、控件回到配置服务的值，状态行说明原因。“在终端里使用 nbook”那一行不同：
 * 它的初值在首次启动时是开（只有走过引导的新装用户才改 PATH），点了只记下显示的值，按“开始写作”时才写（`commit`）；跳过引导的保持缺省关。
 */

import {computed, reactive, ref} from "vue";

import type {SettingsService} from "nbook/shared/settings";
import type {InstallFacts} from "nbook/shared/desktop-bridge";
import type {WindowDesktop} from "nbook/shared/host";

import {desktopSettings} from "../shared/contracts";
import type {DesktopMessage, DesktopOnboarding, DesktopOnboardingView, DesktopOption, RevealOutcome} from "../shared/contracts";

export interface DesktopOnboardingOptions {
    readonly settings: SettingsService;
    readonly desktop: WindowDesktop;
    readonly library: () => Promise<string | null>;
    readonly revealLibrary: () => Promise<RevealOutcome>;
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/** 出现哪几行，按这个顺序（输出 34）。 */
function shownOptionsOf(facts: InstallFacts | null): ReadonlyArray<DesktopOption> {
    if (facts?.installed !== true || !facts.defaultStateRoot) return ["tray"];
    return facts.terminalCommand ? ["desktopShortcut", "terminalCommand", "openAtLogin", "tray"] : ["desktopShortcut", "openAtLogin", "tray"];
}

export interface DesktopOnboardingHandle extends DesktopOnboarding {
    dispose(): void;
}

/** 浏览器里的占位：引导看到 `available: false` 就不用它的任何东西。 */
export function inertDesktopOnboarding(): DesktopOnboardingHandle {
    const view = ref<DesktopOnboardingView>({options: {desktopShortcut: false, terminalCommand: false, openAtLogin: false, tray: false}, shownOptions: [], places: {stateRoot: null, library: null}, libraryMissing: false, message: null});
    return {available: false, view, begin: () => undefined, loadPlaces: async () => undefined, change: () => undefined, commit: async () => ({ok: true}), openPlace: () => undefined, dispose: () => undefined};
}

export function createDesktopOnboarding(options: DesktopOnboardingOptions): DesktopOnboardingHandle {
    const {settings, desktop} = options;
    const state = reactive({
        pending: {} as Partial<Record<DesktopOption, boolean>>,
        /**
         * “在终端里使用 nbook”那一行显示配置里的值，而不是初值开：写入成功过，或这次打开不是首次启动（命令重开）。写失败不算：
         * 失败后用户点的值还留在 `pending` 里，显示与重试写入的都是它。
         */
        terminalCommitted: false,
        message: null as DesktopMessage | null,
        facts: desktop.facts() as InstallFacts | null,
        library: null as string | null,
        libraryMissing: false,
    });
    const stopFacts = desktop.onFacts((facts) => {
        state.facts = facts;
    });

    const terminalValue = (): boolean => state.pending.terminalCommand ?? (state.terminalCommitted ? settings.get(desktopSettings.terminalCommand) : true);
    const view = computed(() => ({
        options: {
            desktopShortcut: state.pending.desktopShortcut ?? settings.get(desktopSettings.desktopShortcut),
            terminalCommand: terminalValue(),
            openAtLogin: state.pending.openAtLogin ?? settings.get(desktopSettings.openAtLogin),
            tray: state.pending.tray ?? settings.get(desktopSettings.closeLastWindow) === "tray",
        },
        shownOptions: shownOptionsOf(state.facts),
        places: {stateRoot: state.facts?.stateRoot ?? null, library: state.library},
        libraryMissing: state.libraryMissing,
        message: state.message,
    }));

    const failure = (item: DesktopOption, result: {readonly code: string; readonly detail?: string}): DesktopMessage => {
        options.report("desktop.onboarding.write-failed", `Writing ${item} failed: ${result.code}`, {detail: result.detail});
        return result.code === "unknown-outcome"
            ? {kind: "unknown-outcome", item}
            : {kind: "not-saved", item, cause: result.code === "unavailable" || result.code === "write-failed" ? result.code : null};
    };

    const write = async (key: Exclude<DesktopOption, "terminalCommand">, value: boolean): Promise<void> => {
        state.pending[key] = value;
        state.message = null;
        let message: DesktopMessage | null = null;
        try {
            const result = key === "tray"
                ? await settings.update(desktopSettings.closeLastWindow, value ? "tray" : "quit", {layer: "user"})
                : await settings.update(key === "desktopShortcut" ? desktopSettings.desktopShortcut : desktopSettings.openAtLogin, value, {layer: "user"});
            if (!result.ok) message = failure(key, result);
        } finally {
            // 只在没有更新的点选覆盖时清：快速连点两次，后一次的在途值不该被前一次的结果抹掉。
            if (state.pending[key] === value) delete state.pending[key];
            if (message !== null) state.message = message;
        }
    };

    return {
        available: true,
        view,
        begin(firstLaunch) {
            // 上一次打开时点过又没写的选择不带到这一次。
            state.pending = {};
            state.terminalCommitted = !firstLaunch;
            state.message = null;
        },
        async loadPlaces() {
            const path = await options.library();
            if (path !== null) state.library = path;
        },
        change(key, value) {
            if (key === "terminalCommand") {
                state.pending.terminalCommand = value;
                state.message = null;
                return;
            }
            void write(key, value);
        },
        async commit() {
            // 这一行不出现时（便携版、非 Windows）不写：它的缺省是关，写下“开”会替用户改 PATH。
            if (!shownOptionsOf(state.facts).includes("terminalCommand")) return {ok: true};
            state.message = null;
            const result = await settings.update(desktopSettings.terminalCommand, terminalValue(), {layer: "user"});
            if (result.ok) {
                delete state.pending.terminalCommand;
                state.terminalCommitted = true;
                return {ok: true};
            }
            state.message = failure("terminalCommand", result);
            return {ok: false};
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
        dispose: stopFacts,
    };
}
