/**
 * ModuleList（同名 .md，docs/specs/canon/author-ui.md 输出 58）：三种分页各画什么、事件带什么、写不了与空着时怎样。
 */

import {mount, type VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import ModuleList from "./ModuleList.vue";
import {moduleListRows, type ModuleListShape} from "./module-list";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

function list(shape: ModuleListShape, value: unknown, editReason = ""): VueWrapper {
    const wrapper = mount(ModuleList, {props: {shape, rows: moduleListRows(shape, value), editReason}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("ModuleList", () => {
    it("物品栏：数量 1 与未知的按钮里不写字、读屏名照样写数量；别的写“×N”；点了发出这一项与按钮", async () => {
        const wrapper = list("bag", [{id: "b1", label: "魔杖", 数量: 1}, {id: "b2", label: "魔力结晶", 数量: 1200}, {id: "b3", label: "半块面包", 数量: null}]);
        expect(wrapper.findAll("[data-count]").map((button) => button.text())).toEqual(["", "×1,200", ""]);
        expect(wrapper.get("[data-count='b3']").attributes("aria-label")).toBe("半块面包的数量：未知");
        // 不写字的那两格，指着时（与没有悬停的设备上）淡出的是“×1”与“—”。
        expect([wrapper.get("[data-count='b1']").attributes("data-shown"), wrapper.get("[data-count='b3']").attributes("data-shown"), wrapper.get("[data-count='b2']").attributes("data-shown")]).toEqual(["×1", "—", undefined]);
        await wrapper.get("[data-count='b2']").trigger("click");
        const [[id, anchor]] = wrapper.emitted("count") as [[string, HTMLElement]];
        expect(id).toBe("b2");
        expect(anchor).toBe(wrapper.get("[data-count='b2']").element);
    });

    it("成员（组织）：名字是链接、发 open-entry，职位那一格发 edit，空着写“什么职位”；列表空着写“还没有成员”，添加写“添加成员”", async () => {
        const wrapper = list("members", [{id: "xia", label: "星瑕", 职位: "前成员"}, {id: "new", label: "新人", 职位: null}]);
        expect(wrapper.get("[data-edit-element='xia']").text()).toBe("前成员");
        expect(wrapper.get("[data-edit-element='new']").text()).toBe("什么职位");
        await wrapper.get("[data-open-entry='xia']").trigger("click");
        expect(wrapper.emitted("open-entry")).toEqual([["xia"]]);
        await wrapper.get("[data-edit-element='new']").trigger("click");
        expect(wrapper.emitted("edit")).toEqual([["new"]]);
        expect(wrapper.get("[data-list-add]").text()).toBe("添加成员");
        expect(list("members", []).get("[data-list-empty]").text()).toBe("还没有成员");
    });

    it("关系：对象名发 open-entry，关系那一格发 edit", async () => {
        const wrapper = list("rel", [{id: "jin", label: "星瑾", 关系: "妹妹"}]);
        await wrapper.get("[data-edit-element='jin']").trigger("click");
        expect(wrapper.emitted("edit")).toEqual([["jin"]]);
        await wrapper.get("[data-open-entry='jin']").trigger("click");
        expect(wrapper.emitted("open-entry")).toEqual([["jin"]]);
    });

    it("写不了时名字（关系格）、数量、更多与添加都不可用、悬停写原因；关系的对象链接照旧能点", async () => {
        const rel = list("rel", [{id: "jin", label: "星瑾", 关系: "妹妹"}], "先不算计划");
        const bag = list("bag", [{id: "b1", label: "魔杖", 数量: 2}], "先不算计划");
        for (const button of [rel.get("[data-edit-element='jin']"), rel.get("[data-more='jin']"), rel.get("[data-list-add]"), bag.get("[data-count='b1']"), bag.get("[data-edit-element='b1']")]) {
            expect(button.attributes("disabled")).toBeDefined();
            expect(button.attributes("title")).toBe("先不算计划");
        }
        await rel.get("[data-open-entry='jin']").trigger("click");
        expect(rel.emitted("open-entry")).toEqual([["jin"]]);
    });

    it("行尾“更多”里选“改”发 edit、选“去掉”发 remove，都带这一项", () => {
        const wrapper = list("skill", [{id: "s1", label: "回溯"}]);
        const menu = wrapper.findComponent({name: "DropdownMenu"});
        menu.vm.$emit("select", "edit");
        menu.vm.$emit("select", "remove");
        expect(wrapper.emitted("edit")).toEqual([["s1"]]);
        expect(wrapper.emitted("remove")).toEqual([["s1"]]);
    });

    it("空着时写这种分页的空态，添加按钮照旧在下面、写这种分页的叫法", () => {
        for (const [shape, empty, add] of [["skill", "还没有技能", "添加技能"], ["bag", "还没有随身物品", "添加物品"], ["rel", "还没有记下关系", "添加关系"]] as const) {
            const wrapper = list(shape, []);
            expect(wrapper.get("[data-list-empty]").text()).toBe(empty);
            expect(wrapper.get("[data-list-add]").text()).toBe(add);
        }
    });
});
