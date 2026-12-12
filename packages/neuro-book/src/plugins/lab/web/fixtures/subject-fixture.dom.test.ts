import {createApp, defineComponent, h, nextTick, type App, type SlotsType, type VNodeChild} from "vue";
import {afterEach, describe, expect, it} from "vitest";
import {LAB_EVENT_SINK, LAB_INPUT_SINK} from "../lab-event-sink";
import type {LabSceneInput} from "../lab-subject";
import {defineSubjectFixture} from "./subject-fixture";

const Toggle = defineComponent({
    props: {expanded: {type: Boolean, required: true}, label: {type: String, required: true}, registry: {type: Object, default: null}},
    emits: ["toggle"],
    setup(props, {emit}) {
        return () => h("button", {onClick: () => emit("toggle", !props.expanded)}, `${props.label}:${props.expanded}:${props.registry === null ? "none" : "registry"}`);
    },
});

describe("defineSubjectFixture", () => {
    let app: App | null = null;
    afterEach(() => {
        app?.unmount();
        app = null;
    });

    it("绑定场景输入、补运行期 props、记录事件并按声明回写", async () => {
        const fixture = defineSubjectFixture<typeof Toggle>({
            component: "Toggle",
            scenes: [{id: "default", label: "默认", input: {props: {expanded: false, label: "思考"}}}],
            subject: async () => ({default: Toggle}),
            events: ["toggle"],
            writeBack: {toggle: {layer: "props", key: "expanded"}},
            class: "w-full",
            runtimeProps: async () => ({registry: {}}),
        });
        const Fixture = await fixture.load();
        let input: LabSceneInput = {props: {expanded: false, label: "思考"}};
        const events: Array<[string, unknown]> = [];
        const host = document.createElement("div");
        const Host = defineComponent({
            data: () => ({input}),
            render() {
                return h(Fixture, {scene: "default", input: this.input});
            },
        });
        app = createApp(Host);
        app.provide(LAB_EVENT_SINK, (name, payload) => events.push([name, payload]));
        const instance = {current: null as null | {input: LabSceneInput}};
        app.provide(LAB_INPUT_SINK, (layer, key, value) => {
            input = {...input, [layer]: {...input[layer], [key]: value}};
            if (instance.current) instance.current.input = input;
        });
        instance.current = app.mount(host) as unknown as {input: LabSceneInput};

        const button = host.querySelector("button")!;
        expect(button.hasAttribute("data-lab-subject")).toBe(true);
        expect(button.className).toBe("w-full");
        expect(button.textContent).toBe("思考:false:registry");

        button.click();
        await nextTick();
        expect(events).toEqual([["toggle", true]]);
        expect(host.querySelector("button")!.textContent).toBe("思考:true:registry");
    });

    it("插槽预设按场景的 slots 开关填入，登记的插槽就是预设的键；rootless 时不加 data-lab-subject", async () => {
        const Card = defineComponent({
            props: {title: {type: String, required: true}},
            slots: Object as SlotsType<{default?: () => VNodeChild}>,
            setup(props, {slots}) {
                return () => h("section", [h("h2", props.title), slots.default?.() ?? "没有内容"]);
            },
        });
        const fixture = defineSubjectFixture<typeof Card>({
            component: "Card",
            scenes: [{id: "default", label: "默认", input: {props: {title: "标题"}, slots: {default: true}}}],
            subject: async () => ({default: Card}),
            slotPresets: {default: () => "预设正文"},
            rootless: true,
        });
        expect(fixture.slots).toEqual(["default"]);
        const Fixture = await fixture.load();
        const render = async (on: boolean): Promise<HTMLElement> => {
            const host = document.createElement("div");
            app?.unmount();
            app = createApp({render: () => h(Fixture, {scene: "default", input: {props: {title: "标题"}, slots: {default: on}}})});
            app.mount(host);
            await nextTick();
            return host;
        };
        const on = await render(true);
        expect(on.querySelector("section")!.textContent).toBe("标题预设正文");
        expect(on.querySelector("section")!.hasAttribute("data-lab-subject")).toBe(false);
        expect((await render(false)).querySelector("section")!.textContent).toBe("标题没有内容");
    });

    it("插槽预设可以按场景 id 选内容", async () => {
        const Card = defineComponent({
            slots: Object as SlotsType<{default?: () => VNodeChild}>,
            setup(_props, {slots}) {
                return () => h("section", [slots.default?.() ?? ""]);
            },
        });
        const fixture = defineSubjectFixture<typeof Card>({
            component: "Card",
            scenes: [{id: "default", label: "默认", input: {slots: {default: true}}}, {id: "default-english", label: "英文", input: {slots: {default: true}}}],
            subject: async () => ({default: Card}),
            slotPresets: {default: (scene) => (scene.endsWith("-english") ? "Save draft" : "保存草稿")},
            rootless: true,
        });
        const Fixture = await fixture.load();
        const text = async (scene: string): Promise<string> => {
            const host = document.createElement("div");
            app?.unmount();
            app = createApp({render: () => h(Fixture, {scene, input: {slots: {default: true}}})});
            app.mount(host);
            await nextTick();
            return host.textContent ?? "";
        };
        expect(await text("default")).toBe("保存草稿");
        expect(await text("default-english")).toBe("Save draft");
    });

    it("作用域插槽的参数原样交给预设", async () => {
        const List = defineComponent({
            slots: Object as SlotsType<{value?: (props: {item: {name: string}}) => VNodeChild}>,
            setup(_props, {slots}) {
                return () => h("ul", ["甲", "乙"].map((name) => h("li", [slots.value?.({item: {name}}) ?? ""])));
            },
        });
        const fixture = defineSubjectFixture<typeof List>({
            component: "List",
            scenes: [{id: "default", label: "默认", input: {slots: {value: true}}}],
            subject: async () => ({default: List}),
            slotPresets: {value: (_scene, {item}) => `「${item.name}」`},
            rootless: true,
        });
        const Fixture = await fixture.load();
        const host = document.createElement("div");
        app = createApp({render: () => h(Fixture, {scene: "default", input: {slots: {value: true}}})});
        app.mount(host);
        await nextTick();
        expect([...host.querySelectorAll("li")].map((node) => node.textContent)).toEqual(["「甲」", "「乙」"]);
    });
});
