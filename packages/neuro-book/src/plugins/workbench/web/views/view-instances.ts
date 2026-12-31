/**
 * 视图实例（docs/specs/workbench/views.md 输出 6 到 9）：第一次有效可见（或被列为待命，见 `standby`）才建实例、加载；声明不在了删实例；代际在工作台存活期内单调递增。摆在哪由内容层管，这里只管寿命与状态。
 */

import {describeDiagnosticError} from "@notnotype/nb-runtime/diagnostics";
import {computed, markRaw, reactive, watch, watchEffect} from "vue";
import type {Component, ComputedRef, Reactive, Ref} from "vue";

import type {ViewContext} from "../contracts";
import type {ViewFrameStatus} from "../components/WorkbenchViewFrame.vue";
import type {ViewLocation} from "../../shared/views";
import type {ViewSource} from "./registry";
import {createViewHead} from "./view-head";
import type {ViewHeadControl} from "./view-head";
import {createViewRail} from "./view-rail";
import type {ViewRailControl} from "./view-rail";
import type {ViewHeadAlign, ViewRailRequestResult} from "../../shared/contracts";

export interface ViewInstance {
    generation: number;
    status: ViewFrameStatus;
    component: Component | null;
    error: string | null;
    busy: boolean;
}

export interface ViewInstances {
    readonly instances: Reactive<Map<string, ViewInstance>>;
    /** 这一代的上下文；还没加载好时是 null。 */
    contextOf(viewId: string): ViewContext | null;
    /** 这一代的标题区（views.md 输出 19）：实现申请了、实例就绪时才有，随上下文一起换代。 */
    headOf(viewId: string): ViewHeadControl | null;
    /** 这一代的实现声明的自绘头（同条的“自绘头”）：申请了标题区、声明了自绘、实例就绪时才有。 */
    ownHeadOf(viewId: string): {readonly band: number} | null;
    /** 这一代的视图段（views.md 输出 21）：实现声明了、实例就绪时才有，随上下文一起换代；旧的那份退休（位置 `none`、请求 `revoked`）。 */
    railOf(viewId: string): ViewRailControl | null;
    readonly generations: ComputedRef<ReadonlyMap<string, number>>;
    reload(viewId: string): void;
    retryRender(viewId: string): void;
    renderError(viewId: string, generation: number, message: string): void;
    retryEntry(viewId: string): Promise<void>;
}

const NO_VIEWS: ReadonlySet<string> = new Set();

