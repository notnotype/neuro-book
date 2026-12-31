/**
 * 正文标记的配色（docs/specs/workbench/prose-marks.md 的“画法与配色”）：内置的两套、作者改过与存下的颜色怎么合成一份，以及合成以后交给
 * 样式的变量。纯函数，正文、随手开关的弹层与设置页的样张用同一份，三处不会画得不一样。
 */

import {composite, contrast, formatColor, mix, parseColor} from "nbook/ui/theme/color";

/** 谁铺底：`speechWash` 对话铺底、设定名词换字色；`nameWash` 反过来。 */
export type MarkMethod = "speechWash" | "nameWash";
/** 光标不在的段落底色退到几成。 */
export type MarkRest = "same" | "soft" | "faint";
export type MarkSide = "light" | "dark";

export const MARK_METHODS: ReadonlyArray<MarkMethod> = ["speechWash", "nameWash"];
export const MARK_RESTS: ReadonlyArray<MarkRest> = ["same", "soft", "faint"];
export const MARK_SIDES: ReadonlyArray<MarkSide> = ["light", "dark"];

/** 按类分色的四类，先后就是界面上的先后。 */
export const MARK_KINDS = ["person", "place", "organization", "thing"] as const;
/** 一套配色在一种明暗下的全部颜色。对话与设定名词在两种画法里一处是底、一处是字，要的深浅不同，各记各的。 */
export const MARK_SLOTS = ["speechWash", "nameInk", "speechInk", "nameWash", ...MARK_KINDS] as const;
export type MarkSlot = (typeof MARK_SLOTS)[number];
export type MarkColors = Readonly<Record<MarkSlot, string>>;
/** 对话与设定名词各有多浓，百分数。 */
export interface MarkStrength {
    readonly speech: number;
    readonly name: number;
}
/** 在一套配色上改过的颜色；`strength` 只在换走以后才有，记着离开时调到多浓，正在用的那一套看 `MarkLook` 的两个数。 */
export type MarkTweaks = Readonly<Partial<Record<MarkSide, Readonly<Partial<Record<MarkSlot, string>>>>>> & {readonly strength?: MarkStrength};

export interface MarkScheme {
    readonly id: string;
    /** 作者自己存的才有；内置的名字在目录里。 */
    readonly name?: string;
    readonly light: MarkColors;
    readonly dark: MarkColors;
    /** 存下时的浓淡；没有的（内置的）是 100。 */
    readonly strength?: MarkStrength;
}

/** 设置里存着的全部外观。 */
export interface MarkLook {
    readonly method: MarkMethod;
    readonly scheme: string;
    /** 在哪套配色上改过什么，按配色的 id 记：换走再换回来，改过的还在。 */
    readonly tweaks: Readonly<Record<string, MarkTweaks>>;
    /** 作者存下的几套。 */
    readonly own: ReadonlyArray<MarkScheme & {readonly name: string}>;
    /** 正在用的这一套的浓淡，百分数。 */
    readonly speech: number;
    readonly name: number;
    readonly byKind: boolean;
    readonly rest: MarkRest;
}

export const STRENGTH_MIN = 60;
export const STRENGTH_MAX = 140;
export const STRENGTH_STEP = 5;
export const MAX_OWN_SCHEMES = 12;
export const MAX_SCHEME_NAME = 12;

/** 四类的颜色两套共用：选色时它们出自同一批小样，放在哪一套里都合得来。 */
const KIND_LIGHT = {person: "#a63829", place: "#8c5a12", organization: "#7a468c", thing: "#406b4c"} as const;
const KIND_DARK = {person: "#eb8a76", place: "#e0b35a", organization: "#cc95de", thing: "#8ec29d"} as const;

/**
 * 开发者从小样里选定的两套（w00076 t21 `marks-palette-r4` 的 03、05）：`speechWash`、`nameInk` 是稿上的原值。另一种画法的两个由它们
 * 推出：底就用同一种底；整句换字色时字多，取比名词沉一档的同一种颜色，免得一页对话红成一片。
 */
