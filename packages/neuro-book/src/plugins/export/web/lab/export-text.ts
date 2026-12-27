/**
 * `nbook.export` 夹具的翻译端口：为 Component Lab 场景注入登记了 `nbook.export` 目录的宿主引擎端口。
 * 场景 id 为 `english` 或以 `-english` 结尾时切换为英文界面。
 */

import type {TextPort} from "@notnotype/nb-ui/text-port";
import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {exportCatalogs} from "nbook/plugins/export/web/text";
import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

const sceneLocale = (scene: string): DisplayLocale => (/(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN");

export function provideExportText(scene: string): TextPort {
    const engine = createHostTextEngine({locale: sceneLocale(scene)});
    engine.register("nbook.export", exportCatalogs.catalogs, exportCatalogs.source);
    provideHostText(engine.port);
    return engine.port;
}

export function withExportText(fixture: Component): Component {
    return defineComponent({
        name: "ExportTextFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            provideExportText(props.scene);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
