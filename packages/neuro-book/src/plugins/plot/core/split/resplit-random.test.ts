/**
 * 随便改粗纲再拆（docs/specs/plot/split.md 输出 4、5）：改、加、删、换、调换句子，中间作者随手动几条节拍，每次更新以后都核对一遍。
 *
 * 对不对由这里自己记账判断，不调用拆分的任何规则：每句话该有哪几条节拍、各动了哪些设定，写在 `FACTS` 里；作者做过什么，记在那一条上。
 * 模型是假的，照 `FACTS` 回话，用不用 `same` 随机。种子固定，改了拆分的规则时把 `SEEDS` 临时放大十倍再跑一遍。
 */

import {expect, test} from "bun:test";

import type {Patch} from "@notnotype/nb-canon/schema";

import {SAVINGS, splitWorld} from "../../testing/split-world";
import {chapter as placed, outlineTold} from "../../testing/world";
import {composeSetBeatPatches, composeSetBeatText} from "../beats/beats";
import {composeSetAsideItem} from "../beats/chapter-items";
import {composeDropPatch, composeKeepBeats, composeRemoveBeats, goneBeats} from "./compose";

const SEEDS = 40;
/** 放大跑时抓到过错的几个，一直留着。 */
const CAUGHT = [101, 145, 159, 535] as const;
const ROUNDS = 7;

type Slot = "陈屿存款" | "星瑕存款" | "陈屿样子" | "星瑕样子" | "星瑕对陈屿" | "陈屿对星瑕" | "星瑕知情" | "陈屿生死";
/** 一处变化：数加多少，或变成什么。 */
type Effect = {readonly slot: Slot; readonly add: number} | {readonly slot: Slot; readonly to: number | string};
interface Told {
    readonly text: string;
    readonly effects: readonly Effect[];
}
interface Wording {
    readonly sentence: string;
    readonly beats: readonly Told[];
}
/** 一件事的几种说法，只差一两个字；每件事用的词都不一样，换成另一件事时看得出不是同一句。 */
type Fact = readonly Wording[];

const HAN = {300: "三百", 500: "五百", 800: "八百", 2_000: "两千"} as const;
const SUMS = [300, 500, 800, 2_000] as const;
const paid = (words: (sum: string) => string, beat: (sum: string) => string, from: "陈屿存款" | "星瑕存款"): Fact => SUMS.map((sum) => ({
    sentence: words(HAN[sum]),
    beats: [{text: beat(HAN[sum]), effects: [{slot: from, add: -sum}, {slot: from === "陈屿存款" ? "星瑕存款" : "陈屿存款", add: sum}]}],
}));
const choice = (slot: Slot, values: readonly (readonly [string, string])[], words: (value: string) => string, beat: (value: string) => string): Fact => values.map(([said, to]) => ({sentence: words(said), beats: [{text: beat(said), effects: [{slot, to}]}]}));
const plain = (words: (value: string) => string, beat: (value: string) => string, values: readonly string[]): Fact => values.map((value) => ({sentence: words(value), beats: [{text: beat(value), effects: []}]}));