export const BUILTIN_SCHEMES: ReadonlyArray<MarkScheme> = [
    {
        id: "cinnabar",
        light: {speechWash: "#bd9276", nameInk: "#a63829", speechInk: "#8f3f30", nameWash: "#bd9276", ...KIND_LIGHT},
        dark: {speechWash: "#d4a38c", nameInk: "#eb8a76", speechInk: "#e39d8b", nameWash: "#d4a38c", ...KIND_DARK},
    },
    {
        id: "amber",
        light: {speechWash: "#b89f72", nameInk: "#8c5a12", speechInk: "#7a5218", nameWash: "#b89f72", ...KIND_LIGHT},
        dark: {speechWash: "#cfb482", nameInk: "#e0b35a", speechInk: "#d9b672", nameWash: "#cfb482", ...KIND_DARK},
    },
];

export const DEFAULT_LOOK: MarkLook = {method: "speechWash", scheme: "cinnabar", tweaks: {}, own: [], speech: 100, name: 100, byKind: false, rest: "soft"};

/** 正文的纸色与字色：主题缺省的那一套。只用来判断看不看得清、画另一种明暗的样张，正文自己用主题的。 */
export const PAPER: Readonly<Record<MarkSide, {readonly paper: string; readonly text: string}>> = {
    light: {paper: "#fffef8", text: "#1f1d1a"},
    dark: {paper: "#26231f", text: "#ede7dc"},
};

const QUIET: Readonly<Record<MarkSide, string>> = {light: "#615b52", dark: "#a8a094"};
/** 足色时底色有多浓（百分数）。名词底块小，同样的浓度看着淡，浓一点；按类分色时底取的是字的颜色，本来就深，淡一点。 */
const WASH: Readonly<Record<MarkSide, {readonly speech: number; readonly name: number; readonly kind: number; readonly max: number}>> = {
    light: {speech: 19, name: 27, kind: 15, max: 38},
    dark: {speech: 14, name: 22, kind: 20, max: 35},
};
const REST: Readonly<Record<MarkRest, number>> = {same: 1, soft: 0.82, faint: 0.6};

export const schemesOf = (look: MarkLook): ReadonlyArray<MarkScheme> => [...BUILTIN_SCHEMES, ...look.own];
/** 指着的那一套不在了（删掉了、手改设置写错了）时退回缺省的。 */
export const activeScheme = (look: MarkLook): MarkScheme => schemesOf(look).find(({id}) => id === look.scheme) ?? BUILTIN_SCHEMES[0]!;
export const colorsOf = (look: MarkLook, side: MarkSide, scheme: MarkScheme = activeScheme(look)): MarkColors => ({...scheme[side], ...look.tweaks[scheme.id]?.[side]});
const FULL: MarkStrength = {speech: 100, name: 100};
/** 一套配色没调过时的浓淡：自己存的是存下时的那样，内置的是 100。 */
export const strengthOfScheme = (scheme: MarkScheme): MarkStrength => scheme.strength ?? FULL;
/** 一套配色此刻的浓淡：正在用的看设置里的两个数，别的看上次离开时调到哪。 */
const strengthIn = (look: MarkLook, scheme: MarkScheme): MarkStrength => (scheme.id === activeScheme(look).id ? {speech: look.speech, name: look.name} : look.tweaks[scheme.id]?.strength ?? strengthOfScheme(scheme));
const sameStrength = (a: MarkStrength, b: MarkStrength): boolean => a.speech === b.speech && a.name === b.name;
/** 颜色或浓淡和这套配色本来的不一样。 */
export const isTweaked = (look: MarkLook, scheme: MarkScheme = activeScheme(look)): boolean => MARK_SIDES.some((side) => Object.keys(look.tweaks[scheme.id]?.[side] ?? {}).length > 0) || !sameStrength(strengthIn(look, scheme), strengthOfScheme(scheme));
/** 此刻的画法里，对话与设定名词各用哪个颜色。 */
export const slotsOf = (method: MarkMethod): {readonly speech: MarkSlot; readonly name: MarkSlot} => (method === "speechWash" ? {speech: "speechWash", name: "nameInk"} : {speech: "speechInk", name: "nameWash"});
/** 这个颜色此刻是不是当底色用。 */
export const isWash = (method: MarkMethod, slot: MarkSlot): boolean => slot === "speechWash" || slot === "nameWash" || (method === "nameWash" && slot !== "nameInk" && slot !== "speechInk");

const colorOf = (hex: string): NonNullable<ReturnType<typeof parseColor>> => parseColor(hex) ?? {r: 0, g: 0, b: 0, a: 1};

