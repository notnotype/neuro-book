/**
 * 记账的随机测试（docs/specs/writing/record.md 输出 3 到 6）：打字、存盘、剪切再粘贴、换章、开关窗口、半截稿接着收、撤回正文、撤回记账、
 * 应用重启，任意穿插。该是什么样由这里另算：正文由一句句带编号的话组成，哪句写的是哪条节拍编的时候就知道，不看被测的那一套怎么认。
 */

import {expect, test} from "bun:test";
import {rm} from "node:fs/promises";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {streamed} from "nbook/plugins/workflow/testing/model";

import {Book, openApp, PROJECT} from "./testing/book";
import type {App} from "./testing/book";

const CHAPTERS = ["1", "2"] as const;
const BEATS = 4;
/** `NB_RECORD_SEED` 重放一局；`NB_RECORD_GAMES` 与 `NB_RECORD_FIRST` 换一批、多跑几局。 */
const GAMES = Number(process.env["NB_RECORD_GAMES"] ?? 24);
const FIRST = Number(process.env["NB_RECORD_FIRST"] ?? 1);
const STEPS = 22;

function generator(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let value = Math.imul(state ^ (state >>> 15), 1 | state);
        value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
        return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
    };
}

/** 一句话：写的是哪条节拍（没有就是闲笔），改过几次字。`copy` 分开同一条节拍先后写的几遍；`half` 是又写了一遍那一份、断在一半，
 * 写几回都是同样的字，算同一句；`twin` 是本来就和那一份像得只差一两个字的闲笔，不讲那条节拍。 */
interface Line {
    readonly beat: number | null;
    readonly copy: number;
    readonly edits: number;
    readonly half?: number;
    readonly twin?: Line;
}
/** 写到节拍的句子里都带着它的这一串字：模型靠它认。 */
const NAMES = ["甲乙丙丁戊己庚辛", "子丑寅卯辰巳午未", "乾坤震巽坎离艮兑", "金木水火土日月星"] as const;
/** 改几个字：中间添一处、换掉句末的标点、再换两个字。 */
const EDITS: readonly ((text: string) => string)[] = [
    (text) => `${text.slice(0, 12)}忽然${text.slice(12)}`,
    (text) => text.replace("。", "！"),
    (text) => `${text.slice(0, 16)}慢慢${text.slice(18)}`,
];
const WORDS = "风云雷电霜雪雾露江河湖海溪涧泉瀑松柏桃李杏梅兰菊门窗桥井灯船楼巷院塔檐廊帘席琴棋书画茶酒刀剑弓箭旗鼓钟铃灰尘沙石泥草叶花果枝根藤苔鹤雁燕雀鸦鹰狐狼虎豹鹿马牛羊";
/** 先后写的几遍各说各的：相差不多的两句本来就会被当成改过几个字的同一句。 */
function say({beat, copy, edits, half, twin}: Line): string {
    if (half !== undefined) return say({beat, copy: half, edits: 0}).slice(0, 16);
    // 名字里换一个字：模型不会拿它当那条节拍，光看字面却几乎一样。
    if (twin !== undefined) return EDITS.slice(0, edits).reduce((text, change) => change(text), `${say(twin).slice(0, 7)}另${say(twin).slice(8)}`);
    const next = generator(copy * 7919);
    const own = Array.from({length: 16}, () => WORDS[Math.floor(next() * WORDS.length)]!).join("");
    return EDITS.slice(0, edits).reduce((text, change) => change(text), `${beat === null ? "" : NAMES[beat]!}${own}。`);
}
const bodyOf = (lines: readonly Line[]): string => lines.map((line) => `${say(line)}\n`).join("\n");

/** 一条节拍该是什么样：对上的是哪一句；写到过、那一句没了时照样记着它；`refused` 是作者退掉的那几句。 */
interface Fate {
    line: Pick<Line, "beat" | "copy" | "half"> | null;
    readonly refused: Set<number>;
}
interface Match {
    readonly run: string;
    readonly chapter: string;
    readonly before: ReadonlyMap<number, Fate["line"]>;
    undone: boolean;
}

