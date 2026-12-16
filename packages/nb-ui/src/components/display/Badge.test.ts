import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";

import Badge from "./Badge.vue";

describe("Badge 的分类色", () => {
    it("color 写进四个外观变量，盖过 tone", () => {
        const wrapper = mount(Badge, {props: {color: "#9f6202", tone: "danger"}, slots: {default: "赭石"}});
        const style = wrapper.attributes("style") ?? "";
        for (const name of ["--nb-badge-tone:", "--nb-badge-tone-bg", "--nb-badge-tone-solid", "--nb-badge-tone-border"]) expect(style).toContain(name);
        expect(style).toContain("#9f6202");
    });

    it("给了 color 而没写 variant 时缺省 soft，写了 solid 就是 solid", () => {
        expect(mount(Badge, {props: {color: "#9f6202"}}).classes()).toContain("nb-badge--soft");
        expect(mount(Badge, {props: {color: "#9f6202", variant: "solid"}}).classes()).toContain("nb-badge--solid");
    });

    it("没给 color 时缺省仍是 solid，不写内联样式", () => {
        const wrapper = mount(Badge, {props: {tone: "success"}});
        expect(wrapper.classes()).toContain("nb-badge--solid");
        expect(wrapper.attributes("style")).toBeUndefined();
    });
});
