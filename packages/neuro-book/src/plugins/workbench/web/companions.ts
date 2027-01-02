/**
 * 写作搭子（`workbench.companions`，`shared/companions.ts`）：汇集贡献，外壳在场景模式的浮动 Agent 场景里挂顺序最前的一个。
 *
 * - 句柄在 `published` 时记下、`revoke` 时去掉；贡献方入口停止时句柄先失去 `published`，搭子随即卸载。
 * - 加载失败或渲染出错只让搭子不显示并记诊断，工作台与别的浮层照常。加载结果回来时已卸载就丢弃，不记为失败。
 * - 组件收到的属性与事件见 `CompanionHostProps`；贡献方通常把它们原样转给 nb-ui 的 `FloatingShell`。
 *
 * 用渲染函数而不是单文件组件：窗口的合同测试在 bun test 中导入真实的工作台插件，bun 不能加载 `.vue`。
 */

import {defineComponent, h, markRaw, onErrorCaptured, onUnmounted, shallowRef, watch} from "vue";
import type {Component, PropType, ShallowRef} from "vue";

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {CompanionAnchor, CompanionDeclaration, CompanionMode, CompanionPosition, CompanionSize} from "../shared/companions";
import type {WorkbenchCompanionImplementation} from "./contracts";

export interface CompanionProvider {
    readonly id: string;
    load(): Promise<Component>;
}

export interface CompanionSource {
    /** 此刻要挂的搭子（顺序最前的一个）；没有为 null。同一次交付在重算之间保持同一个对象。 */
    readonly current: Readonly<ShallowRef<CompanionProvider | null>>;
    /**
     * 加载失败或渲染出错、已经卸下的搭子 id（承载组件经 `markBroken` 记下）。出错的那个不算可用：外壳不给标题栏的开合入口，打开消息视图的命令不再
     * 交给它（否则命令报成功、屏幕上什么也没有）。同一个 id 重新交付（插件重载）时清掉。不给时都算可用。
     */
    readonly broken?: Readonly<ShallowRef<ReadonlySet<string>>>;
    markBroken?(id: string): void;
}

type CompanionHandle = ContributionHandle<CompanionDeclaration, WorkbenchCompanionImplementation>;

export class CompanionSlot implements CompanionSource {
    readonly current = shallowRef<CompanionProvider | null>(null);
    readonly broken = shallowRef<ReadonlySet<string>>(new Set());
    readonly #published = new Map<string, {readonly handle: CompanionHandle; readonly provider: CompanionProvider}>();

    constructor(signal: AbortSignal) {
        signal.addEventListener("abort", () => {
            this.#published.clear();
            this.current.value = null;
        }, {once: true});
    }