class Game {
    readonly book = new Book(CHAPTERS);
    readonly log: string[] = [];
    /** 编辑器里的字；`disk` 是存了盘的。 */
    readonly typed = new Map<string, readonly Line[]>(CHAPTERS.map((chapter) => [chapter, []]));
    readonly fates = new Map<string, Fate[]>(CHAPTERS.map((chapter) => [chapter, Array.from({length: BEATS}, () => ({line: null, refused: new Set<number>()}))]));
    readonly ids = new Map<string, readonly string[]>();
    readonly things = new Map<string, readonly string[]>();
    readonly matches: Match[] = [];
    readonly windows: (() => void)[] = [];
    app!: App;
    #copies = 0;
    /** 三种专挑的玩法各来过几回：一回都没来就等于没测。 */
    static readonly tried = {twin: 0, pause: 0, refusedEdit: 0};
    readonly #wrote = new Map<string, Line[]>(CHAPTERS.map((chapter) => [chapter, []]));

    constructor(private readonly root: string, private readonly next: () => number) {
        for (const chapter of CHAPTERS) {
            const boxes = Array.from({length: BEATS}, (_, beat) => this.book.plot.thing(`第${chapter}章的${NAMES[beat]!}`));
            this.things.set(chapter, boxes);
            this.ids.set(chapter, boxes.map((box, beat) => this.book.beat(chapter, `${NAMES[beat]!}了结`, beat + 1, {patches: [{op: "set", at: {entry: box, path: "character.状态"}, value: "了结"}]})));
        }
    }
    pick<T>(from: readonly T[]): T {
        return from[Math.floor(this.next() * from.length)]!;
    }
    chance(of: number): boolean {
        return this.next() < of;
    }

    async open(): Promise<void> {
        this.app = await openApp(this.book, this.root);
        // 模型照正文老实回话，偶尔掺一行重复的、一行正文里没有的，段号也说错。
        this.app.model.fallback = (request, ...rest) => {
            const prompt = JSON.stringify(request).replaceAll("\\n", "\n");
            const rows: object[] = [];
            const paragraphs = [...prompt.matchAll(/^\[(\d+)\] (.*)$/gmu)].map((found) => found[2]!);
            for (const [, code, text] of prompt.matchAll(/^(B\d+) (.*?)了结/gmu)) {
                const found = paragraphs.filter((paragraph) => paragraph.includes(text!));
                if (found.length === 0) rows.push({beat: code, written: false});
                for (const quote of found) rows.push({beat: code, at: 1 + Math.floor(this.next() * 3), quote});
                if (this.chance(0.2)) rows.unshift({beat: code, at: 1, quote: `${text!}从来没有发生过这样的事。`});
                if (found.length > 0 && this.chance(0.2)) rows.push(rows.at(-1)!);
            }
            return streamed([rows.map((row) => JSON.stringify(row)).join("\n")])(request, ...rest);
        };
        this.windows.push(this.app.recorder.open(PROJECT));
    }
    async restart(): Promise<void> {
        this.windows.splice(0);
        await this.app.close();
        await this.open();
    }

