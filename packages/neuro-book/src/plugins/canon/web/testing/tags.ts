/**
 * dom 测试用的登记标签：真实的登记表（nb-canon 的 `buildTagRegistry`）、真实的 `TagViewRegistry` 与 `createTagKit`。世界换成一个只交
 * `tags` 读取的替身（读取状态的形状同 `world.ts` 的 `ReadHandle`），登记表什么时候“读到”由测试定；界面的贡献按运行时句柄的形状交给
 * 真实的接收器。
 */

import {defineComponent, h, shallowRef} from "vue";
import type {Component} from "vue";

import {buildTagRegistry} from "@notnotype/nb-canon";
import type {TagDeclaration} from "@notnotype/nb-canon/grammar";
import type {ContributionHandle} from "@notnotype/nb-runtime/plugins";

import type {CanonOutputs} from "../../shared/contracts";
import type {ReadState} from "../../shared/reads";
import {BUILTIN_TAG_DECLARATIONS} from "../../shared/tags";
import type {TagViewDeclaration} from "../../shared/tags";
import {createTagKit, TagViewRegistry} from "../tag-kit";
import type {TagKit, TagViewImplementation, TagViewProps} from "../tag-kit";
import type {CanonWorld} from "../world";

/** 插件组件收到的属性（`TagViewProps`）的运行时声明。 */
const VIEW_PROPS = {attributes: {type: Object, required: true}, values: {type: Object, required: true}, description: {type: String, required: true}, display: {type: String, required: true}, state: {type: String, required: true}, context: {type: Object, required: false}} as const;

/** 测试里的插件组件：把收到的属性写成一行字，测试按它断言宿主交了什么。 */
export const TagProbe = defineComponent({
    name: "TagProbe",
    props: VIEW_PROPS,
    setup(props) {
        // 视图标签另写收到的读写入口是哪个命名空间、可不可写（只读的入口 `blocked` 写着原因；测试自造的入口不给 `blocked` 算可写）。
        const context = props.context as {namespace?: string; blocked?: unknown} | undefined;
        return () => h("span", {"data-probe": "", "data-probe-state": props.state, "data-probe-display": props.display, "data-probe-context": context === undefined ? "" : `${context.namespace ?? ""}:${context.blocked === undefined || context.blocked === null ? "writable" : "read-only"}`}, props.description);
    },
});

/** 渲染就抛错的插件组件；`when` 给出时只在它对收到的属性为真时抛。 */
export function failingView(when: (props: TagViewProps) => boolean = () => true): Component {
    return defineComponent({
        name: "FailingTag",
        props: VIEW_PROPS,
        setup(props) {
            return () => {
                if (when(props as unknown as TagViewProps)) throw new Error("组件出错");
                return h("span", {"data-probe": ""}, props.description);
            };
        },
    });
}

export interface TagScene {
    readonly kit: TagKit;
    /** 让世界交回登记表（之前 `registry()` 为 null）。 */
    load(): void;
    /** 贡献一个界面（运行时的句柄），交回的组件就是 `component`（给 `Error` 时加载失败）；再交一次是新的句柄（贡献方重新激活）。 */
    publish(name: string, component: Component | Error, declaration?: TagViewDeclaration): void;
    revoke(name: string): void;
}

/** `tags` 缺省是 canon 的两个内置标签（进度条、次数点），属于 `nbook.canon`；另给的按 `acme.cast` 登记（id 以 `nbook.canon.` 开头的按 canon）。 */
export function tagScene(extra: readonly {readonly id: string; readonly declaration: TagDeclaration}[] = []): TagScene {
    const registry = buildTagRegistry([
        ...BUILTIN_TAG_DECLARATIONS.map(({id, declaration}) => ({plugin: "nbook.canon", declaration: {...declaration, id}})),
        // canon 自己的（`nbook.canon.` 开头，例如通用字段表 `Fields`）按 canon 登记，别的按 `acme.cast`。
        ...extra.map(({id, declaration}) => ({plugin: id.startsWith("nbook.canon.") ? "nbook.canon" : "acme.cast", declaration: {...declaration, id}})),
    ]);
    // 读取戳这里用不着（只有 Agent 写入才带），给个固定的。
    const data: CanonOutputs["tags"] = {version: 1, textDigest: "text", inputDigest: "input", items: [...registry.byName.values()], diagnostics: registry.diagnostics, digest: registry.digest};
    const state = shallowRef<ReadState<CanonOutputs["tags"]>>({data: undefined, error: null, loading: true, stale: true});
    const world = {read: () => ({state, release: () => undefined})} as unknown as CanonWorld;
    const views = new TagViewRegistry();
    const receiver = views.receiver();
    const kit = createTagKit(() => world, views);
    const published = new Map<string, ContributionHandle<TagViewDeclaration, TagViewImplementation>>();
    let generation = 0;
    const idOf = (name: string): string => registry.byName.get(name)?.id ?? name;
    return {
        kit,
        load: () => {
            state.value = {...state.value, data, loading: false, stale: false};
        },
        publish: (name, component, declaration = {}) => {
            const id = idOf(name);
            const plugin = id.slice(0, id.lastIndexOf("."));
            const handle: ContributionHandle<TagViewDeclaration, TagViewImplementation> = {
                capability: "canon.tag-views", id, plugin, entry: "web", generation: ++generation, kind: "entry", declaration, published: true,
                implementation: () => ({load: () => (component instanceof Error ? Promise.reject(component) : Promise.resolve(component))}),
            } as ContributionHandle<TagViewDeclaration, TagViewImplementation>;
            published.set(name, handle);
            receiver.published?.(handle, undefined);
        },
        revoke: (name) => {
            const handle = published.get(name);
            if (handle !== undefined) void receiver.revoke?.(handle, undefined, "activation-stopped");
        },
    };
}
