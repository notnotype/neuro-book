/** 书籍信息窗口“故事时间”的夹具：配置服务是产品里那一份，各层在内存里；场景名里带 `words`、`calendar` 的从那个二级页开始。 */

import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component} from "vue";

import BookTimePage from "nbook/plugins/canon/web/components/settings/BookTimePage.vue";
import {useBookPageFrame} from "nbook/plugins/projects/web/lab/book-page-fixture";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingDefinition} from "nbook/shared/settings";

import {canonSettings} from "../../shared/settings";
import {provideCanonText} from "./canon-text";

export function bookTimeFixture(values: Readonly<Record<string, Record<string, unknown>>>): Component {
    return defineComponent({
        name: "BookTimeFixture",
        props: {scene: {type: String, required: true}},
        setup(props) {
            provideCanonText(props.scene);
            const english = props.scene.endsWith("english");
            const title = english ? "Fog Harbour" : "雾港";
            const scene = createSettingsPageScene({
                plugin: "nbook.canon", settings: Object.values(canonSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
                layer: "project", project: {values: values[props.scene] ?? {}}, projectTitle: title, locale: english ? "en-US" : "zh-CN",
            });
            onBeforeUnmount(() => scene.host.dispose());
            const sub = props.scene.startsWith("words") ? "words" : props.scene.startsWith("calendar") ? "calendar" : null;
            const {host, frame} = useBookPageFrame({title, sub});
            return () => frame(() => h(BookTimePage, {host, settings: scene.settings, world: null}));
        },
    });
}
