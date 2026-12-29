/**
 * `nbook.models` 的第二个浏览器入口：每个窗口提供一份接上模型面板（窗口服务 `connectPanelKey`，docs/specs/models/connect.md）。
 * 启动就激活但不读任何东西：面板第一次挂上时才读模板表；组件在 `load()` 里动态导入，入口本身不碰 DOM。
 */

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {computed, defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch} from "vue";
import type {Component} from "vue";

import {clockKey} from "nbook/shared/host";

import {commandServiceKey} from "nbook/plugins/commands/shared/contracts";
import {OPEN_SETTINGS_COMMAND} from "nbook/plugins/settings/shared/contracts";

import {connectPanelKey, modelsSettingsContract, PROVIDERS_SECTION} from "../shared/contracts";
import type {ConnectPanelService, SnapshotProvider} from "../shared/contracts";
import {createConnectPanel} from "./connect/panel-state";
import type {ConnectPanelState} from "./connect/panel-state";

type ModelsRemote = RemoteClient<typeof modelsSettingsContract>;

/** 把这个窗口的面板状态、“去设置”与“ChatGPT 账号登录”绑进组件：宿主只挂组件、听 `leave`，不经手状态。 */
export function boundPanel(
    component: Component,
    panel: ConnectPanelState,
    remote: ModelsRemote,
    openSettings: ((focus?: string) => void) | undefined,
): Component {
    return defineComponent({
        name: "ConnectPanelHost",
        inheritAttrs: false,
        setup(_props, {attrs}) {
            const providers = shallowRef<readonly SnapshotProvider[]>([]);
            let release: (() => void) | null = null;
            let unmounted = false;
            let signingIn = false;
            let receivedPush = false;
            let subscribed = false;
            let resolveInitial!: () => void;
            const initialReady = new Promise<void>((resolve) => {
                resolveInitial = resolve;
            });

            function untilProviders(ready: (list: readonly SnapshotProvider[]) => boolean): Promise<void> {
                if (ready(providers.value)) return Promise.resolve();
                return new Promise<void>((resolve) => {
                    const stop = watch(providers, (list) => {
                        if (!ready(list)) return;
                        stop();
                        resolve();
                    });
                });
            }

            onMounted(() => {
                void (async () => {
                    try {
                        const sub = await remote.events.changed.subscribe({}, (snapshot) => {
                            if (unmounted) return;
                            receivedPush = true;
                            providers.value = snapshot.providers;
                            resolveInitial();
                        });
                        if (sub.ok) {
                            if (unmounted) sub.value.release();
                            else {
                                subscribed = true;
                                release = () => sub.value.release();
                            }
                        }
                        const current = await remote.snapshot({});
                        if (current.ok && !unmounted && !receivedPush) {
                            providers.value = current.value.providers;
                        }
                    } finally {
                        resolveInitial();
                    }
                })();
            });
            onBeforeUnmount(() => {
                unmounted = true;
                release?.();
                release = null;
                resolveInitial();
                providers.value = [...providers.value];
            });

            const chatgpt = computed(() => (
                openSettings !== undefined && panel.view.value.templates.some((template) => template.id === "chatgpt" && template.addable)
                    ? {added: providers.value.some((provider) => provider.key.kind === "login")}
                    : null
            ));

            async function signInChatgpt(): Promise<void> {
                if (openSettings === undefined || signingIn) return;
                signingIn = true;
                try {
                    await initialReady;
                    if (unmounted) return;
                    let id = providers.value.find((provider) => provider.key.kind === "login")?.id;
                    if (id === undefined) {
                        const result = await remote.addProvider({template: "chatgpt"});
                        if (unmounted) return;
                        if (!result.ok) {
                            openSettings("add");
                            return;
                        }
                        id = result.value.id;
                        if (subscribed) {
                            const added = id;
                            await untilProviders((list) => unmounted || list.some((provider) => provider.id === added));
                            if (unmounted) return;
                        }
                    }
                    openSettings(id);
                } finally {
                    signingIn = false;
                }
            }

            return () => h(component, {
                ...attrs,
                panel,
                chatgpt: chatgpt.value,
                openSettings: openSettings === undefined ? undefined : () => openSettings(),
                onSignIn: () => void signInChatgpt(),
            });
        },
    });
}

export const connectEntry = defineEntry({
    id: "connect",
    location: "browser",
    activationEvents: ["onStartup"],
    dependencies: [{key: clockKey}, {key: commandServiceKey, required: false}],
    provides: [connectPanelKey],
    activate: (context) => {
        const remote = context.remote.use(modelsSettingsContract);
        const panel = createConnectPanel({remote, clock: context.services.require(clockKey)});
        context.onStop(() => panel.dispose());
        /** 面板第一次挂上时取命令服务；没装命令插件时不给“去设置里配”与“ChatGPT 账号”。 */
        const settingsOpener = async (): Promise<((focus?: string) => void) | undefined> => {
            const commands = await context.services.resolve(commandServiceKey);
            if (commands.status !== "resolved") return undefined;
            return (focus?: string) => void commands.instance.execute(OPEN_SETTINGS_COMMAND, {
                section: PROVIDERS_SECTION,
                ...(focus === undefined ? {} : {focus}),
                layer: "user",
            });
        };
        let loaded: Promise<Component> | null = null;
        const service: ConnectPanelService = {
            load: () => (loaded ??= Promise.all([import("./components/connect/ConnectPanel.vue"), settingsOpener()]).then(([module, openSettings]) => boundPanel(module.default, panel, remote, openSettings))),
            reset: () => panel.reset(),
        };
        return {services: [provideService(connectPanelKey, service)]};
    },
});
