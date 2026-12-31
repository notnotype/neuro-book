/**
 * 粗纲拆成节拍的测试场地：一份真实的世界，两个人物、一个地点、一个秘密与一个伏笔；模型的回话照它的格式写，核对与写入都走产品代码。
 * 只由测试用。
 */

import type {ComponentDeclaration} from "@notnotype/nb-canon";
import type {StoryChange} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../shared/declarations";
import type {SplitInput, SplitRefs, SplitResult} from "../shared/split";
import {chapterTellingsView} from "../core/beats/read";
import type {BeatComposeResult, BeatWriteContext} from "../core/beats/types";
import {checkAnswer} from "../core/split/answer";
import {readDraft} from "../core/split/clauses";
import {composeSplit} from "../core/split/compose";
import type {SplitReport} from "../core/split/compose";
import {splitPrompt} from "../core/split/material";
import {drafts, end, PlotWorld} from "./world";

const PANEL: ComponentDeclaration = {id: "test.panel", label: "数值", namespace: "panel", version: 1, fields: [
    {id: "存款", label: "存款", kind: "number"},
    {id: "好感", label: "好感", kind: "number"},
    {id: "生死", label: "生死", kind: "enum", options: ["活着", "已故"]},
    {id: "样子", label: "样子", kind: "enum", options: ["原身", "兔子"]},
    {id: "近况", label: "近况", kind: "text", precision: "semantic"},
]};
const PLACE: ComponentDeclaration = {id: "test.place", label: "地点", namespace: "place", version: 1, fields: []};
const REL = "nbook.canon.rel";
const CHAPTERS = ["ch1", "ch2", "ch3"];
export const SAVINGS = 41_800;

/** 模型写的一笔转账：两头都写。 */
export const pay = (from: string, to: string, sum: number): readonly object[] => [{who: from, field: "panel.存款", add: -sum}, {who: to, field: "panel.存款", add: sum}];

export interface SplitOptions {
    readonly chapter?: string;
    readonly without?: ReadonlySet<string>;
    /** 写入那一刻的粗纲；缺省同开拆时。 */
    readonly now?: string;
    readonly again?: boolean;
    /** 拆的途中作者做的事。 */
    readonly meanwhile?: () => void;
}

