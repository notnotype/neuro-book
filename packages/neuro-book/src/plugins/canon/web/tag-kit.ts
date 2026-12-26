/**
 * 作者界面里登记的标签（docs/specs/canon/tags.md 与 author-ui.md 输出 48）：世界的登记表与插件交来的界面。
 *
 * - 登记表只从世界的 `tags` 读取来（tags.md 输出 4：各处判定用同一张表），浏览器不从声明另建；登记表变了，世界发
 *   `inputChanged`，读取层按读取戳重读，这里跟着换。还没读到时为 null，检查照“没有登记表”做。
 * - 界面从贡献点 `canon.tag-views` 来，贡献 id 与 `canon.tags` 的一条相同；每个句柄只加载一次组件，换了句柄（贡献方重新激活）
 *   才重新加载，撤回后查不到（同 `contribution-views.ts` 的注册表）。
 *
 * 插件的组件只拿到 `TagViewProps`：写了的属性、它读的字段的值与描述（tags.md 的信任边界），不拿世界与写入入口；例外是视图标签，
 * 它拿到自己类型的模块的入口（声明的归属在建登记表时查过，tags.md 的视图标签）。
 */

import {shallowRef} from "vue";
import type {Component, ShallowRef} from "vue";

import type {Text} from "@notnotype/nb-ui/text";

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";
import type {RegisteredTag, TagRegistry} from "@notnotype/nb-canon/grammar";

import type {EntryTextValue} from "./components/text/entry-text";
import type {ComponentViewContext} from "./component-views";
import type {CanonWorld, ReadHandle} from "./world";
import type {CanonOutputs} from "../shared/contracts";
import type {TagViewDeclaration} from "../shared/tags";

/** 登记的标签读的一个字段的值：同取值的值项（显示的字、原值、未知、读不到）。 */
export type TagFieldValue = Extract<EntryTextValue, {registered: true}>["values"][string];

/**
 * 插件的组件收到的属性。`state` 为 `pending` 时值还没回来（刚插入、改完属性），组件画同尺寸的骨架；`display` 是宿主按位置
 * 定的画法（标签独占一段且声明是块级时为 `block`）。
 */
export interface TagViewProps {
    readonly attributes: Readonly<Record<string, string>>;
    readonly values: Readonly<Record<string, TagFieldValue>>;
    readonly description: string;
    readonly display: "inline" | "block";
    readonly state: "value" | "pending";
    /**
     * 视图标签（声明写了 `component`，tags.md 的视图标签）拿到的同一条目上那个模块的读写入口：在它自己的模块分页里可写，别处只读
     * （没有写入的成员，`blocked` 写去哪里改）。别的标签没有。
     */
    readonly context?: ComponentViewContext;
}

/** `TagViewProps` 的运行时声明：宿主挂插件组件时按它传，canon 自己的视图标签的包装组件照它收。 */
export const TAG_VIEW_PROPS = {
    attributes: {type: Object, required: true},
    values: {type: Object, required: true},
    description: {type: String, required: true},
    display: {type: String, required: true},
    state: {type: String, required: true},
    context: {type: Object, required: false},
} as const;

export interface TagViewImplementation {
    /** 只取得组件定义；宿主创建实例，组件收到 `TagViewProps`。 */
    load(): Promise<Component>;
}

/** 一个标签的界面此刻的情况。 */
export type TagViewSlot =
    | {readonly status: "none"}
    | {readonly status: "loading"}
    | {readonly status: "ready"; readonly component: Component}
    | {readonly status: "failed"; readonly reason: string};

type Handle = ContributionHandle<TagViewDeclaration, TagViewImplementation>;

/** `canon.tag-views` 交来的界面，按贡献 id 查。 */
export class TagViewRegistry {
    readonly #published = shallowRef<ReadonlyMap<string, Handle>>(new Map());
    readonly #loads = new WeakMap<Handle, ShallowRef<TagViewSlot>>();
    readonly #settled = new WeakMap<Handle, Promise<void>>();