    save(chapter: string): void {
        this.book.write(chapter, bodyOf(this.typed.get(chapter)!));
    }
    #onDisk(chapter: string): readonly Line[] {
        return this.typed.get(chapter)!;
    }
    /** 正文停下以后：对上过的那一句在就是已写，不在就是没写到。 */
    expected(chapter: string): readonly boolean[] {
        const lines = this.#onDisk(chapter);
        return this.fates.get(chapter)!.map((fate) => fate.line !== null && lines.some((line) => line.beat === fate.line!.beat && (line.copy === fate.line!.copy || line.copy === fate.line!.half)));
    }
    actual(chapter: string): readonly boolean[] {
        const written = new Set(this.book.written());
        return this.ids.get(chapter)!.map((id) => written.has(id));
    }

    check(when: string): void {
        for (const chapter of CHAPTERS) {
            const written = this.expected(chapter);
            expect({when, chapter, written: this.actual(chapter)}).toEqual({when, chapter, written});
            // 设定变化跟着节拍走。
            expect({when, chapter, state: this.things.get(chapter)!.map((box) => this.book.fieldAt(chapter, box))}).toEqual({when, chapter, state: written.map((done) => (done ? "了结" : "原样"))});
            for (const [beat, id] of this.ids.get(chapter)!.entries()) {
                const {told, text, patches} = this.book.change(id);
                expect({when, id, told: told.length, order: told[0]!.order, text, patches: patches.length}).toEqual({when, id, told: 1, order: beat + 1, text: `${NAMES[beat]!}了结`, patches: 1});
                if (written[beat] === true) expect(this.book.body(chapter)).toContain(told[0]!.quote!);
            }
        }
    }

    /** 对一次：正文里有、还没写到的都该对上，取先写的那一句；作者退掉过的那几句只有他自己点了才再算。 */
    #matched(chapter: string, run: string, manual: boolean): void {
        const fates = this.fates.get(chapter)!;
        const now = this.expected(chapter);
        const before = new Map(fates.map((fate, beat) => [beat, fate.line]));
        for (const [beat, fate] of fates.entries()) {
            if (now[beat] === true) continue;
            const first = this.#onDisk(chapter).find((line) => line.beat === beat && (manual || !fate.refused.has(line.copy)));
            if (first === undefined) continue;
            fate.line = first;
            if (manual) fate.refused.clear();
        }
        this.matches.push({run, chapter, before, undone: false});
    }

    async step(): Promise<void> {
        const chapter = this.pick(CHAPTERS);
        const lines = this.typed.get(chapter)!;
        const roll = this.next();
        const say = (what: string): void => void this.log.push(`${chapter} ${what}`);
        if (roll < 0.25) return this.#accept(chapter);
        if (roll < 0.52) return this.#type(chapter, lines);
        if (roll < 0.6) {
            // 换章：没停下来就去改另一章，两章都要跟上。
            for (const other of CHAPTERS) await this.#type(other, this.typed.get(other)!, false);
            say("换着章改");
            await this.app.quiet();
            return;
        }
        if (roll < 0.7) return this.#undo();
        if (roll < 0.76) {
            say("作者点了对上正文");
            await this.app.quiet();
            const run = await this.app.match(chapter);
            expect(run.state).toBe("completed");
            this.#matched(chapter, run.run, true);
            return;
        }
        if (roll < 0.82) return this.#twin(chapter);
        if (roll < 0.88) return this.#pause(chapter);
        if (roll < 0.94) return this.#editRefused(chapter);
        if (roll < 0.97) {
            say("另开一个窗口");
            this.windows.push(this.app.recorder.open(PROJECT));
            if (this.windows.length > 2) this.windows.shift()!();
            await this.app.quiet();
            return;
        }
        say("重开应用");
        if (this.chance(0.5)) await this.#type(chapter, lines, false);
        await this.restart();
        await this.app.quiet();
    }

    async #accept(chapter: string): Promise<void> {
        await this.app.quiet();
        const cut = this.chance(0.4);
        const now = this.expected(chapter);
        const left = now.flatMap((done, beat) => (done ? [] : [beat])).filter(() => !cut || this.chance(0.6));
        const added = left.map((beat): Line => ({beat, copy: ++this.#copies, edits: 0}));
        // 写手把正文里删掉了的一句又写了一遍，停在一半。
        const again = left.flatMap((beat) => this.#wrote.get(chapter)!.filter((line) => line.beat === beat && !this.fates.get(chapter)![beat]!.refused.has(line.copy) && !this.typed.get(chapter)!.some((item) => item.copy === line.copy || item.half === line.copy)));
        if (cut && again.length > 0 && this.chance(0.6)) {
            const {beat, copy} = this.pick(again);
            added.splice(0, added.length, ...added.filter((line) => line.beat !== beat), {beat, copy: -copy, edits: 0, half: copy});
        }
        this.#wrote.get(chapter)!.push(...added.filter((line) => line.beat !== null && line.half === undefined));
        if (added.length === 0) added.push({beat: null, copy: ++this.#copies, edits: 0});
        this.log.push(`${chapter} 收下${cut ? "半截" : ""}：${added.map((line) => `${String(line.beat)}${line.half === undefined ? "" : "（又写了一半）"}`).join("、")}`);
        await this.#take(chapter, added, cut);
    }
    async #take(chapter: string, added: readonly Line[], cut: boolean): Promise<void> {
        this.typed.set(chapter, [...this.typed.get(chapter)!, ...added]);
        const {run, state} = await this.app.accept(chapter, added.map((line) => say(line)).join("\n"), cut);
        expect(state).toBe("completed");
        this.#matched(chapter, run, false);
    }

    /** 一阵打字：中间几次自动存盘，停下以前节拍与世界都不许动；停下以后才跟。 */
    async #type(chapter: string, lines: readonly Line[], stop = true): Promise<void> {
        // 换着章改时另一章已经停下来了，它该跟就跟：只看正打着字的这一章。
        const now = () => (stop ? {written: CHAPTERS.map((item) => this.actual(item)), version: this.book.revisions} : {written: this.actual(chapter)});
        const before = now();
        const goal = this.#rewrite(lines);
        const saves = 1 + Math.floor(this.next() * 4);
        for (let save = 1; save <= saves; save += 1) {
            // 路过的样子：整章剪掉了、只剩前半、多打了半句。
            const passing = this.pick([[], lines.slice(0, Math.floor(lines.length / 2)), lines]);
            this.typed.set(chapter, save === saves ? goal : passing);
            this.save(chapter);
            for (let turn = 0; turn < 3; turn += 1) {
                this.book.clock.advance(900);
                await new Promise((resolve) => setImmediate(resolve));
            }
            expect(now()).toEqual(before);
        }
        this.log.push(`${chapter} 打字：${goal.map((line) => `${String(line.beat)}${"'".repeat(line.edits)}`).join(" ") || "空"}`);
        if (stop) await this.app.quiet();
    }
    async #put(chapter: string, lines: readonly Line[] | string): Promise<void> {
        if (typeof lines === "string") this.book.write(chapter, lines);
        else {
            this.typed.set(chapter, lines);
            this.save(chapter);
        }
        await this.app.quiet();
    }

    /** 旁边本来就有一句几乎一样的，把记着的那句删掉；有时那一句同时也改了字。认成它就是记错了。 */
    async #twin(chapter: string): Promise<void> {
        const lines = this.typed.get(chapter)!;
        const mine = lines.filter((line) => line.beat !== null && line.half === undefined && this.fates.get(chapter)![line.beat]!.line?.copy === line.copy);
        if (mine.length === 0) return;
        const line = this.pick(mine);
        const twin: Line = {beat: null, copy: ++this.#copies, edits: 0, twin: line};
        this.log.push(`${chapter} 删掉 ${String(line.beat)}，像的那句还在`);
        Game.tried.twin += 1;
        await this.#put(chapter, this.chance(0.5) ? [twin, ...lines] : [...lines, twin]);
        this.check("旁边多了一句像的");
        const without = this.typed.get(chapter)!.filter((item) => item !== line);
        await this.#put(chapter, this.chance(0.3) ? without.map((item) => (item === twin ? {...twin, edits: 1} : item)) : without);
        this.check("删掉了记着的那句");
        // 剪贴回来的一字不差，照样认得。
        if (this.chance(0.5)) await this.#put(chapter, [...this.typed.get(chapter)!, line]);
        else await this.#put(chapter, this.typed.get(chapter)!.filter((item) => item.twin === undefined));
    }

    /** 改一句，改到一半停下来存过几次盘，再改完：和一口气改完一样。 */
    async #pause(chapter: string): Promise<void> {
        const lines = this.typed.get(chapter)!;
        const able = lines.filter((line) => line.beat !== null && line.half === undefined && line.edits < EDITS.length);
        if (able.length === 0) return;
        const line = this.pick(able);
        const [text, goal] = [say(line), say({...line, edits: line.edits + 1})];
        this.log.push(`${chapter} 改 ${String(line.beat)}，中途停下`);
        Game.tried.pause += 1;
        for (const cut of [text.slice(0, 4 + Math.floor(this.next() * 16)), this.chance(0.5) ? "" : goal.slice(0, 20)]) {
            await this.#put(chapter, lines.map((item) => (item === line ? cut : say(item))).join("\n\n"));
        }
        await this.#put(chapter, lines.map((item) => (item === line ? {...line, edits: line.edits + 1} : item)));
    }

    /** 作者退掉的那句改了几个字，再收下一稿无关的，模型又指着它：不许记回来。 */
    async #editRefused(chapter: string): Promise<void> {
        const lines = this.typed.get(chapter)!;
        const able = lines.filter((line) => line.beat !== null && line.half === undefined && line.edits < EDITS.length && this.fates.get(chapter)![line.beat]!.refused.has(line.copy));
        if (able.length === 0) return;
        const line = this.pick(able);
        Game.tried.refusedEdit += 1;
        this.log.push(`${chapter} 改退掉的 ${String(line.beat)}，再收下一段闲笔`);
        const next = lines.map((item) => (item === line ? {...line, edits: line.edits + 1} : item));
        this.typed.set(chapter, next);
        this.save(chapter);
        if (this.chance(0.5)) await this.app.quiet();
        await this.#take(chapter, [{beat: null, copy: ++this.#copies, edits: 0}], false);
    }

    #rewrite(lines: readonly Line[]): readonly Line[] {
        const idle = (): Line => ({beat: null, copy: ++this.#copies, edits: 0});
        const at = Math.floor(this.next() * Math.max(1, lines.length));
        const undone = this.#trash.pop();
        switch (Math.floor(this.next() * 6)) {
            case 0: return lines;
            case 1:
                this.#trash.push(lines);
                return lines.filter((_, index) => index !== at);
            case 2:
                this.#trash.push(lines);
                return [];
            case 3: return lines.map((line, index) => (index === at && line.edits < EDITS.length ? {...line, edits: line.edits + 1} : line));
            // Ctrl+Z：退回删之前的样子。
            case 4: return undone === undefined || undone.some((line) => lines.some((other) => other.copy === line.copy && other.edits !== line.edits)) || lines.some((line) => !undone.includes(line)) ? [idle(), ...lines] : undone;
            default: return [...lines.slice(at), ...lines.slice(0, at)];
        }
    }
    readonly #trash: (readonly Line[])[] = [];

    async #undo(): Promise<void> {
        await this.app.quiet();
        // 后面又对过的那几次一起退会牵到别的节拍，只退最近的一次。
        const match = this.matches.findLast((item) => !item.undone);
        if (match === undefined) return;
        this.log.push(`${match.chapter} 撤回记账`);
        const version = this.book.revisions;
        // 一次就全退了。
        expect(await this.app.recorder.undo(match.run)).toEqual({ok: true});
        expect(this.book.revisions - version).toBeLessThanOrEqual(1);
        match.undone = true;
        const fates = this.fates.get(match.chapter)!;
        for (const [beat, line] of match.before) {
            const fate = fates[beat]!;
            if (fate.line === line || (fate.line?.copy === line?.copy)) continue;
            fate.refused.add(fate.line!.copy);
            fate.line = line;
        }
        await this.app.quiet();
        if (this.chance(0.5)) {
            this.check("撤回以后");
            await this.#editRefused(match.chapter);
        }
    }
}

