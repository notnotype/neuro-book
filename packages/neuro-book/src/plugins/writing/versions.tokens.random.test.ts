/**
 * 换版不丢作者的字，另一套随机测试（docs/specs/writing/pipeline.md 场景 18）。`versions.random.test.ts` 逐字记账、按账核对每一步该怎么答；
 * 这里只认一件事：作者每打一处都带一个独一无二的记号，提交以后哪个记号少了，就得是问过他、摆给他看过、也列成他写的了。两套各自造稿、各自
 * 动手脚，一套漏掉的情形另一套可能碰得到。
 *
 * `NB_TOKENS_SEED` 换起点，`NB_TOKENS_GAMES` 是跑几局。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {ReplacedSpan} from "./shared/contracts";
import {onChapter, versionScene} from "./testing/versions";

const FIRST = Number(process.env["NB_TOKENS_SEED"] ?? 7);
const GAMES = Number(process.env["NB_TOKENS_GAMES"] ?? 12);
const STEPS = 7;
const CHAPTER = "manuscripts.binder/00009-x.md";
const TOKEN = /⟪\d+⟫/gu;
/** 稿与作者都可能写出来的话。 */
const COMMON = ["雨下了一整夜。", "她没有回头。", "“你走吧。”他说。", "## 夜路", "- 一把旧钥匙", "- 半张车票", "> 信上只有一行字。", "{漢字|かんじ}写在页脚。", "灯忽然灭了，走廊里一点声音也没有。", "<!-- 稿里的批注 -->", "好。"];

let root = "";
beforeAll(async () => {
    root = await createTestTmpRoot("nbook-writing", "tokens");
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
}, 30_000);

const countOf = (token: string, text: string): number => text.split(token).length - 1;