export function splitWorld() {
    const w = new PlotWorld(CHAPTERS, [PANEL, PLACE]);
    const person = (name: string, aliases: string[] = [], rows: unknown[] = []): string => {
        const base = drafts.person("x", name);
        return w.entry({...base, init: {...base.init, aliases, data: {...base.init.data, panel: {type: "test.panel", version: 1, enabled: true, fields: {存款: SAVINGS, 好感: 50, 生死: "活着", 样子: "兔子", 近况: null}}, rel: {type: REL, version: 1, enabled: true, fields: {关系: rows}}}}});
    };
    const chen = person("陈屿");
    const xia = person("林星瑕", ["星瑕"], [{id: chen, 关系: "同事", 备注: null, 态度: null, 起因: null, 称呼: null}]);
    const roof = w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: "天台", aliases: [], summary: "", text: [], data: {}}});
    const secret = w.point("陈屿就是当年的举报人", chen);
    const seed = w.foreshadow("那把旧钥匙");
    const ctx = (): BeatWriteContext => ({view: w.view(), chapters: CHAPTERS, by: {kind: "author"}, baseVersion: w.world.version});
    const write = (result: BeatComposeResult): Readonly<Record<string, string>> => {
        if (!result.ok) throw new Error(JSON.stringify(result));
        return result.puts.length > 0 ? w.publish(result.puts) : {};
    };
    const beats = (id = "ch1"): StoryChange[] => [...new Set(chapterTellingsView(w.view(), id).map((item) => item.changeId))].map((change) => w.view().object({kind: "change", id: change}) as StoryChange);
    const texts = (id = "ch1"): string[] => beats(id).map((beat) => beat.text);
    const read = (entry: string, namespace: string, field: string, at = "ch1"): unknown => {
        const found = w.view().entry(entry, end(at), "planned");
        return found === null || typeof found === "string" ? null : found.namespaces[namespace]!.fields[field]!.value;
    };
    /** 列表里以 `id` 为键的那一行。 */
    const row = (entry: string, namespace: string, field: string, id: string): Readonly<Record<string, unknown>> | null =>
        ((read(entry, namespace, field) ?? []) as readonly Readonly<Record<string, unknown>>[]).find((item) => item.id === id) ?? null;
    const quoteOf = (beat: StoryChange): string | null => {
        const mark = (beat.marks ?? []).find((item) => item.kind === MARK_IDS.fromDraft);
        return typeof mark?.quote === "string" ? mark.quote : null;
    };

    /** 每章看过、没拆出东西的几段，与窗口存进粗纲那一份里的一样。 */
    const passed = new Map<string, readonly string[]>();
    const remember = (chapter: string, text: string, more: readonly string[]): void => {
        const draft = readDraft(text);
        const still = new Set(draft.clauses.map((_clause, index) => draft.plain(index)));
        passed.set(chapter, [...new Set([...(passed.get(chapter) ?? []), ...more])].filter((words) => still.has(words)));
    };
    const inputOf = (chapter: string, text: string, again = false): SplitInput => ({chapter, line: "main", text, passed: [...(passed.get(chapter) ?? [])], again});
    /** 此刻点“更新节拍”会送去拆的几段；没有要拆的为空。 */
    const pending = (text: string, options: {readonly chapter?: string; readonly again?: boolean} = {}): readonly number[] => splitPrompt(w.view(), inputOf(options.chapter ?? "ch1", text, options.again))?.refs.sent ?? [];

    /** 模型给每处变化标明发生了没有：没写 `state` 的补成发生了；要看没标的，写 `state: null`。 */
    const marked = (line: object): object => Object.fromEntries(Object.entries(line).map(([key, value]) => [key, (key === "change" || key === "learn") && Array.isArray(value) ? value.map((item: object) => ({state: "done", ...item})) : value]));
    /** 模型回一遍：`lines` 里的 `$名字` 换成提示词里那个条目的代号，`@节拍文字@` 换成那条节拍的代号。 */
    const ask = (text: string, lines: readonly object[], options: {readonly chapter?: string; readonly again?: boolean; readonly passed?: string[]; readonly done?: boolean; readonly cut?: boolean} = {}): SplitResult & {readonly refs: SplitRefs; readonly readable: boolean} => {
        const input: SplitInput = {...inputOf(options.chapter ?? "ch1", text, options.again), ...(options.passed === undefined ? {} : {passed: options.passed})};
        const prompt = splitPrompt(w.view(), input);
        if (prompt === null) throw new Error(`nothing to split in: ${text}`);
        const code = (name: string): string => {
            const id = w.view().entries().find((entry) => entry.init.name === name)!.id;
            return `e${String(prompt.refs.entries.indexOf(id) + 1)}`;
        };
        const beatCode = (words: string): string => {
            const at = prompt.refs.beats.findIndex((id) => (w.view().object({kind: "change", id}) as StoryChange).text === words);
            if (at < 0) throw new Error(`the prompt does not list the beat: ${words}`);
            return `b${String(at + 1)}`;
        };
        const reply = [
            ...lines.map((line) => JSON.stringify(marked(line)).replace(/\$([\p{L}]+)/gu, (_all, name: string) => code(name)).replace(/@([^@"]+)@/gu, (_all, words: string) => beatCode(words))),
            ...(options.done === false ? [] : ['{"done":true}']),
        ].join("\n");
        return {chapter: input.chapter, line: "main", again: input.again, refs: prompt.refs, ...checkAnswer(w.view(), {...input, refs: prompt.refs, reply, cut: options.cut ?? false})};
    };
    const split = (text: string, lines: readonly object[], options: SplitOptions = {}) => {
        const chapter = options.chapter ?? "ch1";
        const result = ask(text, lines, {chapter, ...(options.again === undefined ? {} : {again: options.again})});
        options.meanwhile?.();
        const now = options.now ?? text;
        const composed = composeSplit(ctx(), {...result, text: now, without: options.without ?? new Set()});
        const ids = write(composed);
        const report: SplitReport = composed.report!;
        remember(chapter, now, [...result.passed, ...report.passed]);
        return {ids, report, result};
    };
    return {w, chen, xia, roof, secret, seed, ctx, write, beats, texts, read, row, quoteOf, ask, split, pending, passed};
}
