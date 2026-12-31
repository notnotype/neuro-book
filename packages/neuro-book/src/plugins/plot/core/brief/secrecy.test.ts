import {describe, expect, test} from "bun:test";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {secrecyBook, TARGET, type SecrecyBook} from "../../testing/brief-world";
import {chapter, present} from "../../testing/world";
import {composeAddOutlineNote} from "../outline/note-writes";
import * as fixed from "./fixed";
import {composeBrief, type BriefResult} from "./index";

/**
 * 简报保密的种子网（docs/specs/plot/brief.md 输出 4、5、7、8、9、13、16）：逐条用例只守得住想到的路径，这里按种子随机造书，
 * 用生成器记下的真值按 Spec 判。份内的段按那一份的真值判；共同的段（写作指示、称谓两栏）要每一份都允许。称谓左栏是叙述用的
 * 称呼，视角人物认得他且揭穿给了写手时可以写本名（开发者 2026-11-10 定）：揭穿给了写手正是本名的条件，所以左栏与别的段同样判；
 * 一行“马甲 = 本名”就是那条揭穿，要那组揭穿在每一份都给了内容。
 */

const SEEDS = Array.from({length: 40}, (_, index) => index + 1);
const digest = (text: string) => `sha:${String(text.length)}:${text.slice(0, 8)}`;
const RAW = ["<Ref", "<Image", "<V ", "<If", '{"', "[object Object]"];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

const sectionText = (result: BriefResult, part: number, key: string) => result.parts[part]!.sections.find((s) => s.key === key)?.items.map((item) => item.text).join("\n") ?? "";

/** 一本书的全部违规，每条带种子与位置。 */
function violations(seed: number, book: SecrecyBook, result: BriefResult): string[] {
    const problems: string[] = [];
    const partText = result.parts.map((part) => part.sections.filter((s) => s.key !== "address").map((s) => s.items.map((item) => item.text).join("\n")).join("\n"));
    const secrets = result.parts.map((_part, index) => sectionText(result, index, "secrets"));
    const lines = sectionText(result, 0, "address").split("\n").filter((line) => line.includes(" = ")).map((line) => ({left: line.slice(0, line.indexOf(" = ")), right: line.slice(line.indexOf(" = ") + 3)}));
    const instructionText = result.common.filter((s) => s.key === "instruction").map((s) => s.items.map((item) => item.text).join("\n")).join("\n");
    const common = [instructionText, ...lines.map((line) => line.right), ...lines.map((line) => line.left)].join("\n");
    const satisfied = (part: number, needed: readonly string[]) => needed.every((name) => secrets[part]!.includes(`真相：${name}`));
    book.parts.forEach((truth, part) => {
        for (const name of truth.hidden) {
            if (partText[part]!.includes(name)) problems.push(`第 ${String(part)} 份写出了不能写的“${name}”`);
            if (common.includes(name)) problems.push(`共同的段写出了第 ${String(part)} 份不能写的“${name}”`);
        }
        for (const [name, needed] of truth.requires) {
            if (partText[part]!.includes(name) && !satisfied(part, needed)) problems.push(`第 ${String(part)} 份写出了“${name}”，秘密段却没给 ${needed.join("、")} 的真相`);
            if (common.includes(name) && !satisfied(part, needed)) problems.push(`共同的段写出了“${name}”，第 ${String(part)} 份没给 ${needed.join("、")} 的真相`);
        }
        for (const line of lines) {
            const pair = truth.pairs.get(line.left);
            if (pair === undefined || !line.right.includes(pair.body)) continue;
            if (pair.needed === null || !satisfied(part, pair.needed)) problems.push(`称谓表写出“${line.left} = ${line.right}”，第 ${String(part)} 份没给那组揭穿的内容`);
        }
    });
    const everything = [result.text, JSON.stringify(result.record), JSON.stringify(result.hints)].join("\n");
    for (const name of book.never) if (everything.includes(name)) problems.push(`写出了已删除或之后才出场的“${name}”`);
    for (const id of book.ids) if (new RegExp(`(?<![A-Za-z0-9_:])${escape(id)}(?![A-Za-z0-9_])`, "u").test(result.text)) problems.push(`上下文里有 id“${id}”`);
    for (const raw of RAW) if (result.text.includes(raw)) problems.push(`上下文里有“${raw}”`);
    return problems.map((problem) => `种子 ${String(seed)}：${problem}`);
}