    receiver(): ContributionReceiver<TagViewDeclaration, TagViewImplementation> {
        return {
            published: (handle) => {
                this.#published.value = new Map(this.#published.value).set(handle.id, handle);
            },
            revoke: (handle) => {
                if (this.#published.value.get(handle.id) !== handle) return;
                const next = new Map(this.#published.value);
                next.delete(handle.id);
                this.#published.value = next;
            },
        };
    }

    /** 界面声明里的作者界面文字（经约定键补全过）；没交界面时为 undefined。响应式，不触发加载。 */
    declaration(id: string): TagViewDeclaration | undefined {
        return this.#published.value.get(id)?.declaration;
    }

    /**
     * 先把交来的界面都加载好：头一次打开条目页时整块卡直接画出来，不先占一块再换。加载过的不再加载；一个界面加载失败由画它的
     * 地方说，这里照样完成。插件的界面可能一直不回来，最多等 `limitMs`。
     */
    async preload(limitMs = 1_500): Promise<void> {
        for (const id of this.#published.value.keys()) this.view(id);
        const loads = [...this.#published.value.values()].map((handle) => this.#settled.get(handle));
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([Promise.all(loads), new Promise<void>((resolve) => {
            timer = setTimeout(resolve, limitMs);
        })]);
        clearTimeout(timer);
    }

    /** 响应式，在 computed 与渲染里读。第一次读到一个句柄时开始加载它的组件。 */
    view(id: string): TagViewSlot {
        const handle = this.#published.value.get(id);
        if (handle === undefined) return {status: "none"};
        let slot = this.#loads.get(handle);
        if (slot === undefined) {
            const loading = shallowRef<TagViewSlot>({status: "loading"});
            slot = loading;
            this.#loads.set(handle, loading);
            this.#settled.set(handle, handle.implementation().load().then(
                (component) => {
                    loading.value = {status: "ready", component};
                },
                (error: unknown) => {
                    loading.value = {status: "failed", reason: error instanceof Error ? error.message : String(error)};
                },
            ));
        }
        return slot.value;
    }
}

const own = <Value>(record: Readonly<Record<string, Value>> | undefined, key: string): Value | undefined => (record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined);

/** 条目页与富文本编辑器用的登记标签：登记表、按名字查声明、按名字取界面。都是响应式读取。 */
export interface TagKit {
    /** 世界此刻的登记表；还没读到、读不到时为 null。 */
    registry(): TagRegistry | null;
    /** 按标签名查登记的声明；没登记为 undefined。 */
    tag(name: string): RegisteredTag | undefined;
    /** 按标签名取界面（标签名先换成贡献 id）。 */
    view(name: string): TagViewSlot;
    /**
     * 作者界面里的标题与属性名：先取界面声明里按语言的文字，没交界面、没写这个属性时用 `canon.tags` 声明里的中文；没登记的
     * 标题是标签名、属性名是属性本身。
     */
    names(name: string): TagNames;
}

export interface TagNames {
    readonly title: Text;
    attribute(attribute: string): Text;
}

/**
 * `world` 为 null（窗口没绑作品）时登记表总是 null。`tags` 读取在第一次用到时才开，开了就一直挂着（整个窗口一份，读取层会合并），
 * `stop` 在入口停用时释放。
 */
export function createTagKit(world: () => CanonWorld | null, views: TagViewRegistry): TagKit & {stop(): void} {
    let handle: ReadHandle<CanonOutputs["tags"]> | null = null;
    const read = (): CanonOutputs["tags"] | null => {
        const current = world();
        if (current === null) return null;
        handle ??= current.read("tags", {});
        return handle.state.value.data ?? null;
    };
    // 同一份读取结果只建一次索引：读取层换了结果对象才重建。
    let cached: {readonly from: CanonOutputs["tags"]; readonly registry: TagRegistry} | null = null;
    const registry = (): TagRegistry | null => {
        const data = read();
        if (data === null) return null;
        // 同 nb-canon 的 `tagRegistryFromRead`，这里不引它：本文件随浏览器入口在首屏加载，引 grammar 的主入口会把解析器带进首屏（check:dist）。
        if (cached?.from !== data) cached = {from: data, registry: {byName: new Map(data.items.map((tag) => [tag.name, tag])), diagnostics: data.diagnostics, digest: data.digest}};
        return cached.registry;
    };
    const tag = (name: string): RegisteredTag | undefined => registry()?.byName.get(name);
    return {
        registry,
        tag,
        view: (name) => {
            const found = tag(name);
            return found === undefined ? {status: "none"} : views.view(found.id);
        },
        names: (name) => {
            const found = tag(name);
            const declared = found === undefined ? undefined : views.declaration(found.id);
            return {
                title: declared?.title ?? found?.declaration.title ?? name,
                // 属性名来自作者写的原文：只认声明自己的键，`constructor` 这类名字不读到原型上。
                attribute: (attribute) => own(declared?.attributes, attribute)?.label ?? own(found?.declaration.attributes, attribute)?.label ?? attribute,
            };
        },
        stop: () => {
            handle?.release();
            handle = null;
        },
    };
}