export function useViewInstances(options: {
    readonly source: ViewSource;
    /** 此刻有效可见的视图。 */
    visible(): ReadonlySet<string>;
    /**
     * 不可见也要建实例、加载的视图（views.md 输出 21 的“借用”）：外壳给隐藏或拖到零的区域此刻显示的那一节。视图段是视图组件自己画、`Teleport` 进侧轨的，
     * 视图不加载侧轨上就没有它的段；区域冷开就隐藏时那一节从没有效可见过，只按 `visible` 就一直不加载。加载、挂上照常，`ViewContext.visible` 仍只按 `visible` 算，
     * 视图据此不把自己当成被看到。不给时只按有效可见加载。
     */
    standby?(): ReadonlySet<string>;
    /** 树上有的视图：不在了删实例。 */
    placed(): ReadonlySet<string>;
    /** 视图在哪个具名面板；无名面板是 null。 */
    location(viewId: string): ViewLocation | null;
    /** 视图段的请求（`ViewRail.request`）交给谁；不给时一律 `revoked`（Lab 的局部宿主）。 */
    requestRail?(viewId: string, expanded: boolean): ViewRailRequestResult;
    /** 场景把这个视图升格成主舞台（`ViewContext.stage`）；不给时一律假。 */
    stage?(viewId: string): boolean;
}): ViewInstances {
    const instances = reactive(new Map<string, ViewInstance>());
    /**
     * 每个实例当前代际的上下文。放在响应式表之外：上下文里的 `visible`、`location` 是 ref，进了 reactive 会被解包；它只随实例状态一起换，渲染跟着状态更新。
     */
    const contexts = new Map<string, ViewContext>();
    /** 申请了标题区的实例这一代的那一份；与 `contexts` 同进同出。 */
    const heads = new Map<string, ViewHeadControl>();
    /** 这一代的实现申请了标题区没有：加载时记下，重试渲染时沿用。 */
    const wantsHead = new Map<string, ViewHeadAlign>();
    /** 这一代的实现声明的自绘头：同 `wantsHead`。 */
    const ownHeads = new Map<string, {readonly band: number}>();
    /** 声明了视图段的实例这一代的那一份；与 `contexts` 同进同出。 */
    const rails = new Map<string, ViewRailControl>();
    const wantsRail = new Set<string>();
    /** 实例删了再建也接着数。 */
    const generations = new Map<string, number>();

    function nextGeneration(viewId: string): number {
        const next = (generations.get(viewId) ?? 0) + 1;
        generations.set(viewId, next);
        return next;
    }

    function contextFor(viewId: string, generation: number): ViewContext {
        const visible = computed(() => options.visible().has(viewId));
        const location = computed(() => options.location(viewId));
        const stage = computed(() => options.stage?.(viewId) ?? false);
        return markRaw({id: viewId, generation, visible: visible as Readonly<Ref<boolean>>, location: location as Readonly<Ref<ViewLocation | null>>, stage: stage as Readonly<Ref<boolean>>});
    }

    /** 旧一代的标题区先清掉位置：视图手里留着的旧引用读到 null，不会往已拆掉的元素里送内容。 */
    function retireHead(viewId: string): void {
        heads.get(viewId)?.setSlots(null);
        heads.delete(viewId);
    }

    /** 旧一代的视图段退休：视图手里留着的旧引用读到 `none`，请求得到 `revoked`。 */
    function retireRail(viewId: string): void {
        rails.get(viewId)?.retire();
        rails.delete(viewId);
    }

    /** 换一代上下文；申请了标题区、声明了视图段的同时各换一份。 */
    function setContext(viewId: string, generation: number): void {
        const context = contextFor(viewId, generation);
        contexts.set(viewId, context);
        retireHead(viewId);
        retireRail(viewId);
        const align = wantsHead.get(viewId);
        if (align !== undefined) heads.set(viewId, createViewHead(context, align));
        if (wantsRail.has(viewId)) rails.set(viewId, createViewRail(context, (expanded) => options.requestRail?.(viewId, expanded) ?? "revoked"));
    }

    function dropContext(viewId: string): void {
        contexts.delete(viewId);
        retireHead(viewId);
        retireRail(viewId);
    }

    async function load(viewId: string): Promise<void> {
        const instance = instances.get(viewId);
        if (instance === undefined) return;
        const generation = nextGeneration(viewId);
        dropContext(viewId);
        Object.assign(instance, {generation, status: "loading", component: null, error: null});
        const result = await options.source.load(viewId);
        const current = instances.get(viewId);
        // 等待期间又发起了新加载、交付被撤回、实例被删：这次结果作废。
        if (current === undefined || current.generation !== generation || current.status !== "loading") return;
        if (result.status === "stale") current.status = "waiting";
        else if (result.status === "failed") Object.assign(current, {status: "load-failed", error: describeDiagnosticError(result.error)});
        else {
            if (result.head === undefined) wantsHead.delete(viewId);
            else wantsHead.set(viewId, result.head);
            if (result.rail === undefined) wantsRail.delete(viewId);
            else wantsRail.add(viewId);
            if (result.ownHead === undefined) ownHeads.delete(viewId);
            else ownHeads.set(viewId, result.ownHead);
            setContext(viewId, generation);
            Object.assign(current, {status: "ready", component: markRaw(result.component)});
        }
    }

    const standby = (): ReadonlySet<string> => options.standby?.() ?? NO_VIEWS;
    /** 此刻要加载的：有效可见的与待命的。 */
    const wanted = (viewId: string): boolean => options.visible().has(viewId) || standby().has(viewId);

    // 第一次有效可见或待命才建实例。
    function ensure(ids: ReadonlySet<string>): void {
        for (const id of ids) if (!instances.has(id)) instances.set(id, {generation: generations.get(id) ?? 0, status: "waiting", component: null, error: null, busy: false});
    }
    watch(options.visible, ensure, {immediate: true});
    watch(standby, ensure, {immediate: true});

    // 视图不在树上了：删掉实例。
    watch(options.placed, (ids) => {
        for (const id of [...instances.keys()]) {
            if (ids.has(id)) continue;
            instances.delete(id);
            // 标题区的位置不收回：右栏的视图关掉后还留着画到收起的过渡走完（nested-grid 输出 155、156），头也还在；这时收回，视图会把头改画到自己里面，
            // 页签往下掉一截。头和视图最后在同一次渲染里拆掉，手里的旧引用没有机会再用。
            heads.delete(id);
            dropContext(id);
        }
    });

    // 交付撤回卸掉组件；交付在、实例在等、此刻可见或待命就加载。
    watchEffect(() => {
        for (const [id, instance] of instances) {
            const delivery = options.source.delivery(id);
            if (delivery.kind !== "available") {
                if (instance.status !== "waiting") {
                    dropContext(id);
                    Object.assign(instance, {status: "waiting", component: null, error: null});
                }
            } else if (instance.status === "waiting" && wanted(id)) {
                void load(id);
            }
        }
    });

    return {
        instances,
        contextOf: (viewId) => contexts.get(viewId) ?? null,
        headOf: (viewId) => (instances.get(viewId)?.status === "ready" ? heads.get(viewId) ?? null : null),
        railOf: (viewId) => (instances.get(viewId)?.status === "ready" ? rails.get(viewId) ?? null : null),
        ownHeadOf: (viewId) => (instances.get(viewId)?.status === "ready" && heads.has(viewId) ? ownHeads.get(viewId) ?? null : null),
        generations: computed(() => new Map([...instances].map(([id, instance]) => [id, instance.generation]))),
        reload: (viewId) => {
            if (instances.get(viewId)?.status === "load-failed") void load(viewId);
        },
        retryRender: (viewId) => {
            const instance = instances.get(viewId);
            if (instance?.status !== "render-failed" || instance.component === null) return;
            const generation = nextGeneration(viewId);
            setContext(viewId, generation);
            Object.assign(instance, {generation, status: "ready", error: null});
        },
        renderError: (viewId, generation, message) => {
            const instance = instances.get(viewId);
            if (instance === undefined || instance.generation !== generation) return;
            // 视图段随出错的这一代退休：外壳按就绪的实例分发，出错的实例拿不到控制，旧控制的位置不收回的话视图还往右轨里送。
            retireRail(viewId);
            Object.assign(instance, {status: "render-failed", error: message});
        },
        retryEntry: async (viewId) => {
            const instance = instances.get(viewId);
            if (instance === undefined || instance.busy) return;
            instance.busy = true;
            try {
                await options.source.retry(viewId);
            } finally {
                instance.busy = false;
            }
        },
    };
}
