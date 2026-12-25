/**
 * `nbook.onboarding` 的浏览器入口（docs/specs/onboarding/first-run.md）：贡献页面浮层（挂引导）、命令“打开新手引导”与帮助菜单项，
 * 并接收账号插件交来的登录面板（`onboarding.account-step`）。
 *
 * 伙伴都是可选依赖：账号窗口服务、模型设置、桌面收尾服务、遥测窗口服务解析不到时，对应的那块内容不出现，其余照常。
 * 激活时先等遥测答复要不要“发送哪些数据”那一步：引导打开之前步数就定了，不在打开后变。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {Type} from "typebox";
import {computed, defineComponent, h, ref, watch} from "vue";

import {accountWindowKey} from "nbook/plugins/account/shared/contracts";
import {commandServiceKey, COMMANDS_POINT, menuImplementations} from "nbook/plugins/commands/shared/contracts";
import type {WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import {desktopOnboardingKey} from "nbook/plugins/desktop/shared/contracts";
import {modelsSettingsContract} from "nbook/plugins/models/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {telemetryWindowKey} from "nbook/plugins/telemetry/shared/contracts";
import {notificationsKey, WORKBENCH_OVERLAYS_POINT, WORKBENCH_THEMES_POINT, WORKBENCH_TITLEBAR_MENU_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationHandle, ThemeDeclaration, TitlebarMenuItemDeclaration} from "nbook/plugins/workbench/shared/contracts";
import type {WorkbenchOverlayImplementation} from "nbook/plugins/workbench/web/contracts";
import {createComponentSlot} from "nbook/web/component-slot";
import {clockKey} from "nbook/shared/host";
import {HOST_LOCALES} from "nbook/shared/host-locales";
import {windowTextPort} from "nbook/shared/window-text";
import {windowTextKey} from "nbook/shared/window-text-key";

import {descriptor} from "../plugin";
import {accountStepPoint, ONBOARDING_ACCOUNT_POINT} from "../shared/account-step";
import {ONBOARDING_COMMAND, onboardingRemoteContract} from "../shared/contracts";
import {onboardingText} from "../shared/text";
import {createConnectAi} from "./connect-ai";
import {createOnboarding, onboardingMessageText, onboardingStore} from "./onboarding";
import {newWorkSettingsEntry} from "./settings-entry";
import {THEME_THUMBNAILS} from "./theme-thumbnails";

const OVERLAY = "nbook.onboarding.wizard";
const MENU_ITEMS: ReadonlyArray<{readonly id: string; readonly declaration: TitlebarMenuItemDeclaration}> = [
    // 帮助组：欢迎 1、文档 2、反馈 3，引导排在最后。
    {id: "nbook.onboarding.menu.open", declaration: {group: "help", section: "1_help", order: 4, command: ONBOARDING_COMMAND}},
];
const COMMAND_DECLARATION: WrittenCommandDeclaration = {
    category: onboardingText("commands.nbook.help.onboarding.category"),
    description: "Open the first-run guide: appearance and language, sign-in, writing preferences, connecting an AI, and finishing.",
    args: Type.Object({}, {additionalProperties: false}),
    effect: "read",
    // Agent 不该在用户面前弹出模态引导。
    expose: {agent: "never"},
};

export const onboardingBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    contributionPoints: [accountStepPoint],
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        activationEvents: ["onStartup"],
        receives: [ONBOARDING_ACCOUNT_POINT],
        dependencies: [
            {key: diagnosticsKey}, {key: settingsKey}, {key: commandServiceKey}, {key: storageKey}, {key: clockKey},
            {key: windowTextKey, required: false}, {key: accountWindowKey, required: false}, {key: desktopOnboardingKey, required: false}, {key: telemetryWindowKey, required: false}, {key: notificationsKey, required: false},
        ],
        contributions: [
            {capability: COMMANDS_POINT, id: ONBOARDING_COMMAND, declaration: COMMAND_DECLARATION},
            ...MENU_ITEMS.map(({id, declaration}) => ({capability: WORKBENCH_TITLEBAR_MENU_POINT, id, declaration})),
            {capability: WORKBENCH_OVERLAYS_POINT, id: OVERLAY, declaration: {}},
        ],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const settings = context.services.require(settingsKey);
            const clock = context.services.require(clockKey);
            const report = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
            };
            const text = await windowTextPort(context.services, () => displayLocale(settings));
            const [accountResolved, desktopResolved, telemetryResolved, notificationsResolved, config] = await Promise.all([
                context.services.resolve(accountWindowKey, {signal: context.signal}),
                context.services.resolve(desktopOnboardingKey, {signal: context.signal}),
                context.services.resolve(telemetryWindowKey, {signal: context.signal}),
                context.services.resolve(notificationsKey, {signal: context.signal}),
                context.remote.use(onboardingRemoteContract).config({}),
            ]);
            const account = accountResolved.status === "resolved" ? accountResolved.instance : null;
            const desktop = desktopResolved.status === "resolved" && desktopResolved.instance.available ? desktopResolved.instance : null;
            const telemetryService = telemetryResolved.status === "resolved" ? telemetryResolved.instance : null;
            const telemetryStep = telemetryService === null ? null : await telemetryService.wizardStep();
            // 读不到服务端开关时按“自动弹出”处理：宁可多出一次引导，也不让新用户看不到它。
            const auto = config.ok ? config.value.auto : true;
            if (!config.ok) report("onboarding.config-failed", `Reading the onboarding switch failed: ${config.code}`);

            const slot = createComponentSlot(ONBOARDING_ACCOUNT_POINT, (event, message) => report(event, message));
            const connect = createConnectAi({remote: context.remote.use(modelsSettingsContract), clock, report});
            const store = onboardingStore.create(context, {storage: context.services.require(storageKey), diagnostics});

            // 跟随系统时缩略图取哪张：看系统的明暗偏好，变了跟着换。这个文件也在后端的类型检查范围里（没有 DOM 类型），所以只按用到的成员取 `matchMedia`。
            type Media = {readonly matches: boolean; addEventListener(type: "change", listener: (event: {readonly matches: boolean}) => void): void; removeEventListener(type: "change", listener: (event: {readonly matches: boolean}) => void): void};
            const media = (globalThis as {matchMedia?: (query: string) => Media}).matchMedia?.("(prefers-color-scheme: dark)");
            const systemDark = ref(media?.matches ?? false);
            const onMedia = (event: {readonly matches: boolean}): void => {
                systemDark.value = event.matches;
            };
            media?.addEventListener("change", onMedia);

            // 主题：带缩略图的内置主题按缩略图表的顺序排前面，插件给的按 id 排在后面；名字随界面语言换。用户自建的主题不走贡献点，不列。
            const builtinOrder = Object.keys(THEME_THUMBNAILS);
            const rank = (id: string): number => {
                const index = builtinOrder.indexOf(id);
                return index === -1 ? builtinOrder.length : index;
            };
            const themes = computed(() => context.declarations.list<ThemeDeclaration>(WORKBENCH_THEMES_POINT)
                .map((entry) => ({id: entry.id, name: text.t(entry.declaration.title), thumbnails: THEME_THUMBNAILS[entry.id] ?? null}))
                .sort((a, b) => rank(a.id) - rank(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));

            const onboarding = createOnboarding({
                settings,
                commands: context.services.require(commandServiceKey),
                store,
                themes,
                locales: HOST_LOCALES.map((locale) => ({value: locale.tag, label: locale.name})),
                systemDark,
                auto,
                now: () => clock.now(),
                report,
                account,
                connect,
                desktop,
                ...(telemetryService === null ? {} : {telemetry: {step: telemetryStep, noticeSettled: (outcome) => telemetryService.noticeSettled(outcome)}}),
            });
            context.scope.register({
                kind: "onboarding",
                label: `${descriptor.id} guide`,
                value: onboarding,
                release: (value) => {
                    value.dispose();
                    connect.dispose();
                    media?.removeEventListener("change", onMedia);
                },
            });

            // 按 Esc 收起之后留一条通知，点“继续”回到刚才那一步；引导从别处打开了就收回它。
            const notifications = notificationsResolved.status === "resolved" ? notificationsResolved.instance : null;
            let paused: NotificationHandle | null = null;
            const postpone = (): void => {
                if (!onboarding.postpone()) return;
                paused = notifications?.notify({message: onboardingText("postponed.message"), action: {label: onboardingText("postponed.resume"), run: () => onboarding.resume()}}) ?? null;
            };
            context.onStop(watch(() => onboarding.view.value.open, (open) => {
                if (!open) return;
                paused?.dismiss();
                paused = null;
            }));

            const overlay: WorkbenchOverlayImplementation = {
                // `.vue` 只在 load() 里动态导入：插件的合同测试在 bun test 里导入本文件，bun 不能加载 `.vue`。
                load: async () => {
                    slot.want();
                    const [OnboardingWizard, TelemetryStep] = await Promise.all([
                        import("./components/OnboardingWizard.vue").then((module) => module.default),
                        telemetryStep?.load() ?? Promise.resolve(null),
                    ]);
                    return defineComponent({
                        name: "OnboardingOverlay",
                        setup: () => () => {
                            const {message, ...view} = onboarding.view.value;
                            const slots = {
                                ...(TelemetryStep === null ? {} : {telemetry: () => h(TelemetryStep)}),
                                ...(slot.component.value === null ? {} : {account: () => h(slot.component.value!)}),
                            };
                            return h(OnboardingWizard, {
                                view,
                                error: onboardingMessageText(message, (value) => text.t(value)),
                                accountSlot: slot.component.value !== null,
                                onChange: onboarding.change,
                                onOpenPlace: onboarding.openPlace,
                                onNext: onboarding.next,
                                onBack: onboarding.back,
                                onSkip: onboarding.close,
                                onPostpone: postpone,
                                onFinish: onboarding.finish,
                                onRevealAi: onboarding.revealAi,
                                onAiEnter: connect.enter,
                                onAiChoose: connect.choose,
                                onAiLeave: connect.leave,
                                onAiSet: connect.set,
                                onAiConnect: () => void connect.connect(),
                                onAiBindMain: () => void connect.bindMain(),
                            }, slots);
                        },
                    });
                },
            };
            return {
                receivers: {[ONBOARDING_ACCOUNT_POINT]: slot.receiver},
                contributions: {
                    [COMMANDS_POINT]: {[ONBOARDING_COMMAND]: {run: () => {
                        onboarding.show();
                        return {ok: true as const, value: undefined};
                    }}},
                    [WORKBENCH_TITLEBAR_MENU_POINT]: menuImplementations(MENU_ITEMS),
                    [WORKBENCH_OVERLAYS_POINT]: {[OVERLAY]: overlay},
                },
            };
        },
    }), newWorkSettingsEntry],
};
