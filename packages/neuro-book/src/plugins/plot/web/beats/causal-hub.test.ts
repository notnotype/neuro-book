import {expect, test} from "bun:test";
import {shallowRef} from "vue";

import {createCausalHub} from "./causal-hub";

test("只在因果景里接下要去的页签；页面取走以后不再重复换", () => {
    const scene = shallowRef(false);
    const hub = createCausalHub({hosted: () => scene.value});
    expect(hub.show("secrets")).toBe(false);
    expect(hub.take()).toBeNull();
    scene.value = true;
    expect(hub.show("secrets")).toBe(true);
    expect(hub.show("goals")).toBe(true);
    expect(hub.take()).toBe("goals");
    expect(hub.take()).toBeNull();
});
