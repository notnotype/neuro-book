/**
 * 扫榜采风插件 Component Lab 场景翻译端口：
 * 场景 ID 为 `english` 或以 `-english` 结尾时自动切换至英文界面，其余使用中文源目录。
 */

import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import type {LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {RADAR_TEXT_NAMESPACE} from "../../shared/text";
import {radarCatalogs} from "../text";

export const radarSceneLocale = (scene: string): DisplayLocale =>
    /(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN";

export function withRadarText(fixture: Component): Component {
    return defineComponent({
        name: "RadarTextFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const engine = createHostTextEngine({locale: radarSceneLocale(props.scene)});
            engine.register(RADAR_TEXT_NAMESPACE, radarCatalogs.catalogs, radarCatalogs.source);
            provideHostText(engine.port);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
