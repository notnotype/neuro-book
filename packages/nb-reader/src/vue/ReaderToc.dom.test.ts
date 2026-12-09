/**
 * 目录的行为：当前章标记、点章与排序发出事件、卷的展开状态（宿主给初始，部件自己记之后的开合）。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import ReaderToc from "./ReaderToc.vue";
import type {ReaderVolumeGroup} from "./types";

type Props = InstanceType<typeof ReaderToc>["$props"];

const chapter = (id: string, title: string, wordCount = 3200) => ({id, title, wordCount, updatedAt: "2026-12-01"});

const GROUPS: readonly ReaderVolumeGroup[] = [
    {id: "v1", title: "卷一 青灯", chapters: [chapter("c1", "第一章"), chapter("c2", "第二章")]},
    {id: "v2", title: "卷二 寒潭", chapters: [chapter("c3", "第三章", 12000), chapter("c4", "第四章")]},
    {id: "v3", title: "卷三 归途", chapters: [chapter("c5", "第五章")]},
];

function toc(overrides: Partial<Props> = {}) {
    return mount(ReaderToc, {attachTo: document.body, props: {groups: GROUPS, currentChapterId: "c3", reversed: false, ...overrides}});
}

type Wrapper = ReturnType<typeof toc>;

const chapterIds = (wrapper: Wrapper) => wrapper.findAll("[data-reader-toc-chapter]").map((node) => node.attributes("data-reader-toc-chapter"));
const volumeOpen = (wrapper: Wrapper, id: string) => wrapper.get(`[data-reader-toc-volume="${id}"]`).attributes("data-volume-open");

describe("ReaderToc", () => {
    it("只有当前章带 aria-current，字数按当前语言格式化，章数写在顶部", () => {
        const wrapper = toc();
        expect(wrapper.findAll('[aria-current="page"]').map((node) => node.attributes("data-reader-toc-chapter"))).toEqual(["c3"]);
        expect(wrapper.get('[data-reader-toc-chapter="c3"]').text()).toContain("12,000");
        expect(wrapper.get(".nbr-toc__count").text()).toBe("共 5 章");
        wrapper.unmount();
    });

    it("点章发出章 id，点排序发出相反的 reversed", async () => {
        const wrapper = toc();
        await wrapper.get('[data-reader-toc-chapter="c4"]').trigger("click");
        expect(wrapper.emitted("select-chapter")).toEqual([["c4"]]);
        await wrapper.get('[data-reader-toc-action="toggle-order"]').trigger("click");
        expect(wrapper.emitted("update:reversed")).toEqual([[true]]);
        wrapper.unmount();
    });

    it("倒序时卷序与每卷内的章序一起翻，回到正序后恢复", async () => {
        const wrapper = toc();
        const volumeIds = () => wrapper.findAll("[data-reader-toc-volume]").map((node) => node.attributes("data-reader-toc-volume"));
        expect(volumeIds()).toEqual(["v1", "v2", "v3"]);

        await wrapper.setProps({reversed: true});
        expect(volumeIds()).toEqual(["v3", "v2", "v1"]);
        expect(chapterIds(wrapper)).toEqual(["c5", "c4", "c3", "c2", "c1"]);

        await wrapper.setProps({reversed: false});
        expect(chapterIds(wrapper)).toEqual(["c1", "c2", "c3", "c4", "c5"]);
        wrapper.unmount();
    });

    it("不给初始展开的卷时全部展开", () => {
        const wrapper = toc();
        expect(chapterIds(wrapper)).toEqual(["c1", "c2", "c3", "c4", "c5"]);
        wrapper.unmount();
    });

    it("宿主给了初始展开的卷：只有那些卷和当前章所在的卷展开，点卷标题可以开合并保持", async () => {
        const wrapper = toc({defaultExpandedVolumeIds: ["v3"]});
        expect(["v1", "v2", "v3"].map((id) => volumeOpen(wrapper, id))).toEqual(["false", "true", "true"]);
        expect(chapterIds(wrapper)).toEqual(["c3", "c4", "c5"]);

        await wrapper.get('[data-reader-toc-volume-toggle="v1"]').trigger("click");
        expect(volumeOpen(wrapper, "v1")).toBe("true");
        expect(chapterIds(wrapper)).toEqual(["c1", "c2", "c3", "c4", "c5"]);

        await wrapper.get('[data-reader-toc-volume-toggle="v3"]').trigger("click");
        expect(volumeOpen(wrapper, "v3")).toBe("false");
        wrapper.unmount();
    });

    it("当前章换到折叠的卷里时那一卷跟着展开；读者收起过的卷不被改回", async () => {
        const wrapper = toc({defaultExpandedVolumeIds: [], currentChapterId: "c1"});
        expect(["v1", "v2", "v3"].map((id) => volumeOpen(wrapper, id))).toEqual(["true", "false", "false"]);
        await wrapper.setProps({currentChapterId: "c5"});
        expect(volumeOpen(wrapper, "v3")).toBe("true");

        await wrapper.get('[data-reader-toc-volume-toggle="v3"]').trigger("click");
        expect(volumeOpen(wrapper, "v3")).toBe("false");
        await wrapper.setProps({currentChapterId: "c5", reversed: true});
        expect(volumeOpen(wrapper, "v3")).toBe("false");
        wrapper.unmount();
    });
});