const ADDS: readonly Fact[] = [
    paid((sum) => `星瑕在巷口的便利店门前把${sum}块钱塞给陈屿`, (sum) => `星瑕在便利店外塞给陈屿${sum}块`, "星瑕存款"),
    paid((sum) => `陈屿趁着夜深人静的时候悄悄转给星瑕${sum}块`, (sum) => `陈屿半夜转账${sum}块给星瑕`, "陈屿存款"),
    paid((sum) => `下雨那会儿躲在屋檐下陈屿还给星瑕${sum}块`, (sum) => `陈屿躲雨时还了星瑕${sum}块`, "陈屿存款"),
    paid((sum) => `散席以后星瑕托掌柜的转交给陈屿${sum}块`, (sum) => `星瑕托掌柜转交陈屿${sum}块`, "星瑕存款"),
];
const TWO: readonly Fact[] = [
    ["然后", "接着", "随后"].map((then, at) => ({
        sentence: `星瑕又哭又闹${then}抓起外套摔门走进了风雪里`,
        beats: at === 2 ? [{text: "星瑕又哭又闹，抓起外套摔门走进了风雪里", effects: []}] : [{text: `星瑕又哭又闹（${then}）`, effects: []}, {text: `星瑕抓起外套摔门走进风雪（${then}）`, effects: []}],
    })),
    ([[300, "清早"], [500, "清早"], [300, "清晨"]] as const).map(([sum, when], at) => {
        const [first, second] = [{text: `陈屿${when}翻墙进了后院`, effects: []}, {text: `陈屿留给星瑕${HAN[sum]}块（${when}）`, effects: [{slot: "陈屿存款", add: -sum}, {slot: "星瑕存款", add: sum}]}] as const satisfies readonly Told[];
        return {sentence: `陈屿${when}翻墙进了后院又在石桌上留给星瑕${HAN[sum]}块`, beats: at === 2 ? [{text: `陈屿${when}翻墙进后院，留给星瑕${HAN[sum]}块`, effects: second.effects}] : [first, second]};
    }),
];
const PLAINS: readonly Fact[] = [
    plain((value) => `隔壁班的小胖${value}抱着篮球撞翻了整排自行车`, (value) => `小胖${value}撞翻自行车`, ["突然", "居然", "竟然"]),
    plain((value) => `一群野猫在旧仓库顶上${value}打架吵得谁也睡不着`, (value) => `野猫在仓库顶${value}打架`, ["整夜", "通宵", "半宿"]),
    plain((value) => `班主任宣布下周三${value}去郊外植树每人带一把铲子`, (value) => `班主任宣布${value}植树`, ["全体", "集体", "一起"]),
];
/** 谁在后面算谁的：只在不调换句子时用。 */
const SETS: readonly Fact[] = [
    choice("陈屿存款", [["一百", "100"], ["四百", "400"], ["九百", "900"]], (value) => `月底对账陈屿翻开账本一看存款只剩${value}块`, (value) => `月底陈屿存款只剩${value}`).map((wording) => ({...wording, beats: wording.beats.map((beat) => ({...beat, effects: beat.effects.map((effect) => ("to" in effect ? {...effect, to: Number(effect.to)} : effect))}))})),
    choice("星瑕样子", [["原身", "原身"], ["兔子", "兔子"]], (value) => `午夜钟声敲过以后星瑕浑身发光变成了${value}`, (value) => `午夜星瑕变成${value}`),
    choice("星瑕样子", [["兔子", "兔子"], ["原身", "原身"]], (value) => `星瑕喝下那碗苦药眨眼间化作${value}`, (value) => `星瑕喝药化作${value}`),
    choice("星瑕对陈屿", [["恋人", "恋人"], ["仇人", "仇人"], ["兄妹", "兄妹"]], (value) => `从山神庙出来那天起星瑕就和陈屿成了${value}`, (value) => `星瑕和陈屿从山神庙起成了${value}`),
    choice("陈屿对星瑕", [["师徒", "师徒"], ["盟友", "盟友"]], (value) => `陈屿当着全镇的人宣布同星瑕结为${value}`, (value) => `陈屿宣布同星瑕结为${value}`),
    choice("陈屿对星瑕", [["死敌", "死敌"], ["知己", "知己"]], (value) => `那封信烧掉之后陈屿彻底把星瑕看作${value}`, (value) => `信烧掉后陈屿把星瑕看作${value}`),
    choice("星瑕知情", [["怀疑", "suspects"], ["发现", "knows"]], (value) => `星瑕翻着档案室的旧卷宗${value}举报人就是陈屿`, (value) => `星瑕在档案室${value}举报人是谁`),
    choice("星瑕知情", [["确认", "knows"], ["怀疑", "suspects"]], (value) => `听完老校工那番话星瑕更加${value}举报的是陈屿`, (value) => `听完老校工的话星瑕${value}了`),
    choice("陈屿生死", [["咽气", "已故"], ["复活", "活着"]], (value) => `救护车鸣着笛开到三号桥的桥头时陈屿就${value}了`, (value) => `桥头陈屿${value}了`),
];

// ── 记账 ──

/** 一条该在的节拍。`frozen` 是作者动过的：粗纲怎么改都是现在这样。 */
interface Slip {
    id: string | null;
    text: string;
    effects: Effect[];
    frozen: boolean;
    /** 作者去掉过哪几处设定。 */
    without: Set<Slot>;
    /** 作者移出了本章：不许再回来。 */
    removed: boolean;
}
interface Line {
    readonly fact: Fact;
    wording: number;
    slips: Slip[];
    /** 作者改过一条以后并成了一条：旁边还留着作者那条，以后不再换说法。 */
    merged: boolean;
}

