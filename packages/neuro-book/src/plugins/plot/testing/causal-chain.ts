/**
 * 因果网排版的大图样本：没有分场景、因果基本连成一整片的一条主线，大小随拍数。只造 `BeatState`，不含断言。
 *
 * 1565 拍时交给 elkjs 约 3600 个节点、3700 条线，和 issue #286 那部作品同一个量级：每拍接一条近处的前因，多数拍另接
 * 一条 12 列以外的前因（排版时变成两头的引用节点）。种子固定，同样的拍数每次得到同一张图。
 */

import {GREGORIAN} from "@notnotype/nb-time";

import type {Beat, BeatCause, BeatState} from "../web/beats/story-beat-model";
import {seeded} from "./random-edits";

export function causalChainState(beatCount: number): BeatState {
    const random = seeded(286);
    const idOf = (index: number): string => `b${String(index)}`;
    const beats = Array.from({length: beatCount}, (_, index): Beat => {
        const causes = new Set<number>();
        if (index > 0) causes.add(Math.max(0, index - 1 - random(4)));
        if (index > 40 && random(100) < 88) causes.add(random(index - 20));
        // 少数拍再接一条近处的：整张图不是一棵树，排版要拆环、也有线交叉
        if (index > 12 && random(100) < 10) causes.add(index - 5 - random(7));
        return {
            id: idOf(index),
            text: `第 ${String(index + 1)} 拍`,
            certainty: "settled",
            worldId: "main",
            at: (index + 1) * 1024,
            when: [],
            causes: [...causes].map((cause): BeatCause => ({beatId: idOf(cause)})),
            tags: [],
            participants: [],
            canonChanges: [],
        };
    });
    return {
        bookTitle: "长因果链",
        worlds: [{id: "main", name: "主线", parentId: null, forkBeatId: null}],
        volumes: [],
        chapters: [],
        perspectives: [],
        tags: [],
        scenes: [],
        beats,
        tellings: [],
        decisions: [],
        time: {calendar: GREGORIAN},
    };
}
