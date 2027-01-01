import {expect, test} from "bun:test";
import {shallowRef} from "vue";

import {createCausalHub} from "./causal-hub";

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
