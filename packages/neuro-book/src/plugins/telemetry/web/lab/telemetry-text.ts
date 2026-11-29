/**
 * 遥测夹具的翻译端口：Lab 窗口的端口不登记 `nbook.telemetry` 的目录，所以夹具另建一个宿主引擎、登记它（连同设置行用的
 * `nbook.settings`），只注入给场景里的零件（做法同 `desktop/web/lab/desktop-text.ts`）。场景 id 是 `english` 或以 `-english` 结尾的
 * 用英文界面，其余用中文。
 */

import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {telemetryCatalogs} from "nbook/plugins/telemetry/web/text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";

export const sceneLocale = (scene: string): DisplayLocale => (/(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN");

/** 给一个接 `scene` 与 `input` 的夹具组件套上遥测与设置的翻译端口。 */
export function withTelemetryText(fixture: Component): Component {
    return defineComponent({
        name: "TelemetryTextFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const engine = createHostTextEngine({locale: sceneLocale(props.scene)});
            engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
            engine.register("nbook.telemetry", telemetryCatalogs.catalogs, telemetryCatalogs.source);
            provideHostText(engine.port);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