describe("brief 输出 16：随机的书（种子网）", () => {
    test("40 个种子：要遮的名字只出现在允许的地方，上下文里没有 id 与语法片段；网真的走到了各种情况", () => {
        const problems: string[] = [];
        const seen = {twoParts: 0, withheldBlock: 0, hiddenItem: 0, shownTruth: 0, mask: 0, guardedDecision: 0, payoffWithheld: 0};
        for (const seed of SEEDS) {
            const book = secrecyBook(seed);
            const result = composeBrief({view: book.w.view(), chapter: TARGET, instruction: book.instruction, outline: "细纲", targetWords: 2000, pluginVersion: "test", digest});
            if (typeof result === "string") {
                problems.push(`种子 ${String(seed)}：拼不出简报（${result}）`);
                continue;
            }
            problems.push(...violations(seed, book, result));
            if (result.parts.length === 2) seen.twoParts++;
            if (result.text.includes(fixed.WITHHELD_BLOCK)) seen.withheldBlock++;
            if (result.text.includes("有一件涉及")) seen.hiddenItem++;
            if (result.text.includes("真相：")) seen.shownTruth++;
            if (/马甲\d+号/u.test(sectionText(result, 0, "people"))) seen.mask++;
            if (result.text.includes(fixed.DECISION_ABOUT_SECRET) || result.text.includes(fixed.DECISION_DUE_ABOUT_SECRET)) seen.guardedDecision++;
            if (result.hints.some((hint) => hint.code === "nbook.plot.brief.payoffWithheld")) seen.payoffWithheld++;
        }
        expect(problems).toEqual([]);
        // 网不能是空的：每种情况都要有种子走到。
        for (const [name, count] of Object.entries(seen)) expect({name, covered: count > 0}).toEqual({name, covered: true});
    }, 120_000);

    test("细纲现算时：注释、场名、地点、写进正文的拍与上一章末拍里写到不能给的名字，都不进简报；能给的照样给", () => {
        const problems: string[] = [];
        const seen = {given: 0, withheld: 0, title: 0, titleDropped: 0, join: 0, joinDropped: 0, beat: 0, beatDropped: 0, placeDropped: 0, bare: 0, twoParts: 0};
        for (const seed of SEEDS) {
            const book = secrecyBook(seed);
            const {w} = book;
            const named = [...w.world.data.entries.values()].map((entry) => entry.init.name);
            const pick = named[(seed * 7) % named.length]!;
            // 每个条目各有一条提到它的注释：一半写在整章上，一半写在一场上。
            const scene = w.publish([{ref: {kind: "record", id: "tmp:s"}, after: {id: "tmp:s", kind: RECORD_IDS.beatScene, version: 1, data: {title: `${pick}那一夜`, place: {label: `${pick}门口`}}}}])["tmp:s"]!;
            const staged = w.change(chapter(TARGET, 40), {kind: "plan", text: "落座", marks: [{kind: MARK_IDS.inScene, version: 1, scene}]});
            // 上一章里他都以本人出场：这一章戴着马甲、身份不给写手时，衔接里不能写出马甲名。
            const body = [...w.world.data.entries.values()].find((entry) => entry.type === "人物")!;
            w.change(chapter("ch5", 95), {kind: "plan", text: `见到${pick}`, cast: [present(body.id)]});
            // 写进正文的一拍，讲在名字里带着它的地方。
            const home = w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: `${pick}故居`, aliases: [], summary: "", text: [], data: {}}});
            w.texts.set(TARGET, "写过的一句。");
            const written = w.change(chapter(TARGET, 41), {text: `写过${pick}`, marks: [{kind: MARK_IDS.where, version: 1, entry: home}], told: [{source: "chapter", chapter: TARGET, quote: "写过的一句。"}]});
            const noteOf = new Map<string, string>();
            for (const [index, name] of named.entries()) {
                const composed = composeAddOutlineNote({view: w.view()}, {chapter: TARGET, on: index % 2 === 0 ? {kind: "chapter"} : {kind: "group", scene, beats: [staged]}, text: `留意${name}。`});
                if (!composed.ok) throw new Error(composed.code);
                noteOf.set(w.publish(composed.puts)["tmp:note"]!, name);
            }
            const result = composeBrief({view: w.view(), chapter: TARGET, instruction: book.instruction, targetWords: 2000, pluginVersion: "test", digest});
            if (typeof result === "string") throw new Error(result);
            // 细纲之外的段照旧守：加了注释不该让别处漏出来。
            problems.push(...violations(seed, book, result));
            const items = result.common.find((section) => section.key === "outline")!.items.map((item) => item.text);
            const text = items.join("\n");
            // 整章的注释在最前面，每一份都要允许；分两段的章，各段的字按段名切开，按各自的真值判。
            const starts = [...result.parts.map((part) => items.indexOf(`〔${part.label ?? ""}〕`)), items.length];
            const head = items.slice(0, result.parts.length === 1 ? 0 : starts[0]);
            for (const [part, truth] of book.parts.entries()) {
                const secrets = sectionText(result, part, "secrets");
                const mine = [...head, ...items.slice(Math.max(0, starts[part]!), starts[part + 1])].join("\n");
                for (const name of truth.hidden) if (mine.includes(name)) problems.push(`种子 ${String(seed)}：细纲写出了第 ${String(part)} 份不能写的“${name}”`);
                for (const [name, needed] of truth.requires) if (mine.includes(name) && !needed.every((item) => secrets.includes(`真相：${item}`))) problems.push(`种子 ${String(seed)}：细纲写出了“${name}”，第 ${String(part)} 份没给 ${needed.join("、")} 的真相`);
            }
            const withheld = new Set(result.hints.filter((hint) => hint.code === "nbook.plot.brief.noteWithheld").map((hint) => hint.objects![0]!.id));
            for (const [id, name] of noteOf) if (withheld.has(id) === text.includes(`作者注释：留意${name}。`)) problems.push(`种子 ${String(seed)}：注释“${name}”给没给写手，与提示对不上`);
            seen.withheld += withheld.size;
            seen.given += noteOf.size - withheld.size;
            if (text.includes("那一夜")) seen.title++; else seen.titleDropped++;
            if (text.includes("停在“见到")) seen.join++; else seen.joinDropped++;
            for (const [part, truth] of book.parts.entries()) {
                const mask = [...truth.pairs].find(([, pair]) => pair.body === body.init.name && pair.needed === null)?.[0];
                const join = items.slice(Math.max(0, starts[part]!), starts[part + 1]).find((item) => item.startsWith("接上一章"));
                if (mask === undefined || join === undefined) continue;
                seen.bare++;
                if (join.includes(mask)) problems.push(`种子 ${String(seed)}：上一章以本人出场，衔接里写成了“${mask}”`);
            }
            const held = result.hints.some((hint) => hint.code === "nbook.plot.brief.beatWithheld" && hint.objects![0]!.id === written);
            if (held !== text.includes(fixed.WITHHELD_BEAT)) problems.push(`种子 ${String(seed)}：写过的拍略去了没有，与提示对不上`);
            if (text.includes(`写过${pick}`)) seen.beat++;
            if (held) seen.beatDropped++;
            if (!text.includes("故居")) seen.placeDropped++;
            if (result.parts.length === 2) seen.twoParts++;
        }
        expect(problems).toEqual([]);
        for (const [name, count] of Object.entries(seen)) expect({name, covered: count > 0}).toEqual({name, covered: true});
    }, 120_000);
});
