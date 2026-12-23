/** 图鉴墙的排法（`GalleryPage.md`）。 */

import {describe, expect, test} from "bun:test";

import type {CatalogItem} from "../../entry-catalog";
import {GALLERY_LOOK, galleryLayout} from "./gallery";

const item = (name: string, kind: string, changes: number, latest: string | null = null): CatalogItem => ({id: name, name, kind, changes, latest, first: latest, aliases: [], summary: "", parent: null, appeared: true, volumes: new Set(), perVolume: [], companions: []});
const items = [item("书店", "地点", 1, "c9"), item("林晚", "人物", 5, "c2"), item("老周", "人物", 0), item("钟楼", "地点", 4, "c1")];
const order = new Map([["c1", 0], ["c2", 1], ["c9", 8]]);
const names = (look = {}, links: ReadonlyMap<string, number> | null = null) => {
    const layout = galleryLayout(items, {...GALLERY_LOOK, ...look}, ["人物", "地点"], order, links);
    return {featured: layout.featured.map((entry) => entry.name), sections: layout.sections.map((section) => [section.kind, ...section.items.map((entry) => entry.name)])};
};

describe("图鉴墙", () => {
    test("牵涉剧情最多的两份上展签，不在下面再列一遍；其余按类分段", () => {
        expect(names()).toEqual({featured: ["林晚", "钟楼"], sections: [["人物", "老周"], ["地点", "书店"]]});
    });
    test("只看一类或只看牵着伏笔的时没有展签；换排序只动段里的先后", () => {
        expect(names({kind: "地点"})).toEqual({featured: [], sections: [["地点", "钟楼", "书店"]]});
        expect(names({kind: "地点", sort: "latest"}).sections).toEqual([["地点", "书店", "钟楼"]]);
        expect(names({foreshadowed: true}, new Map([["老周", 1]]))).toEqual({featured: [], sections: [["人物", "老周"]]});
    });
    test("牵涉过剧情的不到两份：不设展签", () => {
        expect(galleryLayout(items.map((entry) => ({...entry, changes: 0})), GALLERY_LOOK, [], order, null).featured).toEqual([]);
    });
});