/** 一局：写三版，之后每一步作者先动一次手，再点一次收下或换版。 */
async function play(seed: number): Promise<{readonly commits: number; readonly asked: number}> {
    let state = seed * 7919 + 11;
    const roll = (below: number): number => {
        state = (state * 48271) % 2147483647;
        return state % below;
    };
    let marks = 0;
    const mark = (): string => `⟪${String(++marks)}⟫`;
    const short = roll(5) === 0;
    const draftOf = (name: string): string => Array.from({length: short ? 1 + roll(2) : 2 + roll(4)}, (_, index) => {
        if (roll(3) === 0) return COMMON[roll(COMMON.length)]!;
        return short ? `版本${name}之${String(index)}。` : `版本${name}之${String(index)}：${"山河星月风云雨雪"[roll(8)]!}色漫过门槛，谁也没有开口。灯${name}${String(index)}还亮着。`;
    }).join("\n\n");

    const scene = await versionScene(join(root, String(seed)));
    const chapter = onChapter(scene, "9", CHAPTER);
    const tally = {commits: 0, asked: 0};
    try {
        await chapter.edit(roll(3) === 0 ? "" : `${mark()}原章甲：河水很浅。\n\n${roll(2) === 1 ? `${COMMON[roll(3)]!}\n\n` : ""}${mark()}原章乙：船还没来。\n`);
        const placement = roll(4) === 0 ? {placement: "replace" as const} : {};
        const first = await chapter.write(draftOf("甲"), placement);
        await chapter.commit(first);
        const beside = {...placement, alternativeOf: {run: first}};
        const runs = [first, await chapter.write(draftOf("乙"), beside), await chapter.write(draftOf(roll(2) === 1 ? "丙" : "甲"), roll(2) === 1 ? {} : beside)];
        const past = [await chapter.text()];

        for (let step = 0; step < STEPS; step += 1) {
            let lines = (await chapter.text()).split("\n").filter((line) => line !== "");
            /** 没有记号的行：多半是稿写的。 */
            const drafted = lines.flatMap((line, index) => (line.match(TOKEN) === null ? [index] : []));
            const any = (): number => drafted[roll(drafted.length)]!;
            const move = roll(14);
            const untouched = drafted.length === 0;
            if (move === 0) lines.splice(roll(lines.length + 1), 0, `${mark()}她把账本合上了。`);
            else if (move === 9 && past.length > 1) lines = past[past.length - 1 - roll(Math.min(4, past.length))]!.split("\n").filter((line) => line !== "");
            else if (move === 12) lines.splice(roll(lines.length + 1), 0, `- ${mark()}清单项`);
            else if (move === 4) {
                // 稿全删光，也许自己重写一句。
                for (const index of [...drafted].reverse()) lines.splice(index, 1);
                if (roll(2) === 1) lines.push(`${COMMON[roll(3)]!}${mark()}`);
            } else if (untouched) lines.push(`${mark()}又一段。`);
            else if (move === 1) lines[any()] += `${mark()}又添一句。`;
            else if (move === 2) {
                const index = any();
                lines[index] = `${mark()}先添一句。${lines[index]!}`;
            } else if (move === 3) lines.splice(roll(3) === 0 ? drafted[0]! : roll(2) === 1 ? drafted.at(-1)! : any(), 1);
            else if (move === 5 && drafted.length > 1) lines.splice(drafted[1]!, 0, `${mark()}插进来的一段。`);
            else if (move === 6) lines.splice(roll(lines.length + 1), 0, `${mark()}${lines[any()]!}`);
            else if (move === 7) {
                const index = any();
                if (index + 1 < lines.length) lines.splice(index, 2, `${lines[index]!}${mark()}${lines[index + 1]!}`);
            } else if (move === 8) {
                const index = any();
                const at = lines[index]!.search(/[，。：]/u);
                if (at > 0) lines.splice(index, 1, lines[index]!.slice(0, at + 1), `${mark()}${lines[index]!.slice(at + 1)}`);
            } else if (move === 10) {
                const index = any();
                const at = roll(lines[index]!.length);
                lines[index] = `${lines[index]!.slice(0, at)}${[`<!-- ${mark()}批注 -->`, `{字${mark()}|zì}`, mark()][roll(3)]!}${lines[index]!.slice(at + roll(3))}`;
            } else if (move === 11) lines.push(...drafted.map((index) => lines[index]!));
            await chapter.edit(lines.length === 0 ? "" : `${lines.join("\n\n")}\n`);

            const before = await chapter.text();
            past.push(before);
            const run = runs[roll(runs.length)]!;
            const mode = roll(3) === 0 ? "adopt" : "switch";
            const at = (said: string): string => `种子 ${String(seed)} 第 ${String(step)} 步（手脚 ${String(move)}，${mode}）：${said}\n${before}`;
            let shown: ReplacedSpan | null = null;
            let done = await chapter.commit(run, {mode});
            if (!done.ok && done.code === "draft-edited") {
                expect(await chapter.text(), at("还没点头就动了正文")).toBe(before);
                shown = done.span!;
                tally.asked += 1;
                done = await chapter.commit(run, {mode, confirmed: shown.fingerprint});
            } else if (!done.ok && done.code === "draft-missing" && roll(2) === 1) done = await chapter.commit(run, {mode: "append"});
            tally.commits += 1;

            const after = await chapter.text();
            if (!done.ok) expect(after, at(`${done.code}，却动了正文`)).toBe(before);
            for (const token of new Set(before.match(TOKEN) ?? [])) {
                if (countOf(token, after) >= countOf(token, before)) continue;
                expect(shown, at(`${token} 没问过就没了`)).not.toBeNull();
                expect(shown!.removed, at(`${token} 没摆给他看`)).toContain(token);
                expect(shown!.authored.some((words) => words.includes(token)), at(`${token} 没列成他写的`)).toBe(true);
            }
            if (shown !== null && done.ok) expect(after.startsWith(before.slice(0, before.indexOf(shown.removed))), at("点头删的那一段以外也动了")).toBe(true);
            past.push(after);
        }
    } finally {
        await scene.close();
    }
    return tally;
}

describe("换版不丢作者的字（作者的每一处都带记号，场景 18）", () => {
    const total = {commits: 0, asked: 0};
    for (let seed = FIRST; seed < FIRST + GAMES; seed += 1) {
        test(`种子 ${String(seed)}`, async () => {
            const {commits, asked} = await play(seed);
            total.commits += commits;
            total.asked += asked;
        }, 30_000);
    }
    test("真的问到过作者，不是一路都没碰上", () => {
        expect(total.commits).toBe(GAMES * STEPS);
        expect(total.asked).toBeGreaterThan(GAMES / 4);
    });
});
