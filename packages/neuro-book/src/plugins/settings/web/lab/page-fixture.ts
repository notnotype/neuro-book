/**
 * 设置页的 Lab 夹具：`context` 与配置服务由 `page-scene.ts` 给，各场景只写两层里有什么、正在看哪个范围；别的属性照场景输入。
 * 外框的容器声明同设置窗口的内容栏，页面里的容器查询照样生效；宽度由画布定。
 */

import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component, PropType} from "vue";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {PluginCatalogs} from "nbook/shared/convention-keys";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {settingsCatalogs} from "../text";
import {createSettingsPageScene} from "./page-scene";
import type {SettingsPageSceneOptions} from "./page-scene";

/** 登记场景时的组件类型：去掉夹具补上的两样，场景只写其余的数据属性。 */
export type SettingsPageSubject<C> = C extends abstract new (...args: never[]) => {$props: infer P}
    ? abstract new () => {$props: Omit<P, "context" | "settings">; $slots: Record<never, never>}
    : never;

export type SettingsPageLayers = Pick<SettingsPageSceneOptions, "layer" | "user" | "project" | "projectTitle">;

export interface SettingsPageFixtureOptions {
    readonly plugin: string;
    readonly catalogs: PluginCatalogs;
    readonly settings: ReadonlyArray<SettingDefinition<unknown>>;
    /** 场景 → 各层的内容；没写的是两层都空、看着所有作品。 */
    readonly layers?: Readonly<Record<string, SettingsPageLayers>>;
    /** 记进事件列表的事件，写成监听键（`onOpen`）。 */
    readonly events?: readonly string[];
}

export function createSettingsPageFixture(page: Component, options: SettingsPageFixtureOptions): Component {
    return defineComponent({
        name: "SettingsPageFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const record = useLabEventSink();
            const locale = /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN";
            const engine = createHostTextEngine({locale});
            engine.register(options.plugin, options.catalogs.catalogs, options.catalogs.source);
            if (options.plugin !== "nbook.settings") engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
            provideHostText(engine.port);
            const {host, context, settings} = createSettingsPageScene({
                plugin: options.plugin,
                settings: options.settings,
                locale,
                ...options.layers?.[props.scene],
                onWriteFailure: (subject, failure) => record("reportWriteFailure", {subject, ...failure}),
            });
            onBeforeUnmount(() => host.dispose());
            const listeners = Object.fromEntries((options.events ?? []).map((key) => [key, (value: unknown) => record(key, value)]));
            return () => h("div", {style: {width: "100%", containerType: "inline-size"}}, [
                h(page, {...props.input?.props, ...listeners, context, settings, "data-lab-subject": ""}),
            ]);
        },
    });
}
