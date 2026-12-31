/** 书籍信息窗口里“开书契约”的夹具：模型换成内存里的一份，读写都立刻做完；场景 id 以 `english` 结尾的用英文界面。 */

import {computed, defineComponent, h, ref, shallowRef} from "vue";
import type {Component} from "vue";

import {bookOpeningCatalogs} from "nbook/plugins/book-opening/web/text";
import type {Pact, PactModel, PactRefusal, PactState} from "nbook/plugins/book-opening/web/pact";
import {useBookPageFrame} from "nbook/plugins/projects/web/lab/book-page-fixture";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import PactPage from "../components/PactPage.vue";
import PactPreview from "../components/PactPreview.vue";

const WRITTEN: Pact = {
    premise: "退隐的最强魔法少女卸下星辉，变回哥哥，回家照看疏远的妹妹。",
    tone: ["现代都市", "治愈", "克制"],
    hero: "星瑕，蓝星最强的魔法少女，如今装作瘦高的哥哥。最想要星瑾再信自己一次。",
    foe: "对策委员会。先安了莫须有的罪名，又对外装作她仍在职。",
    stakes: "星瑾。那几年一个电话都没打，再走一次就回不来了。",
    rules: [{id: "r1", name: "认知滤镜", text: "维持哥哥的样子，一刻也不能松", cost: "每多撑一会儿，魔力就少一点"}],
};
const BARE: Pact = {premise: "守灯人等一封不会来的信。", tone: [], hero: "", foe: "", stakes: "", rules: []};
const LONG: Pact = {
    premise: WRITTEN.premise.repeat(4), tone: ["现代都市", "治愈", "克制", "慢热", "双主角", "轻喜剧", "超自然日常"], hero: WRITTEN.hero.repeat(5), foe: WRITTEN.foe.repeat(5), stakes: WRITTEN.stakes.repeat(5),
    rules: Array.from({length: 6}, (_, index) => ({id: `r${String(index)}`, name: index === 0 ? "名字很长很长的一条世界规矩" : `规矩 ${String(index + 1)}`, text: WRITTEN.rules[0]!.text.repeat(3), cost: index % 2 === 0 ? WRITTEN.rules[0]!.cost.repeat(3) : ""})),
};
const ENGLISH: Pact = {
    premise: "The strongest magical girl retires, takes back her brother's face and goes home to a sister who stopped calling.", tone: ["Urban", "Healing"], hero: "Xingxia, who wants to be trusted once more", foe: "The Countermeasures Committee", stakes: "",
    rules: [{id: "r1", name: "The perception filter", text: "Holding the brother's shape allows no lapse", cost: "It drains a little mana every minute"}],
};

const STATES: Readonly<Record<string, PactState>> = {
    written: {kind: "ready", pact: WRITTEN}, refused: {kind: "ready", pact: WRITTEN}, bare: {kind: "ready", pact: BARE}, long: {kind: "ready", pact: LONG},
    missing: {kind: "missing"}, failed: {kind: "failed"}, loading: {kind: "loading"}, english: {kind: "ready", pact: ENGLISH}, "missing-english": {kind: "missing"},
};

function memoryPact(scene: string): PactModel {
    const state = shallowRef<PactState>(STATES[scene] ?? STATES.written!);
    let fresh = false;
    let serial = 0;
    const change = async (make: (pact: Pact) => Pact): Promise<PactRefusal | null> => {
        if (scene === "refused") return "failed";
        if (state.value.kind === "ready") state.value = {kind: "ready", pact: make(state.value.pact)};
        return null;
    };
    return {
        state,
        busy: ref(false),
        want: () => undefined,
        retry: () => {
            state.value = STATES.written!;
        },
        start: async (premise) => {
            fresh = true;
            state.value = {kind: "ready", pact: {...BARE, premise}};
            return null;
        },
        takeFresh: () => {
            const was = fresh;
            fresh = false;
            return was;
        },
        save: (field, value) => change((pact) => ({...pact, [field]: value})),
        addRule: (rule) => change((pact) => ({...pact, rules: [...pact.rules, {...rule, id: `new${String(serial += 1)}`}]})),
        saveRule: (rule) => change((pact) => ({...pact, rules: pact.rules.map((item) => (item.id === rule.id ? rule : item))})),
        removeRule: (base) => change((pact) => ({...pact, rules: pact.rules.filter(({id}) => id !== base.id)})),
        dispose: () => undefined,
    };
}

export function pactFixture(part: "page" | "preview"): Component {
    return defineComponent({
        name: "PactFixture",
        props: {scene: {type: String, required: true}},
        setup(props) {
            const english = props.scene.endsWith("english");
            const engine = createHostTextEngine({locale: english ? "en-US" : "zh-CN"});
            engine.register("nbook.book-opening", bookOpeningCatalogs.catalogs, bookOpeningCatalogs.source);
            provideHostText(engine.port);
            const model = memoryPact(props.scene);
            const {host, frame} = useBookPageFrame({title: english ? "Xingxia" : "星瑕", description: english ? "A sister who stopped calling." : "她想修补这个家。"});
            const preview = {title: host.title, description: computed(() => host.description.value), open: () => undefined};
            return () => frame(() => (part === "page" ? h(PactPage, {model, host}) : h(PactPreview, {model, host: preview})));
        },
    });
}
