/** 人物关系图上每条线的走法，与线上的字放在哪：字不互相盖住，也不盖住头像、名字，不出框（docs/specs/plot/author-ui.md 输出 37）。纯计算。 */

import {MAP_WIDTH} from "./chapter-people";
import type {MapSpot} from "./chapter-people";

export interface Point {
    readonly x: number;
    readonly y: number;
}
/** 一条线：二次曲线的起点、弯处、终点。 */
export interface Curve {
    readonly start: Point;
    readonly bend: Point;
    readonly end: Point;
}

const LABEL_SIZE = 10.2;
const LABEL_HEIGHT = 19;
/** 再长也写不下：超过的截断，全文在点开的那一块里。 */
const LABEL_MAX = 132;
/** 两块字之间、字与头像之间至少空这么多。 */
const GAP = 3;
/** 选中的圈在圆外这么远。 */
const RING = 4.5;

const charWidth = (char: string, size: number): number => size * (/[·\s…]/u.test(char) ? 0.6 : /[「」“”]/u.test(char) ? 0.72 : /[\u0020-\u007e]/u.test(char) ? 0.6 : 1.02);
/** 字的宽度估出来就够用，宁可宽一点：不用等画好再量。 */
export const textWidth = (words: string, size: number): number => [...words].reduce((sum, char) => sum + charWidth(char, size), 0);
export const labelWidth = (words: string): number => Math.max(40, Math.ceil(textWidth(words, LABEL_SIZE) + 13));

function clipped(words: string, max: number): string {
    if (labelWidth(words) <= max) return words;
    const chars = [...words];
    while (chars.length > 1 && labelWidth(`${chars.join("")}…`) > max) chars.pop();
    return `${chars.join("")}…`;
}

/** 从一个人到另一个人的线：`curve` 是往一侧弯开多少。 */
export function curveOf(from: Point, to: Point, radius: number, curve: number): Curve {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const [ux, uy] = [(to.x - from.x) / length, (to.y - from.y) / length];
    const start = {x: from.x + ux * (radius + 3), y: from.y + uy * (radius + 3)};
    const end = {x: to.x - ux * (radius + 6), y: to.y - uy * (radius + 6)};
    return {start, end, bend: {x: (start.x + end.x) / 2 - uy * curve, y: (start.y + end.y) / 2 + ux * curve}};
}
const pointAt = ({start, bend, end}: Curve, t: number): Point => {
    const [a, b, c] = [(1 - t) ** 2, 2 * (1 - t) * t, t ** 2];
    return {x: a * start.x + b * bend.x + c * end.x, y: a * start.y + b * bend.y + c * end.y};
};

interface Box {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}
const boxAt = ({x, y}: Point, width: number, height: number): Box => ({left: x - width / 2, top: y - height / 2, right: x + width / 2, bottom: y + height / 2});
const overlaps = (a: Box, b: Box): boolean => a.left < b.right + GAP && b.left < a.right + GAP && a.top < b.bottom + GAP && b.top < a.bottom + GAP;
const inside = ({x, y}: Point, box: Box): boolean => x > box.left && x < box.right && y > box.top && y < box.bottom;

const NAME_SIZE = 11;
/** 圆外写名字的那一行，基线离圆心多远；让开选中时圆外的那一圈。 */
export const nameOffset = (spot: MapSpot, radius: number): number => (spot.above ? -(radius + 8) : radius + 16);

export interface LabelEdge {
    readonly key: string;
    readonly curve: Curve;
    /** 想写的字，从全到简；空的不写。 */
    readonly words: readonly string[];
}
export interface PlacedLabel extends Point {
    readonly text: string;
    readonly width: number;
}

/** 沿线挪到哪里；字总搭在自己的线上，看得出是哪一条的。 */
const ALONG = [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73, 0.2, 0.8] as const;
const ASIDE = [0, -5, 5, -9, 9] as const;
/** 试这么多次还没有更好的就用手上的：人多、每条都写时组合太多。 */
const TRIES = 6_000;

/**
 * 给每条要写字的线挑一处。先求全都写下、写得越全越好，再求离线的正中近、少压着别的线。实在放不下的那条不写（线照样点得开）。
 */
export function placeLabels(edges: readonly LabelEdge[], people: readonly {readonly name: string; readonly spot: MapSpot}[], radius: number, height: number): ReadonlyMap<string, PlacedLabel> {
    const discs = people.map(({spot}) => boxAt(spot, (radius + RING) * 2, (radius + RING) * 2));
    const names = people.map(({name, spot}) => boxAt({x: spot.x, y: spot.y + nameOffset(spot, radius) - 4}, textWidth(name, NAME_SIZE), NAME_SIZE + 2));
    const taken = [...discs, ...names];
    const lines = edges.map((edge) => ({key: edge.key, points: Array.from({length: 17}, (_, at) => pointAt(edge.curve, at / 16))}));

    interface Candidate {
        readonly label: PlacedLabel;
        readonly box: Box;
        readonly cost: number;
    }
    const wanted = edges.flatMap((edge) => {
        const texts = [...new Set(edge.words.filter((words) => words !== "").map((words) => clipped(words, LABEL_MAX)))];
        if (texts.length === 0) return [];
        const shortest = texts.at(-1)!;
        const candidates = [...texts, clipped(shortest, 58)].flatMap((words, brief) => {
            const width = labelWidth(words);
            return ALONG.flatMap((t) => ASIDE.flatMap((aside): Candidate[] => {
                const at = pointAt(edge.curve, t);
                const point = {x: Math.max(width / 2 + 2, Math.min(MAP_WIDTH - width / 2 - 2, at.x)), y: at.y + aside};
                const box = boxAt(point, width, LABEL_HEIGHT);
                // 被框边推开的也要还搭在线上。
                if (box.top < 2 || box.bottom > height - 2 || at.x < box.left || at.x > box.right || taken.some((other) => overlaps(box, other))) return [];
                const crossed = lines.filter((line) => line.key !== edge.key && line.points.some((dot) => inside(dot, box))).length;
                return [{label: {...point, text: words, width}, box, cost: brief * 60 + Math.abs(t - 0.5) * 50 + Math.abs(aside) + Math.abs(point.x - at.x) * 0.5 + crossed * 14}];
            }));
        }).sort((a, b) => a.cost - b.cost);
        return [{key: edge.key, candidates}];
    }).sort((a, b) => a.candidates.length - b.candidates.length);

    /** 一条不写比怎么挤着写都差。 */
    const MISSING = 1_000;
    let best: {readonly cost: number; readonly chosen: ReadonlyArray<readonly [string, Candidate]>} = {cost: Number.POSITIVE_INFINITY, chosen: []};
    let tries = 0;
    const search = (at: number, cost: number, chosen: ReadonlyArray<readonly [string, Candidate]>): void => {
        if (cost >= best.cost) return;
        const next = wanted[at];
        if (next === undefined) {
            best = {cost, chosen};
            return;
        }
        for (const candidate of next.candidates) {
            if (cost + candidate.cost >= best.cost || (tries += 1) > TRIES) break;
            if (!chosen.some(([, other]) => overlaps(candidate.box, other.box))) search(at + 1, cost + candidate.cost, [...chosen, [next.key, candidate]]);
        }
        if (tries <= TRIES || best.cost === Number.POSITIVE_INFINITY) search(at + 1, cost + MISSING, chosen);
    };
    search(0, 0, []);
    return new Map(best.chosen.map(([key, {label}]) => [key, label]));
}
