/** 书籍信息窗口“单独设置”的夹具：窗口模型与配置服务是产品里那一份，各层在内存里。 */

import {defineComponent, h, onBeforeUnmount} from "vue";
import type {Component} from "vue";
import {Type} from "typebox";

import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import {useBookPageFrame} from "nbook/plugins/projects/web/lab/book-page-fixture";
import BookSettingsPage from "nbook/plugins/settings/web/components/BookSettingsPage.vue";
import {defineSettings} from "nbook/shared/settings";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideHostText} from "nbook/web/host/host-text";

import {createBookSettings} from "../book-settings";
import {createSettingsHost} from "./settings-host";

const SECTION = "lab.reading.section";
const {settings: SAMPLE} = defineSettings("lab.reading", {
    size: {schema: Type.Integer({minimum: 10, maximum: 40}), default: 16, title: {"zh-CN": "正文字号", "en-US": "Text size"}, layers: ["user", "project"], section: SECTION},
    indent: {schema: Type.Boolean(), default: true, title: {"zh-CN": "段首空两格", "en-US": "Indent paragraphs"}, layers: ["user", "project"], section: SECTION},
    wrap: {schema: Type.Boolean(), default: true, title: {"zh-CN": "超出时折行", "en-US": "Wrap long lines"}, layers: ["user", "project"], section: SECTION},
});

export const bookSettingsFixture: Component = defineComponent({
    name: "BookSettingsFixture",
    props: {scene: {type: String, required: true}},
    setup(props) {
        const record = useLabEventSink();
        const english = props.scene.endsWith("english");
        const title = english ? "Fog Harbour" : "雾港";
        const lab = createSettingsHost({
            settings: Object.values(SAMPLE).map((definition) => ({plugin: "lab.reading", definition: definition as unknown as SettingDefinition<unknown>})),
            sections: [{id: SECTION, plugin: "lab.reading", kind: "list", declaration: {title: {"zh-CN": "正文", "en-US": "Text"}, icon: "i-lucide-type", category: "app"}}],
            project: props.scene === "broken" ? {invalid: "第 3 行多了一个逗号"} : {values: props.scene === "follow" ? {} : {[SAMPLE.size.key]: 20, [SAMPLE.indent.key]: false}},
            projectTitle: title,
            locale: english ? "en-US" : "zh-CN",
            notify: (input) => record("notify", input),
            report: () => undefined,
        });
        onBeforeUnmount(() => lab.dispose());
        provideHostText(lab.text);
        const model = createBookSettings({window: lab.window, source: lab.source, settings: lab.service("nbook.settings")});
        const {host, frame} = useBookPageFrame({title, sub: props.scene === "category" ? SECTION : null});
        return () => frame(() => h(BookSettingsPage, {host, model, openApp: () => record("openApp", null), openFile: () => record("openFile", null)}));
    },
});