async function play(seed: number): Promise<void> {
    const root = await createTestTmpRoot("nbook-writing", "recorder-random");
    const game = new Game(root, generator(seed));
    await game.open();
    try {
        for (let step = 0; step < STEPS; step += 1) {
            await game.step();
            await game.app.quiet();
            game.check(`第 ${String(step)} 步`);
            expect(game.app.reports).toEqual([]);
        }
    } catch (error) {
        const world = CHAPTERS.flatMap((chapter) => [`第 ${chapter} 章：\n${game.book.body(chapter)}`, ...game.ids.get(chapter)!.map((id, beat) => JSON.stringify({beat, fate: game.fates.get(chapter)![beat]!.line, refused: [...game.fates.get(chapter)![beat]!.refused], told: game.book.change(id).told}))]);
        console.error(`NB_RECORD_SEED=${String(seed)}\n${game.log.join("\n")}\n${world.join("\n")}`);
        throw error;
    } finally {
        await game.app.close();
        await rm(root, {recursive: true, force: true});
    }
}

const only = process.env["NB_RECORD_SEED"];
test(`随便怎么写、撤、关了再开：节拍、设定变化与正文总是一致，${only === undefined ? `${String(GAMES)} 局` : `第 ${only} 局`}`, async () => {
    Object.assign(Game.tried, {twin: 0, pause: 0, refusedEdit: 0});
    for (const seed of only === undefined ? Array.from({length: GAMES}, (_, index) => FIRST + index) : [Number(only)]) await play(seed);
    if (only === undefined) for (const [what, times] of Object.entries(Game.tried)) expect({what, enough: times >= GAMES / 6}).toEqual({what, enough: true});
}, 300_000);
