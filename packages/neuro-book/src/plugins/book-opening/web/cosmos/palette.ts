/**
 * 星海的插画用色。这些是画，不是界面：纸面上是赭石、古铜与淡墨，夜里是香槟金与月白；界面上的字、按钮与面板照旧用主题令牌。
 * 全部暖色，不用青蓝。
 */

import type {Biome, Tone} from "../seeds/genres";

export interface Ink {
    readonly stars: readonly string[];
    readonly core: string;
    readonly line: string;
    readonly gold: readonly [number, number, number];
    readonly pearl: readonly [number, number, number];
    readonly rose: string;
    readonly silver: string;
}

export const DAY: Ink = {
    stars: ["#A67229", "#6C5978", "#A8573B", "#7D6344"], core: "#FFFDF8", line: "146, 108, 52",
    gold: [162, 114, 48], pearl: [132, 102, 82], rose: "#A84E3E", silver: "#6A6578",
};

export const NIGHT: Ink = {
    stars: ["#F1D196", "#D9C8EE", "#EBB89C", "#DFCCB2"], core: "#FFF9ED", line: "221, 183, 120",
    gold: [232, 198, 134], pearl: [216, 198, 184], rose: "#E2A08E", silver: "#D6D8E8",
};

/** 口吻给星尘染的颜色：白天深一档才看得见。 */
export const TONE_TINT: Readonly<Record<Tone, {readonly day: readonly [number, number, number]; readonly night: readonly [number, number, number]; readonly strength: number}>> = {
    restrained: {day: [0.36, 0.35, 0.36], night: [0.82, 0.81, 0.8], strength: 0.62},
    brisk: {day: [0.78, 0.46, 0.08], night: [1, 0.78, 0.36], strength: 0.72},
    dark: {day: [0.45, 0.13, 0.16], night: [0.74, 0.3, 0.32], strength: 0.74},
    healing: {day: [0.8, 0.42, 0.36], night: [0.98, 0.76, 0.68], strength: 0.68},
    suspense: {day: [0.37, 0.27, 0.45], night: [0.72, 0.6, 0.82], strength: 0.7},
};

/** 画不出三维星球时，用三个颜色的渐变代替每种地貌。 */
export const BIOME_INK: Readonly<Record<Biome, {readonly rim: string; readonly light: string; readonly land: string; readonly deep: string}>> = {
    "cloud-isles": {rim: "232, 196, 132", light: "#BCA272", land: "#7A866C", deep: "#22303E"},
    "tidal-mist": {rim: "222, 206, 174", light: "#C2B49C", land: "#807A70", deep: "#1C2434"},
    "night-spire": {rim: "228, 182, 112", light: "#EAB058", land: "#2A2830", deep: "#12141E"},
    "amber-desert": {rim: "226, 162, 106", light: "#D49A62", land: "#985C3E", deep: "#36221C"},
    "frost-jade": {rim: "226, 196, 164", light: "#C0B8B0", land: "#947A76", deep: "#2E2634"},
};
