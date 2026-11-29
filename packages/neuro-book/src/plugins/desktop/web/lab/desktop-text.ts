/**
 * 桌面插件夹具的翻译端口：Lab 窗口的端口不登记 `nbook.desktop` 的目录，所以夹具另建一个宿主引擎、登记它，只注入给场景里的
 * 零件（做法同 `projects/web/lab/projects-text.ts`）。向导“发送哪些数据”那一步的内容是 `nbook.telemetry` 的零件，它的目录也登记在这里。
 * 场景 id 是 `english` 或以 `-english` 结尾的用英文界面，其余用中文。
 */

import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {telemetryCatalogs} from "nbook/plugins/telemetry/web/text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";

const sceneLocale = (scene: string): DisplayLocale => (/(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN");

/** 给一个接 `scene` 与 `input` 的夹具组件套上本插件的翻译端口。 */
export function withDesktopText(fixture: Component): Component {
    return defineComponent({
        name: "DesktopTextFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const engine = createHostTextEngine({locale: sceneLocale(props.scene)});
            engine.register("nbook.desktop", desktopCatalogs.catalogs, desktopCatalogs.source);
            engine.register("nbook.telemetry", telemetryCatalogs.catalogs, telemetryCatalogs.source);
            provideHostText(engine.port);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