/** 字色的浓淡：往淡里走是朝正文的颜色靠，不是变透明；往浓里走是更鲜。 */
export function inkAt(hex: string, strength: number, text: string): string {
    if (strength === 100) return hex;
    if (strength < 100) return `color-mix(in srgb, ${hex} ${String(68 + 0.32 * strength)}%, ${text})`;
    const {r, g, b, a} = colorOf(hex);
    const grey = r * 0.299 + g * 0.587 + b * 0.114;
    const more = 1 + 0.18 * ((strength - 100) / (STRENGTH_MAX - 100));
    const push = (value: number): number => Math.min(255, Math.max(0, Math.round(grey + (value - grey) * more)));
    return formatColor({r: push(r), g: push(g), b: push(b), a});
}

const washAt = (percent: number, strength: number, max: number): string => `${String(Math.min(max, Math.round(percent * strength) / 100))}%`;

/**
 * 一种明暗下交给样式的变量（`web/parts/annotations/annotations.css` 用它们画）。只有铺底的那一样有浓度、只有换字色的那一样有字色：另一样的
 * 变量是 0% 或者不给，样式不用知道此刻是哪种画法。
 */
export function markVars(look: MarkLook, side: MarkSide, scheme: MarkScheme = activeScheme(look), text = "var(--text-main)"): Readonly<Record<string, string>> {
    const colors = colorsOf(look, side, scheme);
    const strength = strengthIn(look, scheme);
    const wash = WASH[side];
    const speechWash = look.method === "speechWash";
    const vars: Record<string, string> = {
        "--nb-mark-focus": String(REST[look.rest]),
        "--nb-mark-speech": colors.speechInk,
        "--nb-mark-speech-fill": colors.speechWash,
        "--nb-mark-speech-amount": speechWash ? washAt(wash.speech, strength.speech, wash.max) : "0%",
        "--nb-mark-name-amount": speechWash ? "0%" : washAt(look.byKind ? wash.kind : wash.name, strength.name, wash.max),
        // 长章里从简画时，名字和对话在同一个元素上：对话铺着底就不能给名字圆角。
        "--nb-mark-name-round": speechWash ? "0" : "1",
        "--nb-mark-quiet": QUIET[side],
        "--nb-mark-caution": formatColor(mix(colorOf(colors.nameInk), colorOf(QUIET[side]), 0.58)),
    };
    for (const tone of ["name", ...MARK_KINDS] as const) {
        const kind = look.byKind && tone !== "name" ? colors[tone] : null;
        vars[`--nb-mark-${tone}`] = kind ?? colors.nameInk;
        vars[`--nb-mark-${tone}-fill`] = kind ?? colors.nameWash;
        if (speechWash) vars[`--nb-mark-${tone}-text`] = inkAt(kind ?? colors.nameInk, strength.name, text);
    }
    if (speechWash) vars["--nb-mark-quote-text"] = `color-mix(in srgb, ${text} ${side === "light" ? "68%" : "72%"}, ${colors.speechWash})`;
    else vars["--nb-mark-speech-text"] = inkAt(colors.speechInk, strength.speech, text);
    return vars;
}

/** 写进页面的整份样式：亮暗各一段，换明暗时由选择器挑。 */
export function markStyleText(look: MarkLook): string {
    const block = (side: MarkSide): string => Object.entries(markVars(look, side)).map(([name, value]) => `${name}:${value}`).join(";");
    return `:root{${block("light")}}:root[data-nb-appearance="dark"]{${block("dark")}}`;
}

/** 正文要读得清的最低对比度（WCAG 对正文字号的要求）。 */
const READABLE = 4.5;

/** 这个颜色按此刻的浓淡用上去，字还读不读得清：换字色的比它和纸，铺底的比正文和铺了底的纸。 */
export function isReadable(look: MarkLook, side: MarkSide, slot: MarkSlot): boolean {
    const hex = colorOf(colorsOf(look, side)[slot]);
    const [paper, text] = [colorOf(PAPER[side].paper), colorOf(PAPER[side].text)];
    const strength = slot === "speechWash" || slot === "speechInk" ? look.speech : look.name;
    if (!isWash(look.method, slot)) return contrast(strength < 100 ? mix(hex, text, 0.32 - 0.0032 * strength) : hex, paper) >= READABLE;
    const wash = WASH[side];
    const percent = slot === "speechWash" ? wash.speech : slot === "nameWash" ? wash.name : wash.kind;
    return contrast(text, composite({...hex, a: Math.min(wash.max, (percent * strength) / 100) / 100}, paper)) >= READABLE;
}