    receiver(): ContributionReceiver<CompanionDeclaration, WorkbenchCompanionImplementation> {
        return {
            published: (handle) => {
                // 每次加载都经 implementation() 取实现：撤回后内核拒绝，不再用旧实现。
                this.#published.set(handle.id, {handle, provider: {id: handle.id, load: async () => handle.implementation().load()}});
                if (this.broken.value.has(handle.id)) this.broken.value = new Set([...this.broken.value].filter((id) => id !== handle.id));
                this.#publish();
            },
            revoke: (handle) => {
                if (this.#published.get(handle.id)?.handle !== handle) return;
                this.#published.delete(handle.id);
                this.#publish();
            },
        };
    }

    markBroken(id: string): void {
        if (!this.broken.value.has(id)) this.broken.value = new Set([...this.broken.value, id]);
    }

    /** 此刻有可用的搭子：有要挂的、而且它没有出错卸下。 */
    available(): boolean {
        const current = this.current.value;
        return current !== null && !this.broken.value.has(current.id);
    }

    #publish(): void {
        const [first] = [...this.#published.values()].sort((a, b) => (a.handle.declaration.order ?? 0) - (b.handle.declaration.order ?? 0) || (a.handle.id < b.handle.id ? -1 : a.handle.id > b.handle.id ? 1 : 0));
        this.current.value = first?.provider ?? null;
    }
}

/** 外壳交给搭子组件的属性（`mode`、`position`、`size`、`anchor`、`dockable`、`topInset`、`active`）与它发回的事件；字段与 nb-ui `FloatingShell` 的同名属性、事件一致。 */
export interface CompanionHostProps {
    readonly mode: CompanionMode;
    readonly position: CompanionPosition | null;
    /** 轻浮窗拖出来的大小；null 按缺省画。 */
    readonly size: CompanionSize | null;
    /** 没拖动过（`position` 为 null）时停在哪；null 是缺省的右下角。右岛开着时外壳让它停到岛的左边。 */
    readonly anchor?: CompanionAnchor | null;
    /** 此刻停靠得了；右岛开着、窗口又放不下两样时为假，这时记着的停靠先画成轻浮窗。 */
    readonly dockable?: boolean;
    /** 标题栏的高度：浮窗拖动与停靠时让出这一条。 */
    readonly topInset: number;
    /** 底部细栏的高度：浮窗拖动、停靠与收起胶囊让出这一条。 */
    readonly bottomInset?: number;
    /** 宿主左侧栏占宽（px）：悬浮球拖动与贴边不越入左侧栏。 */
    readonly orbLeftInset?: number;
    /** 宿主右岛占宽（px）：悬浮球拖动与贴边不压住右岛。 */
    readonly orbRightInset?: number;
    /** 悬浮球顶部安全内距（px，避开顶栏与编辑区标签栏）。 */
    readonly orbTopInset?: number;
    /** 当前场景是否展示搭子；外壳切去 Agent 景或 IDE 模式时通过 `v-show` 停放并传入 false，贡献方据此撤下与消息视图冲突的对话占用。 */
    readonly active?: boolean;
}

const HOST_PROPS = {
    mode: {type: String as PropType<CompanionMode>, required: true},
    position: {type: Object as PropType<CompanionPosition | null>, default: null},
    size: {type: Object as PropType<CompanionSize | null>, default: null},
    anchor: {type: Object as PropType<CompanionAnchor | null>, default: null},
    dockable: {type: Boolean, default: true},
    topInset: {type: Number, default: 0},
    bottomInset: {type: Number, default: 0},
    orbLeftInset: {type: Number, default: 0},
    orbRightInset: {type: Number, default: 0},
    orbTopInset: {type: Number, default: undefined},
    active: {type: Boolean, default: true},
} as const;
const HOST_EMITS = ["expand", "update:mode", "update:position", "update:size", "update:dockedWidth"];

/**
 * 搭子的承载组件：自己加载、自己接住渲染错误，出了错只是自己不显示。属性与事件原样转给贡献方的组件
 * （`mode`、`position`、`size`、`anchor`、`dockable`、`topInset` 与 `update:mode`、`update:position`、`update:size`、`update:dockedWidth`）。
 */
export function createCompanionHost(source: CompanionSource, report: (message: string) => void): Component {
    const Frame = defineComponent({
        name: "WorkbenchCompanionFrame",
        props: {provider: {type: Object as PropType<CompanionProvider>, required: true}, ...HOST_PROPS},
        emits: HOST_EMITS,
        setup(props, {emit}) {
            const component = shallowRef<Component | null>(null);
            const failed = shallowRef(false);
            let mounted = true;
            onUnmounted(() => {
                mounted = false;
            });
            // 画不出来了就把停靠占的宽度还给画布。
            watch(failed, () => emit("update:dockedWidth", 0));
            const provider = props.provider;
            provider.load().then(
                (loaded) => {
                    if (mounted) component.value = markRaw(loaded);
                },
                (error: unknown) => {
                    if (!mounted) return;
                    failed.value = true;
                    source.markBroken?.(provider.id);
                    report(`搭子 ${provider.id} 加载失败：${error instanceof Error ? error.message : String(error)}`);
                },
            );
            onErrorCaptured((error) => {
                failed.value = true;
                source.markBroken?.(provider.id);
                report(`搭子 ${provider.id} 出错，已卸下：${error instanceof Error ? error.message : String(error)}`);
                return false;
            });
            return () => (failed.value || component.value === null ? null : h(component.value, {
                mode: props.mode,
                position: props.position,
                size: props.size,
                anchor: props.anchor,
                dockable: props.dockable,
                topInset: props.topInset,
                bottomInset: props.bottomInset,
                orbLeftInset: props.orbLeftInset,
                orbRightInset: props.orbRightInset,
                orbTopInset: props.orbTopInset,
                active: props.active,
                "onUpdate:mode": (value: CompanionMode) => emit("update:mode", value),
                "onUpdate:position": (value: CompanionPosition) => emit("update:position", value),
                "onUpdate:size": (value: CompanionSize) => emit("update:size", value),
                "onUpdate:dockedWidth": (value: number) => emit("update:dockedWidth", value),
                onExpand: () => emit("expand"),
            }));
        },
    });
    return defineComponent({
        name: "WorkbenchCompanion",
        props: HOST_PROPS,
        emits: HOST_EMITS,
        setup: (props, {emit}) => () => {
            const provider = source.current.value;
            return provider === null ? null : h(Frame, {
                key: provider.id,
                provider,
                mode: props.mode,
                position: props.position,
                size: props.size,
                anchor: props.anchor,
                dockable: props.dockable,
                topInset: props.topInset,
                bottomInset: props.bottomInset,
                orbLeftInset: props.orbLeftInset,
                orbRightInset: props.orbRightInset,
                orbTopInset: props.orbTopInset,
                active: props.active,
                "onUpdate:mode": (value: CompanionMode) => emit("update:mode", value),
                "onUpdate:position": (value: CompanionPosition) => emit("update:position", value),
                "onUpdate:size": (value: CompanionSize) => emit("update:size", value),
                "onUpdate:dockedWidth": (value: number) => emit("update:dockedWidth", value),
                onExpand: () => emit("expand"),
            });
        },
    });
}
