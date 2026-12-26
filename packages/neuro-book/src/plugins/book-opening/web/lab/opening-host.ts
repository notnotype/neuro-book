/**
 * 开书场景的宿主：真的模型（`web/opening.ts`）配一个在内存里答话的共创端，草稿走到哪一步由场景的 `prepare` 用模型自己的动作推过去，
 * 不手写草稿数据，草稿的形状变了场景自然跟着变。场景 id 是 `english` 或以 `-english` 结尾的用英文界面。
 */

import {defineComponent, h, onBeforeUnmount, reactive} from "vue";
import type {Component, PropType} from "vue";

import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {createOpening} from "nbook/plugins/book-opening/web/opening";
import type {Opening} from "nbook/plugins/book-opening/web/opening";
import {bookOpeningCatalogs} from "nbook/plugins/book-opening/web/text";
import type {bookOpeningRemoteContract, ComposeReply} from "nbook/plugins/book-opening/shared/contracts";
import {useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import type {LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {OpeningCreateOutcome} from "nbook/plugins/projects/shared/contracts";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

type Remote = RemoteClient<typeof bookOpeningRemoteContract>;

const REPLIES: Readonly<Record<"pact" | "world" | "cast", ComposeReply>> = {
    pact: {echo: "雨先落，钟后响，我记下了。", question: "谁第一个听见钟声？", pact: {title: "雨钟", premise: "只在雨夜响的钟，每响一次，城里就少一个名字。", hero: "沈照 · 修钟人，想找回妹妹的名字", foe: "守钟会 · 靠遗忘维持太平", stakes: "他会连自己也忘掉"}},
    world: {echo: "那就先让这座城记不住人。", question: null, rules: [{name: "钟响除名", text: "钟每响一下，城里最少被念起的名字就消失。", cost: "名字没了，人还在，只是再没人认得"}], places: [{name: "铜钟楼", text: "全城最高的地方，楼梯数目每晚不同。"}]},
    cast: {echo: "他们站到一起了。", question: null, people: [{name: "沈照", role: "修钟人", want: "找回妹妹的名字", secret: "钟是他祖父铸的"}, {name: "阿宁", role: "没有名字的女孩", want: "被人叫一声", secret: "她记得所有人"}], bonds: [{from: "沈照", to: "阿宁", label: "他还没认出她"}]},
};

/** `ready` 时答得出话，`silent` 时一直在写，`failing` 时连不上，`rejected` 时密钥无效；缺省没有模型。 */
export type SceneModel = "missing" | "ready" | "silent" | "failing" | "rejected";

function remote(model: SceneModel): Remote {
    const never = new Promise<never>(() => undefined);
    return {
        available: async () => ({ok: true, value: {problem: model === "missing" ? "no-model" : null}}),
        inspire: async () => (model === "ready" ? {ok: true, value: {stars: [{title: "雨钟", seed: REPLIES.pact.pact!.premise!, genre: "mystery-detective"}]}} : {ok: false, code: "no-model", detail: {problem: "no-model"}}),
        compose: async ({act}: {readonly act: "pact" | "world" | "cast"}) => {
            if (model === "silent") return never;
            return model === "ready" ? {ok: true, value: REPLIES[act]} : {ok: false, code: "model-failed", detail: {kind: model === "rejected" ? "auth" : "network", retryable: model !== "rejected", provider: "deepseek"}};
        },
    } as unknown as Remote;
}

export interface OpeningSceneSetup {
    readonly model?: SceneModel;
    readonly prepare?: (opening: Opening) => void;
}

/** 从第一颗题材星走到某一幕；没有模型时每一幕都是内置种子。 */
export const walkTo = (act: number) => (opening: Opening): void => {
    opening.choose(opening.stars(null)[0]!);
    for (let next = 2; next <= act; next += 1) opening.goTo(next);
};

export function createOpeningFixture(subject: Component, setups: Readonly<Record<string, OpeningSceneSetup>>, options: {readonly events: readonly string[]; readonly frame: string; readonly extra?: (opening: Opening) => Record<string, unknown>}): Component {
    return defineComponent({
        name: "BookOpeningFixture",
        props: {
            scene: {type: String, required: true},
            input: {type: Object as PropType<LabSceneInput>, default: undefined},
        },
        setup(props) {
            const engine = createHostTextEngine({locale: /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN"});
            engine.register("nbook.book-opening", bookOpeningCatalogs.catalogs, bookOpeningCatalogs.source);
            provideHostText(engine.port);
            const record = useLabEventSink();
            const setup = setups[props.scene] ?? {};
            const opening = createOpening({
                remote: remote(setup.model ?? "missing"),
                text: engine.port,
                clock: {now: () => Date.now(), schedule: (callback, ms) => {
                    const timer = setTimeout(callback, ms);
                    return () => clearTimeout(timer);
                }},
                saved: Promise.resolve(null),
                save: () => undefined,
                openModels: () => record("open-models", null),
                report: () => undefined,
            });
            // 先问完有没有模型再往前走：起草走模型还是走种子，取决于它。
            void opening.refreshModel().then(() => setup.prepare?.(opening));
            onBeforeUnmount(() => opening.dispose());
            const create = async (): Promise<OpeningCreateOutcome> => {
                record("create", null);
                return {ok: true, id: "lab-book"};
            };
            const listeners = Object.fromEntries(options.events.map((name) => [`on${name.replaceAll(/(?:^|-)(\w)/gu, (_, letter: string) => letter.toUpperCase())}`, (...args: unknown[]) => record(name, args.length <= 1 ? args[0] ?? null : args)]));
            // 受控值在场景里也要真的跟着动：收起星璃、关上星图都看得到结果。
            const model = reactive<Record<string, unknown>>({...props.input?.model});
            const updates = Object.fromEntries(Object.keys(model).map((name) => [`onUpdate:${name}`, (value: unknown) => {
                record(`update:${name}`, value);
                model[name] = value;
            }]));
            // `contain: layout` 让固定定位以画布为界：开书界面在产品里铺满窗口，在这里铺满画布。
            return () => h("div", {class: options.frame, style: {contain: "layout"}}, [h(subject, {...props.input?.props, ...model, ...updates, opening, create, ...listeners, ...options.extra?.(opening)})]);
        },
    });
}
