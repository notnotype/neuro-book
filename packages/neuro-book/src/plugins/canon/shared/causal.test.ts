import {describe, expect, it} from "bun:test";
import type {Placement, StoryChange} from "@notnotype/nb-canon/schema";

import {computeCausalHints} from "./causal";

function beat(id: string, at: Placement, extra: Partial<StoryChange> = {}): StoryChange {
    return {
        id,
        kind: "written",
        text: id,
        at,
        told: [],
        involves: [],
        lines: [],
        links: [],
        patches: [],
        status: "active",
        by: {kind: "author"},
        ...extra,
    };
}

describe("computeCausalHints", () => {
    it("互斥三类待收编分类准确，前史与日常独立拍不进未接因，undone 前因归入 danglingCauses", () => {
        const changes: StoryChange[] = [
            beat("c1", {kind: "prehistory", order: 1}),
            beat("c2", {kind: "chapter", chapter: "1", key: 10}), // unlinked
            beat("c3", {kind: "chapter", chapter: "1", key: 20}, {standalone: true}), // daily scene -> null
            beat("c4", {kind: "chapter", chapter: "1", key: 30}), // rootless (no causes, has effect c5)
            beat("c5", {kind: "chapter", chapter: "2", key: 10}, {causedBy: ["c4"]}), // dangling (written, has cause, no effects)
            beat("c6", {kind: "chapter", chapter: "2", key: 20}, {kind: "plan", causedBy: ["c1"]}), // plan tail -> null
            beat("c7", {kind: "chapter", chapter: "1", key: 5}, {status: "undone"}),
            beat("c8", {kind: "chapter", chapter: "2", key: 30}, {causedBy: ["c7"]}), // only undone cause -> unlinked + danglingCauses
        ];
        const hints = computeCausalHints(changes, ["1", "2"]);
        expect(hints.unlinked).toEqual(["c2", "c8"]);
        expect(hints.rootless).toEqual(["c4"]);
        expect(hints.dangling).toEqual(["c5"]);
        expect(hints.byId.get("c1")?.inbox).toBeNull();
        expect(hints.byId.get("c3")?.inbox).toBeNull();
        expect(hints.byId.get("c6")?.inbox).toBeNull();
        expect(hints.byId.get("c8")?.danglingCauses).toEqual(["c7"]);
        expect(hints.byId.has("c7")).toBe(false);
        // 确认三桶严格互斥。
        const all = [...hints.unlinked, ...hints.rootless, ...hints.dangling];
        expect(new Set(all).size).toBe(all.length);
    });

    it("按内核全序（安放 + 修订版本 + id）判倒置；未排章与原章已移出不判倒置", () => {
        const changes: StoryChange[] = [
            beat("c1", {kind: "chapter", chapter: "2", key: 10}),
            beat("c2", {kind: "chapter", chapter: "1", key: 90}, {causedBy: ["c1"]}), // 跨章倒置
            beat("c3", {kind: "chapter", chapter: "1", key: 10}, {causedBy: ["c4"]}), // 同章同 key，按版本决胜：c3(v1) < c4(v2) -> 倒置
            beat("c4", {kind: "chapter", chapter: "1", key: 10}),
            beat("c5", {kind: "unscheduled"}, {causedBy: ["c1"]}), // 未排章不判倒置
            beat("c6", {kind: "chapter", chapter: "99", key: 1}, {causedBy: ["c1"]}), // 原章已移出不判倒置
            beat("c7", {kind: "chapter", chapter: "1", key: 1}, {causedBy: ["c5"]}), // 前因未排章不判倒置
        ];
        const versions = new Map([["c3", 1], ["c4", 2]]);
        const hints = computeCausalHints(changes, ["1", "2"], versions);
        expect(hints.inverted).toEqual(["c2", "c3"]);
        expect(hints.byId.get("c2")?.inversions).toEqual([{causeId: "c1", causeAt: {kind: "chapter", chapter: "2", key: 10}, selfAt: {kind: "chapter", chapter: "1", key: 90}}]);
        expect(hints.byId.get("c5")?.inversions).toEqual([]);
        expect(hints.byId.get("c6")?.inversions).toEqual([]);
        expect(hints.byId.get("c7")?.inversions).toEqual([]);
    });
});
