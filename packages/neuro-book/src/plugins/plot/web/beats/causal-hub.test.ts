import {expect, test} from "bun:test";
import {shallowRef} from "vue";

import {createCausalHub, openCausalDecisions} from "./causal-hub";

test("只在因果景里接下要去的页签（含第六页签待定与约束）；页面取走以后不再重复换", () => {
    const scene = shallowRef(false);
    const hub = createCausalHub({hosted: () => scene.value});
    expect(hub.show("secrets")).toBe(false);
    expect(hub.show("decisions")).toBe(false);
    expect(hub.take()).toBeNull();
    scene.value = true;
    expect(hub.show("secrets")).toBe(true);
    expect(hub.show("decisions")).toBe(true);
    expect(hub.take()).toBe("decisions");
    expect(hub.take()).toBeNull();
    expect(hub.show("net")).toBe(true);
    expect(hub.take()).toBe("net");
});

test("打开待定与约束：编排景先切到因果景再落第六页签，因果景直接切页签，写作/设定与 IDE 不切场景", async () => {
    const scene = shallowRef<"arrange" | "causal" | "writing" | "canon" | "ide">("arrange");
    const hub = createCausalHub({hosted: () => scene.value === "causal"});
    const log: string[] = [];

    const run = async () => openCausalDecisions({
        inArrangeScene: () => scene.value === "arrange",
        selectCausalScene: async () => {
            log.push("select:causal");
            scene.value = "causal";
            return {ok: true as const, value: null};
        },
        openTable: async () => {
            const target = hub.show("decisions") ? "causal-net" : "decisions-page";
            log.push(`open:${target}:${hub.take() ?? "none"}`);
            return {ok: true as const, value: null};
        },
    });

    // 编排景：切场景到因果景，再落到第六页签
    await run();
    expect(scene.value).toBe("causal");
    expect(log).toEqual(["select:causal", "open:causal-net:decisions"]);

    // 因果景：不重复切场景，直接落到第六页签
    log.length = 0;
    await run();
    expect(log).toEqual(["open:causal-net:decisions"]);

    // 写作、设定与 IDE 模式：不切场景，照常开独立页
    for (const mode of ["writing", "canon", "ide"] as const) {
        log.length = 0;
        scene.value = mode;
        await run();
        expect(scene.value).toBe(mode);
        expect(log).toEqual(["open:decisions-page:none"]);
    }

    // 切场景失败时中止，不继续打开独立页覆盖编排舞台
    log.length = 0;
    scene.value = "arrange";
    const failed = await openCausalDecisions({
        inArrangeScene: () => true,
        selectCausalScene: async (): Promise<{ok: true} | {ok: false; code: string}> => ({ok: false, code: "unavailable"}),
        openTable: async () => {
            log.push("should-not-run");
            return {ok: true as const};
        },
    });
    expect(failed.ok).toBe(false);
    expect(log).toEqual([]);
});
