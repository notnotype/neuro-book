/**
 * CausalHubPage（同名 .md）六页签与待定与约束入口行为测试：
 * - 六页签 `role="tablist"` / `role="tab"`、`aria-selected`、左右方向键与 `Home` / `End` 键盘导航；
 * - 待定与约束徽标（计数 > 0 显示、0 隐藏）、到期圆点与读屏名（含/不含已到期项）；
 * - 外部命令（`hub.show("decisions")`）切到第六页签且页签行保留；`hub.show("net")` 一步回因果网；
 * - 场景动作条由 `provideSceneStageActions` 承接，点击双视图发出对应动作 id。
 */

import {mount} from "@vue/test-utils";
import {defineComponent, h, nextTick, reactive, ref, shallowRef} from "vue";
import {describe, expect, it} from "vitest";

import {provideSceneStageActions} from "nbook/ui/menus/scene-actions";
import type {SceneActionItem} from "nbook/ui/menus/scene-actions";

import {CAUSAL_SCENE_ID} from "../../../shared/scenes";
import {createCausalHub} from "../../beats/causal-hub";
import {providePlotText} from "../../lab/plot-text";
import type {CausalNetPageState} from "../../pages";
import CausalHubPage from "./CausalHubPage.vue";

const stub = (name: string) => defineComponent({name, setup: () => () => h("div", {"data-stub": name})});

function mountHub(options: {
    hosted?: boolean;
    stats?: {readonly pending: number; readonly overdue: number} | null;
    actions?: ReadonlyArray<SceneActionItem>;
    onRun?: (id: string) => void;
} = {}) {
    const hosted = ref(options.hosted ?? true);
    const stats = shallowRef<{readonly pending: number; readonly overdue: number} | null>(options.stats ?? {pending: 9, overdue: 2});
    const hub = createCausalHub({hosted: () => hosted.value});
    const state = reactive<CausalNetPageState>({worldId: "", direction: "auto", tab: "net"});
    const sceneId = ref<string | null>(CAUSAL_SCENE_ID);
    const actions = ref<ReadonlyArray<SceneActionItem>>(options.actions ?? [
        {
            id: "dual-view",
            title: "双视图",
            ariaLabel: "全书剧情双视图：与章节编排并排对照",
            icon: "i-lucide-columns-2",
            pressed: false,
            badge: null,
            dot: false,
            disabledReason: null,
        },
    ]);
    const ran: string[] = [];
    const Host = defineComponent({
        setup() {
            providePlotText("default");
            provideSceneStageActions({
                sceneId,
                actions,
                run: (id) => {
                    ran.push(id);
                    options.onRun?.(id);
                },
                claim: () => () => undefined,
            });
            return () => h(CausalHubPage, {
                reads: {} as never,
                client: {} as never,
                beatsStore: {} as never,
                state,
                hub,
                open: () => undefined,
                openArrange: () => undefined,
                timeline: {jumps: {} as never, activeDocument: ref(""), ask: shallowRef(null)},
                decisionsStats: () => stats.value,
            });
        },
    });
    const wrapper = mount(Host, {
        attachTo: document.body,
        global: {
            stubs: {
                CausalNetPage: stub("CausalNetPage"),
                LedgerPage: stub("LedgerPage"),
                SecretsPage: stub("SecretsPage"),
                GoalsPage: stub("GoalsPage"),
                TimelinePage: stub("TimelinePage"),
                DecisionsPage: stub("DecisionsPage"),
            },
        },
    });
    return {wrapper, hub, state, stats, hosted, ran};
}

describe("CausalHubPage", () => {
    it("六页签支持 role=tablist/tab、方向键与 Home/End，并展示待定计数、到期圆点与读屏名", async () => {
        const {wrapper, stats, state} = mountHub({stats: {pending: 9, overdue: 2}});
        const tablist = wrapper.get('[role="tablist"][data-causal-hub-tabs]');
        const tabs = tablist.findAll('[role="tab"]');
        expect(tabs.map((item) => item.attributes("data-value"))).toEqual(["net", "ledger", "secrets", "goals", "timeline", "decisions"]);

        const decTab = wrapper.get('[data-causal-hub-tab="decisions"]');
        expect(decTab.attributes("aria-selected")).toBe("false");
        expect(decTab.attributes("aria-label")).toBe("待定与约束，9 条待定，含已到期项");
        expect(wrapper.get("[data-causal-decisions-badge]").text()).toBe("9");
        expect(wrapper.find("[data-causal-decisions-overdue]").exists()).toBe(true);

        // 无到期项时去掉圆点与“含已到期项”；0 条时隐藏徽标
        stats.value = {pending: 3, overdue: 0};
        await nextTick();
        expect(decTab.attributes("aria-label")).toBe("待定与约束，3 条待定");
        expect(wrapper.get("[data-causal-decisions-badge]").text()).toBe("3");
        expect(wrapper.find("[data-causal-decisions-overdue]").exists()).toBe(false);

        stats.value = {pending: 0, overdue: 0};
        await nextTick();
        expect(decTab.attributes("aria-label")).toBe("待定与约束，0 条待定");
        expect(wrapper.find("[data-causal-decisions-badge]").exists()).toBe(false);

        // 键盘漫游：End 到待定与约束，ArrowRight 绕回因果网，ArrowLeft 回到待定与约束，Home 回因果网
        await tablist.trigger("keydown", {key: "End"});
        await nextTick();
        expect(state.tab).toBe("decisions");
        expect(decTab.attributes("aria-selected")).toBe("true");
        expect(wrapper.find('[data-causal-hub-pane="decisions"]').exists()).toBe(true);
        expect(document.activeElement).toBe(decTab.element);

        await tablist.trigger("keydown", {key: "ArrowRight"});
        await nextTick();
        expect(state.tab).toBe("net");
        expect(document.activeElement).toBe(wrapper.get('[data-causal-hub-tab="net"]').element);

        await tablist.trigger("keydown", {key: "ArrowLeft"});
        await nextTick();
        expect(state.tab).toBe("decisions");

        await tablist.trigger("keydown", {key: "Home"});
        await nextTick();
        expect(state.tab).toBe("net");

        wrapper.unmount();
    });

    it("命令切到待定与约束时页签行不被顶掉，点双视图可切回因果网并触发动作", async () => {
        const {wrapper, hub, state, ran} = mountHub();
        expect(hub.show("decisions")).toBe(true);
        await nextTick();
        expect(state.tab).toBe("decisions");
        expect(hub.front.value).toBe("decisions");
        expect(wrapper.find('[role="tablist"]').exists()).toBe(true);
        expect(wrapper.find('[data-causal-hub-pane="decisions"]').exists()).toBe(true);

        const dualBtn = wrapper.get('[data-scene-action="dual-view"]');
        expect(dualBtn.text()).toBe("双视图");
        expect(dualBtn.attributes("aria-label")).toBe("全书剧情双视图：与章节编排并排对照");
        await dualBtn.trigger("click");
        expect(ran).toEqual(["dual-view"]);

        // 模拟 openDualView 先切回因果网
        expect(hub.show("net")).toBe(true);
        await nextTick();
        expect(state.tab).toBe("net");
        expect(hub.front.value).toBe("net");

        wrapper.unmount();
    });
});