/** 改一种颜色；`null` 或改回原来的颜色就是还原。 */
export function withColor(look: MarkLook, side: MarkSide, slot: MarkSlot, hex: string | null): Pick<MarkLook, "tweaks"> {
    const scheme = activeScheme(look);
    const {[slot]: _old, ...rest} = look.tweaks[scheme.id]?.[side] ?? {};
    const next = hex === null || hex.toLowerCase() === scheme[side][slot].toLowerCase() ? rest : {...rest, [slot]: hex.toLowerCase()};
    return {tweaks: withTweaks(look, scheme.id, {...look.tweaks[scheme.id], [side]: next})};
}

/** 正在用的这套配色还原成本来的样子，颜色与浓淡一起。 */
export const withoutTweaks = (look: MarkLook): Pick<MarkLook, "tweaks" | "speech" | "name"> => ({tweaks: withTweaks(look, activeScheme(look).id, {}), ...strengthOfScheme(activeScheme(look))});

/**
 * 换用另一套。浓淡跟着配色走：离开的那一套记下调到了哪，换到的那一套拿回自己的。配色不在单子里时按缺省的算，不写进去。
 */
export function switchScheme(look: MarkLook, id: string): Pick<MarkLook, "scheme" | "tweaks" | "speech" | "name"> {
    const [from, to] = [activeScheme(look), activeScheme({...look, scheme: id})];
    if (from.id === to.id) return {scheme: to.id, tweaks: look.tweaks, speech: look.speech, name: look.name};
    const {strength: _left, ...colors} = look.tweaks[from.id] ?? {};
    const now = strengthIn(look, from);
    const tweaks = withTweaks(look, from.id, sameStrength(now, strengthOfScheme(from)) ? colors : {...colors, strength: now});
    const {strength: _back, ...rest} = tweaks[to.id] ?? {};
    return {scheme: to.id, tweaks: withTweaks({...look, tweaks}, to.id, rest), ...strengthIn(look, to)};
}

/** 空的不留：设置文件里只写真的改过的。 */
function withTweaks(look: Pick<MarkLook, "tweaks">, id: string, tweaks: MarkTweaks): MarkLook["tweaks"] {
    const {[id]: _old, ...others} = look.tweaks;
    const kept = Object.fromEntries(Object.entries(tweaks).filter(([, colors]) => Object.keys(colors).length > 0));
    return Object.keys(kept).length === 0 ? others : {...others, [id]: kept};
}

/** 这个名字能不能用；能用时为 null。`taken` 是已有的名字（内置的由调用方按当前语言给）。 */
export function schemeNameProblem(name: string, taken: ReadonlyArray<string>): "empty" | "long" | "taken" | null {
    const trimmed = name.trim();
    if (trimmed === "") return "empty";
    if ([...trimmed].length > MAX_SCHEME_NAME) return "long";
    return taken.includes(trimmed) ? "taken" : null;
}

/** 把此刻的颜色与浓淡存成一套并换用它；原来那套上的改动撤掉。 */
export function saveScheme(look: MarkLook, name: string): Pick<MarkLook, "own" | "scheme" | "tweaks"> {
    const used = new Set(schemesOf(look).map(({id}) => id));
    let number = look.own.length + 1;
    while (used.has(`own-${String(number)}`)) number += 1;
    const id = `own-${String(number)}`;
    return {own: [...look.own, {id, name: name.trim(), light: colorsOf(look, "light"), dark: colorsOf(look, "dark"), strength: {speech: look.speech, name: look.name}}], scheme: id, tweaks: withoutTweaks(look).tweaks};
}

/** 删掉自己存的一套；正在用的就是它时换回缺省的。 */
export function deleteScheme(look: MarkLook, id: string): Pick<MarkLook, "own" | "scheme" | "tweaks" | "speech" | "name"> {
    const next = look.scheme === id ? switchScheme(look, DEFAULT_LOOK.scheme) : {scheme: look.scheme, tweaks: look.tweaks, speech: look.speech, name: look.name};
    return {...next, own: look.own.filter((scheme) => scheme.id !== id), tweaks: withTweaks(next, id, {})};
}
