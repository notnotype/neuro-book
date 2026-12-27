/**
 * `nbook.search` 夹具的翻译端口：为 Component Lab 场景注入登记了 `nbook.search` 目录的宿主引擎端口。
 * 场景 id 为 `english` 或以 `-english` 结尾时切换为英文界面。
 */

import type {TextPort} from "@notnotype/nb-ui/text-port";
import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import {searchCatalogs} from "nbook/plugins/search/web/text";
import type {DisplayLocale} from "nbook/shared/localized-text";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

const sceneLocale = (scene: string): DisplayLocale => (/(?:^|-)english$/u.test(scene) ? "en-US" : "zh-CN");

export function provideSearchText(scene: string): TextPort {
    const engine = createHostTextEngine({locale: sceneLocale(scene)});
    engine.register("nbook.search", searchCatalogs.catalogs, searchCatalogs.source);
    provideHostText(engine.port);
    return engine.port;
}

export function withSearchText(fixture: Component): Component {
    return defineComponent({
        name: "SearchTextFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            provideSearchText(props.scene);
            return () => h(fixture, {scene: props.scene, input: props.input});
        },
    });
}
