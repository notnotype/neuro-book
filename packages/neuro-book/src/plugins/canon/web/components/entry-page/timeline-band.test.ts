/**
 * 时光书签带的节点（`timeline-band.ts`）：只放变过的章、总放最初与最新一章与选着的那一章、计划里的章只在算上计划时出现、
 * 卷次快跳只在两卷以上时给。
 */

import {describe, expect, it} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../locales/zh-CN.json";
import {canonCatalogs} from "../../text";
import {activeNode, bandNodes} from "./timeline-band";
import type {BandChange} from "./timeline-band";

const text = boundText<typeof zhCN>(testTextPort("zh-CN", {"nbook.canon": canonCatalogs}), "nbook.canon");

const chapters = Array.from({length: 12}, (_, index) => ({id: `c${String(index + 1)}`, index: index + 1, title: null}));
const done = (chapter: string, words: string): BandChange => ({change: {text: words, status: "active", booked: true}, chapter});
const plan = (chapter: string, words: string): BandChange => ({change: {text: words, status: "active"}, chapter});
const base = {chapters, groups: [], position: "c12:end", planned: false};

describe("bandNodes", () => {
    it("只放这个条目变过的章（条数、最后一条的文字），另有最初与最新一章", () => {
        const {nodes} = bandNodes({...base, changes: [done("c3", "钟楼停摆"), done("c3", "搬去灰巷"), done("c8", "拆穿假印泥")]}, text);
        expect(nodes.map((node) => [node.label, node.count, node.note])).toEqual([
            ["最初", 0, ""],
            ["第 3 章", 2, "搬去灰巷"],
            ["第 8 章", 1, "拆穿假印泥"],
            ["第 12 章", 0, ""],
        ]);
        expect(nodes.map((node) => node.value)).toEqual(["initial", "c3:end", "c8:end", "c12:end"]);
    });

    it("撤销的、设想与还没发生的不算；计划里的章只在算上计划时放上来、标成计划", () => {
        const changes: BandChange[] = [
            done("c2", "订了蛋糕"),
            {change: {text: "撤掉的", status: "undone", booked: true}, chapter: "c4"},
            {change: {text: "只是设想", status: "active", certainty: "idea"}, chapter: "c5"},
            plan("c10", "父母早归"),
            {change: {text: "没讲过", status: "active", booked: true}},
        ];
        expect(bandNodes({...base, changes}, text).nodes.map((node) => node.label)).toEqual(["最初", "第 2 章", "第 12 章"]);
        const planned = bandNodes({...base, changes, planned: true}, text).nodes;
        expect(planned.map((node) => [node.label, node.planned, node.note])).toEqual([
            ["最初", false, ""],
            ["第 2 章", false, "订了蛋糕"],
            ["第 10 章", true, "父母早归"],
            ["第 12 章", false, ""],
        ]);
    });

    it("选着一章、没在那里变过时也放上它，带子上总有“当前”", () => {
        const {nodes} = bandNodes({...base, changes: [done("c3", "钟楼停摆")], position: "c6:start"}, text);
        expect(nodes.map((node) => node.label)).toEqual(["最初", "第 3 章", "第 6 章", "第 12 章"]);
        expect(activeNode(nodes, "c6:start")).toBe(2);
        expect(activeNode(nodes, "c6:end")).toBe(2);
        expect(activeNode(nodes, "initial")).toBe(0);
        expect(activeNode(nodes, "c9:end")).toBe(-1);
    });

    it("卷次快跳：最上一层的组是卷，指向这一卷在带子上的第一个节点；只有一卷时不给", () => {
        const groups = [
            {kind: "group" as const, title: "卷一", children: [{kind: "chapter" as const, id: "c1"}, {kind: "chapter" as const, id: "c2"}, {kind: "chapter" as const, id: "c3"}]},
            {kind: "group" as const, title: "卷二", children: [{kind: "group" as const, title: "上", children: [{kind: "chapter" as const, id: "c8"}]}, {kind: "chapter" as const, id: "c12"}]},
            {kind: "group" as const, title: "卷三（没有变动）", children: []},
        ];
        const {nodes, volumes} = bandNodes({...base, groups, changes: [done("c3", "钟楼停摆"), done("c8", "拆穿假印泥")]}, text);
        expect(volumes).toEqual([{title: "卷一", first: "c3:end"}, {title: "卷二", first: "c8:end"}]);
        expect(nodes.map((node) => node.volume)).toEqual([-1, 0, 1, 1]);
        expect(bandNodes({...base, groups: groups.slice(0, 1), changes: [done("c3", "钟楼停摆")]}, text).volumes).toEqual([]);
    });

    it("没有章时只有最初", () => {
        expect(bandNodes({chapters: [], groups: [], changes: [], position: "initial", planned: false}, text).nodes.map((node) => node.value)).toEqual(["initial"]);
    });
});
