/** `nbook.history` 的 Lab 场景（docs/specs/workspace/history.md 输出 17–21）。场景 id 以 `english` 结尾的用英文界面。 */

import {defineComponent, h} from "vue";
import type {Component, PropType} from "vue";

import {createSubjectFixture, defineLabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {LabFixture, LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type VersionText from "../components/VersionText.vue";
import type VersionWindow from "../components/VersionWindow.vue";
import {historyCatalogs} from "../text";

/** Lab 窗口的端口不登记本插件的目录，夹具自带一份（做法同 `feedback/web/lab/feedback-text.ts`）。 */
const withText = (fixture: Component): Component => defineComponent({
    name: "HistoryTextFixture",
    props: {scene: {type: String, required: true}, input: {type: Object as PropType<LabSceneInput>, default: undefined}},
    setup(props) {
        const engine = createHostTextEngine({locale: /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN"});
        engine.register("nbook.history", historyCatalogs.catalogs, historyCatalogs.source);
        provideHostText(engine.port);
        return () => h(fixture, {scene: props.scene, input: props.input});
    },
});

const THEN = "---\ntitle: 雨夜\n---\n\n雨是从傍晚开始下的。\n\n她数了口袋里的零钱，又看了看那张票根。\n\n“你迟到了。”门廊里的人说。\n\n有人咳了一声。\n";
const NOW = "---\ntitle: 雨夜\n---\n\n雨是从傍晚开始下的。\n\n她数了一遍口袋里的零钱，又把那张皱巴巴的票根翻过来看。\n\n“你迟到了。”门廊里的人说。\n";

export const fixtures: LabFixture[] = [
    defineLabFixture<typeof VersionWindow>({
        component: "VersionWindow",
        scenes: [
            {id: "default", label: "几天的版本，停在上一版（AI 改动）；控件让恢复失败", input: {}},
            {id: "empty", label: "还没有版本", input: {}},
            {id: "failed", label: "没能读取，点“重试”", input: {}},
            {id: "elsewhere", label: "这本书在另一个窗口里也开着", input: {}},
            {id: "english", label: "英文界面", input: {}},
        ],
        load: async () => withText((await import("./VersionWindowFixture.vue")).default),
    }),
    defineLabFixture<typeof VersionText>({
        component: "VersionText",
        scenes: [
            {id: "compare", label: "与现在对照：改了一段、删了一段、没变的段", input: {props: {version: THEN, now: NOW, mode: "compare"}}},
            {id: "same", label: "与现在一样", input: {props: {version: NOW, now: NOW, mode: "compare"}}},
            {id: "read", label: "只看这一版", input: {props: {version: THEN, now: NOW, mode: "read"}}},
            {id: "english", label: "英文界面", input: {props: {version: "It rained.\n\nShe counted the change.\n", now: "It rained.\n\nShe counted the change twice.\n", mode: "compare"}}},
        ],
        load: async () => withText(createSubjectFixture((await import("../components/VersionText.vue")).default)),
    }),
];