function random(seed: number) {
    let state = seed * 2_654_435_761;
    const next = (): number => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
    };
    const below = (count: number): number => Math.floor(next() * count);
    return {chance: (odds: number) => next() < odds, below, pick: <T>(all: readonly T[]): T => all[below(all.length)]!, shuffled: <T>(all: readonly T[]): T[] => [...all].map((item) => [next(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item)};
}

const START: Readonly<Record<Slot, number | string | null>> = {陈屿存款: SAVINGS, 星瑕存款: SAVINGS, 陈屿样子: "兔子", 星瑕样子: "兔子", 星瑕对陈屿: "同事", 陈屿对星瑕: null, 星瑕知情: null, 陈屿生死: "活着"};

function run(seed: number, merging = false): void {
    const {pick, chance, below, shuffled} = random(seed);
    const swaps = seed % 3 === 0;
    const world = splitWorld();
    const {w, chen, xia, secret, ctx, write, beats, read, row} = world;
    const unused = shuffled([...ADDS, ...TWO, ...PLAINS, ...(swaps ? [] : SETS)]);
    /** 粗纲里的几句。 */
    let lines: Line[] = [];
    /** 粗纲里没有了、还在节拍里的。 */
    let loose: Slip[] = [];
    const log: string[] = [];
    let authored = 0;

    const slipsNow = (): Slip[] => [...lines.flatMap((line) => line.slips), ...loose].filter((slip) => !slip.removed);
    const text = (): string => lines.map((line) => `${line.fact[line.wording]!.sentence}。`).join("");
    const take = (): Line | null => {
        const fact = unused.pop();
        return fact === undefined ? null : {fact, wording: below(fact.length), slips: [], merged: false};
    };
    const mergeable = ({slips}: Line): boolean => slips.length === 2 && slips.filter((slip) => slip.frozen).length === 1 && slips.every((slip) => !slip.removed && slip.without.size === 0);

    function editDraft(): void {
        const at = below(lines.length);
        const line = lines[at];
        const kind = lines.length < 3 ? "add" : pick(["edit", "edit", "edit", "add", "delete", "replace", "swap"] as const);
        const drop = (): void => void loose.push(...lines.splice(at, 1)[0]!.slips.filter((slip) => !slip.removed));
        if (kind === "edit" && line !== undefined) {
            // 作者改过两条里的一条、两条又并成一条时由 `merge` 记账；别的动法（移出、去掉过设定、都改过）算不清该归谁，条数不变才换说法。
            const touched = line.slips.some((slip) => slip.frozen || slip.removed || slip.without.size > 0);
            const options = line.fact.map((_wording, index) => index).filter((index) => index !== line.wording && (!touched || line.fact[index]!.beats.length === line.slips.length || (line.fact[index]!.beats.length === 1 && mergeable(line))));
            if (line.merged) options.length = 0;
            if (options.length === 0) return;
            line.wording = pick(options);
        } else if (kind === "add") {
            const made = take();
            if (made !== null) lines.splice(below(lines.length + 1), 0, made);
        } else if (kind === "delete") drop();
        else if (kind === "replace") {
            const made = take();
            drop();
            if (made !== null) lines.splice(at, 0, made);
        } else if (kind === "swap" && swaps) lines = shuffled(lines);
        log.push(`${kind} -> ${text()}`);
    }

    /** 每句该有哪几条：没动过的照现在的说法，作者动过的照旧。 */
    function account(): void {
        for (const line of lines) {
            const told = line.fact[line.wording]!.beats;
            if (!line.merged && told.length === 1 && mergeable(line)) merge(line, told[0]!);
            if (line.merged) continue;
            if (line.slips.length !== told.length) line.slips = told.map(() => ({id: null, text: "", effects: [], frozen: false, without: new Set<Slot>(), removed: false}));
            for (const [at, slip] of line.slips.entries()) {
                if (slip.frozen || slip.removed) continue;
                slip.text = told[at]!.text;
                slip.effects = told[at]!.effects.filter((effect) => !slip.without.has(effect.slot));
            }
        }
    }

    /**
     * 作者改过的那条照旧；另一条换成并好的说法，粗纲写着的数里去掉作者那条已经记着的一处，同一笔钱只算一次。认成作者那条说的也行，那时
     * 另一条照旧，但它身上不能有数：粗纲现在的数没有人记。
     */
    function merge(line: Line, told: Told): void {
        const [mine, other] = [line.slips.find((slip) => slip.frozen)!, line.slips.find((slip) => !slip.frozen)!];
        line.merged = true;
        log.push(`并成一条，作者改过的是 ${mine.text}`);
        if (beats().some((beat) => beat.text === told.text)) {
            other.text = told.text;
            other.effects = told.effects.filter((effect) => !mine.effects.some(({slot}) => slot === effect.slot));
        } else expect(other.effects, log.join("\n")).toEqual([]);
        other.frozen = true;
    }

    function update(): void {
        const draft = text();
        const pending = new Set(world.pending(draft));
        if (pending.size > 0) {
            // 每句一段：句子里没有逗号。
            const known = beats().map((beat) => beat.text);
            const reply = lines.flatMap((line, at) => {
                if (!pending.has(at)) return [];
                const before = line.slips.filter((slip) => !slip.removed && known.includes(slip.text));
                return line.fact[line.wording]!.beats.map((beat, nth) => ({
                    from: [at + 1, at + 1], text: beat.text, people: ["$陈屿", "$林星瑕"], ...claim(beat.effects),
                    ...(before.length === line.fact[line.wording]!.beats.length && chance(0.4) ? {same: `@${before[nth]!.text}@`} : {}),
                }));
            });
            world.split(draft, reply);
        }
        account();
        check("更新以后", loose);
        expect(world.pending(draft), log.join("\n")).toEqual([]);
        const gone = goneBeats(w.view(), "ch1", draft).map(({change}) => change.id);
        const asked = loose.filter((slip) => slip.id !== null && gone.includes(slip.id));
        if (gone.length > 0) {
            const keep = chance(0.3);
            write(keep ? composeKeepBeats(ctx(), gone) : composeRemoveBeats(ctx(), {chapter: "ch1", beats: gone}));
            if (keep) for (const slip of asked) slip.frozen = true;
            else loose = loose.filter((slip) => !asked.includes(slip));
            log.push(keep ? "留着" : "移出");
            check("答完留不留以后", loose);
        }
        // 问过的都答完了：剩下的只有以前说留着的。
        expect(loose.every((slip) => slip.frozen)).toBe(true);
    }

    function check(when: string, extra: readonly Slip[]): void {
        const wanted = [...lines.flatMap((line) => line.slips), ...extra].filter((slip) => !slip.removed);
        const now = beats();
        const where = `种子 ${String(seed)} ${when}\n${log.join("\n")}`;
        expect(now.map((beat) => beat.text).sort(), where).toEqual(wanted.map((slip) => slip.text).sort());
        for (const slip of wanted) {
            const beat = now.find((item) => item.text === slip.text)!;
            if (slip.id !== null) expect(beat.id, `${where}\n${slip.text}`).toBe(slip.id);
            slip.id = beat.id;
        }
        if (!swaps) {
            const inDraft = lines.flatMap((line) => line.slips).filter((slip) => !slip.removed).map((slip) => slip.text);
            expect(now.map((beat) => beat.text).filter((words) => inDraft.includes(words)), where).toEqual(inDraft);
        }
        const values: Record<string, number | string | null> = {...START};
        for (const beat of now) for (const effect of wanted.find((slip) => slip.text === beat.text)!.effects) values[effect.slot] = "add" in effect ? Number(values[effect.slot]) + effect.add : effect.to;
        expect(valuesNow(), where).toEqual(values as ReturnType<typeof valuesNow>);
    }
    const valuesNow = (): Record<Slot, unknown> => ({
        陈屿存款: read(chen, "panel", "存款"), 星瑕存款: read(xia, "panel", "存款"), 陈屿样子: read(chen, "panel", "样子"), 星瑕样子: read(xia, "panel", "样子"), 陈屿生死: read(chen, "panel", "生死"),
        星瑕对陈屿: row(xia, "rel", "关系", chen)?.关系 ?? null, 陈屿对星瑕: row(chen, "rel", "关系", xia)?.关系 ?? null, 星瑕知情: row(xia, "know", "知情", secret)?.程度 ?? null,
    });
    /** 把一处变化写成模型的说法。 */
    function claim(effects: readonly Effect[]): object {
        const change = effects.flatMap((effect): object[] => {
            const who = effect.slot.startsWith("陈屿") ? "$陈屿" : "$林星瑕";
            if (effect.slot === "星瑕知情") return [];
            if (effect.slot === "星瑕对陈屿" || effect.slot === "陈屿对星瑕") return [{who, with: who === "$陈屿" ? "$林星瑕" : "$陈屿", relation: "to" in effect ? effect.to : ""}];
            return [{who, field: `panel.${effect.slot.slice(2)}`, ...("add" in effect ? {add: effect.add} : {to: effect.to})}];
        });
        const learn = effects.flatMap((effect) => (effect.slot === "星瑕知情" && "to" in effect ? [{who: "$林星瑕", what: "$陈屿就是当年的举报人", degree: effect.to}] : []));
        return {change, learn};
    }
    const slotOf = (patch: Patch): Slot => {
        const who = patch.at.entry === chen ? "陈屿" : "星瑕";
        return (patch.at.path.startsWith("know") ? "星瑕知情" : patch.at.path.startsWith("rel") ? (who === "陈屿" ? "陈屿对星瑕" : "星瑕对陈屿") : `${who}${patch.at.path.slice("panel.".length)}`) as Slot;
    };

    function author(slip = pick(slipsNow()), kinds: readonly ("words" | "drop" | "aside" | "sum" | "own")[] = ["words", "drop", "drop", "aside", "sum", "own"]): void {
        const beat = slip === undefined ? undefined : beats().find((item) => item.id === slip.id);
        if (slip === undefined || beat === undefined) return;
        const patches = beat.patches as readonly Patch[];
        const kind = pick(kinds);
        if (kind === "words") {
            slip.text = `作者改过的第${String(++authored)}条`;
            slip.frozen = true;
            write(composeSetBeatText(ctx(), beat.id, slip.text));
        } else if (kind === "drop" && patches.length > 0 && !loose.includes(slip)) {
            const patch = pick(patches);
            slip.without.add(slotOf(patch));
            slip.effects = slip.effects.filter((effect) => effect.slot !== slotOf(patch));
            write(composeDropPatch(ctx(), {chapter: "ch1", beat: beat.id, patch}));
        } else if (kind === "aside") {
            slip.removed = true;
            loose = loose.filter((other) => other !== slip);
            // 正好是它加出来的那一行，后面还有接着改的：作者在别处移出不归拆分管，这里照拆分自己的移出做。
            write(patches.some((patch) => patch.op === "listAdd") ? composeRemoveBeats(ctx(), {chapter: "ch1", beats: [beat.id]}) : composeSetAsideItem(ctx(), {chapter: "ch1", beatId: beat.id}));
        } else if (kind === "sum" && patches.some((patch) => patch.op === "add")) {
            const at = patches.findIndex((patch) => patch.op === "add");
            const more = Number(patches[at]!.value) + 7;
            write(composeSetBeatPatches(ctx(), beat.id, patches.map((patch, index) => (index === at ? {...patch, value: more} : patch))));
            slip.effects = slip.effects.map((effect) => (effect.slot === slotOf(patches[at]!) ? {slot: effect.slot, add: more} : effect));
            slip.frozen = true;
        } else if (kind === "own") {
            const words = `作者自己记的第${String(++authored)}条`;
            w.change(placed("ch1", 900 + authored), {kind: "plan", text: words, told: [outlineTold("ch1", 900 + authored)]});
            loose.push({id: null, text: words, effects: [], frozen: true, without: new Set(), removed: false});
        } else return;
        log.push(`作者 ${kind} ${slip.text}`);
        check("作者动过以后", loose);
    }

    if (merging) {
        // 一句拆成两条、作者改过其中一条、那句话又改得只剩一条，中间别的句子照样随便改。
        const line: Line = {fact: pick(TWO), wording: below(2), slips: [], merged: false};
        unused.splice(unused.indexOf(line.fact), 1);
        for (let step = 0; step < 3; step += 1) editDraft();
        lines.splice(below(lines.length + 1), 0, line);
        update();
        const slip = pick(line.slips);
        author(slip, slip.effects.length > 0 ? ["words", "sum"] : ["words"]);
        line.wording = 2;
        log.push(`并 -> ${text()}`);
        update();
        expect(line.merged).toBe(true);
    }
    for (let round = 0; round < ROUNDS; round += 1) {
        for (let step = 0; step <= below(3); step += 1) editDraft();
        if (lines.length === 0) continue;
        update();
        for (let step = 0; step < below(3); step += 1) author();
    }
}

test.each([...Array.from({length: SEEDS}, (_none, index) => index + 1), ...CAUGHT])("种子 %i：作者改过的不变，没动过的照新的说法，设定和直接拆新粗纲一样，不重复，也不会一直要更新", (seed) => run(seed), 60_000);

test.each(Array.from({length: SEEDS}, (_none, index) => index + 1))("种子 %i：作者改过两条里的一条、两条又并成一条，那笔钱只算一次", (seed) => run(seed, true), 60_000);
