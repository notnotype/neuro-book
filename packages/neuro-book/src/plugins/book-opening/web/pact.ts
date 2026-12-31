/**
 * 一本已有的书的开书契约（docs/specs/writing/book-opening.md 的“已有作品的契约”）。契约没有自己的存处：就是“一起开书”落盘时写进世界的那条
 * 底稿与几条规矩（`landing.ts`），在设定里改和在书籍信息里改是同一份。
 *
 * 底稿的主文字一行一项，前缀按落盘时的界面语言写（“主角与所求：”或“Hero:”）。书可能是在另一种语言下建的，所以两种前缀都认；写回时沿用
 * 那条底稿原来的语言。认不出的行是作者自己加的，读的时候略过、写的时候不碰。
 */

import {ref, shallowRef} from "@vue/reactivity";
import type {Ref, ShallowRef} from "@vue/reactivity";

import type {CanonClient, CanonInput, CanonMethod, CanonOutputs} from "nbook/plugins/canon/shared/contracts";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";

type LineId = "tone" | "hero" | "foe" | "stakes" | "cost";
interface PactWords {
    readonly notes: string;
    readonly notesKind: string;
    readonly ruleKind: string;
    readonly rule: string;
    readonly join: string;
    readonly lines: Readonly<Record<LineId, string>>;
}
const WORDS: Readonly<Record<"zh-CN" | "en-US", PactWords>> = {"zh-CN": zhCN.landing, "en-US": enUS.landing};
const ALL_WORDS = Object.values(WORDS);

const prefix = (words: PactWords, line: LineId): string => words.lines[line].replace("{{text}}", "").trimEnd();
const written = (words: PactWords, line: LineId, text: string): string => words.lines[line].replace("{{text}}", () => text);

/** 一块主文字是哪一项、写的什么；认不出为 null。 */
function readLine(source: string, line: LineId): string | null {
    for (const words of ALL_WORDS) if (source.startsWith(prefix(words, line))) return source.slice(prefix(words, line).length).trim();
    return null;
}

export interface PactRule {
    readonly id: string;
    readonly name: string;
    readonly text: string;
    readonly cost: string;
}
/** 底稿里能单独改的几项。 */
export interface PactFields {
    readonly premise: string;
    /** 题材与基调：第一个是题材，后面是基调关键词。 */
    readonly tone: readonly string[];
    readonly hero: string;
    readonly foe: string;
    readonly stakes: string;
}
export type PactField = keyof PactFields;
export interface Pact extends PactFields {
    readonly rules: readonly PactRule[];
}

/** `missing` 是还没立过；`failed` 是读不到世界。 */
export type PactState = {readonly kind: "loading"} | {readonly kind: "failed"} | {readonly kind: "missing"} | {readonly kind: "ready"; readonly pact: Pact};
/** 没存上的原因：`conflict` 是开始改之后别处改过同一处。 */
export type PactRefusal = "conflict" | "failed";

export interface PactModel {
    readonly state: Readonly<ShallowRef<PactState>>;
    readonly busy: Readonly<Ref<boolean>>;
    /** 开始读，并跟着世界的改动更新；开始过的再调没有作用。 */
    want(): void;
    /** 读失败之后再读一次。 */
    retry(): void;
    /** 立下契约：建一条底稿，一句话先取给的这句。已经有了就不再建。 */
    start(premise: string): Promise<PactRefusal | null>;
    /** `base` 是开始改时看到的值：存着的已经不是它，就不覆盖，回 `conflict`。 */
    save<F extends PactField>(field: F, value: PactFields[F], base: PactFields[F]): Promise<PactRefusal | null>;
    /** 刚在这个窗口里立下、还没人接着写：问一次就清掉，第一个问的（契约那一页）从一句话写起。 */
    takeFresh(): boolean;
    addRule(rule: Omit<PactRule, "id">): Promise<PactRefusal | null>;
    saveRule(rule: PactRule, base: PactRule): Promise<PactRefusal | null>;
    removeRule(base: PactRule): Promise<PactRefusal | null>;
    dispose(): void;
}

export interface PactModelOptions {
    /** 世界不在（没装世界引擎）时为 null。 */
    readonly canon: Pick<CanonClient, "call" | "subscribe"> | null;
    readonly locale: () => string;
    readonly requestId: () => string;
    /** 修订历史里这次改动的名字。 */
    readonly title: (action: "start" | "edit") => string;
    readonly report: (event: string, message: string) => void;
}

type EditInput = CanonInput<"editEntries">["input"];
type EditOp = EditInput["ops"][number];
type Blocks = NonNullable<CanonOutputs["textBlocks"]>;

/** 从世界里读到的一份：契约，加上写回去要用的块与读取戳。 */
interface Reading {
    readonly stamp: {readonly version: number; readonly input: string};
    readonly notes: {readonly id: string; readonly words: PactWords; readonly blocks: Blocks} | null;
    readonly ruleBlocks: ReadonlyMap<string, {readonly words: PactWords; readonly blocks: Blocks}>;
    readonly pact: Pact | null;
}

const PAGE = 200;
/** 读与写之间世界又动了时重来几次：别处的写入一次只有几毫秒，连着撞上三次就不再等。 */
const ATTEMPTS = 3;
const LINE_ORDER = ["tone", "hero", "foe", "stakes"] as const;

/** 一块主文字里不能有空行，空行会把它分成两段。 */
const oneBlock = (text: string): string => text.trim().replace(/\n\s*\n/gu, "\n");
/** 基调关键词用顿号、逗号隔开。 */
export const splitTone = (text: string): string[] => text.split(/[、,，]/u).map((part) => part.trim()).filter((part) => part !== "");
const same = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);

const lineIn = (blocks: Blocks, line: LineId): {readonly block: Blocks["blocks"][number]; readonly text: string} | null => {
    for (const block of blocks.blocks) {
        const text = readLine(block.source, line);
        if (text !== null) return {block, text};
    }
    return null;
};

export function createPactModel(options: PactModelOptions): PactModel {
    const {canon} = options;
    const state = shallowRef<PactState>({kind: "loading"});
    const busy = ref(false);
    let disposed = false;
    let fresh = false;
    let wanted = false;
    let release: (() => void) | null = null;

    async function must<M extends CanonMethod>(method: M, input: CanonInput<M>): Promise<CanonOutputs[M]> {
        if (canon === null) throw new Error("There is no world in this window");
        const result = await canon.call(method, input);
        if (!result.ok) throw new Error(`${method}: ${result.failure.code}`);
        return result.value;
    }

    async function read(): Promise<Reading> {
        const items: CanonOutputs["entries"]["items"][number][] = [];
        let cursor: string | undefined;
        let stamp = {version: 0, input: ""};
        do {
            const page = await must("entries", {kinds: ALL_WORDS.flatMap((words) => [words.notesKind, words.ruleKind]), limit: PAGE, ...(cursor === undefined ? {} : {cursor})});
            stamp = {version: page.version, input: page.inputDigest};
            items.push(...page.items);
            cursor = page.cursor;
        } while (cursor !== undefined);
        const withBlocks = await Promise.all(items.map(async (item) => ({item, blocks: await must("textBlocks", {id: item.id})})));

        // 种类是作者看得懂的普通词，别的条目也可能用；先认名字，改过名的再看里面有没有契约的行。
        const candidates = withBlocks.flatMap(({item, blocks}) => {
            const words = ALL_WORDS.find(({notesKind}) => notesKind === item.kind);
            return words === undefined || blocks === null ? [] : [{item, words, blocks}];
        });
        const notes = candidates.find(({item, words}) => item.name === words.notes)
            ?? candidates.find(({blocks}) => LINE_ORDER.some((line) => lineIn(blocks, line) !== null))
            ?? null;
        const ruleBlocks = new Map<string, {words: PactWords; blocks: Blocks}>();
        const rules = withBlocks.flatMap(({item, blocks}): PactRule[] => {
            const words = ALL_WORDS.find(({ruleKind}) => ruleKind === item.kind);
            if (words === undefined || blocks === null) return [];
            ruleBlocks.set(item.id, {words, blocks});
            return [{id: item.id, name: item.name, text: item.summary, cost: lineIn(blocks, "cost")?.text ?? ""}];
        });
        const line = (id: LineId): string => (notes === null ? "" : lineIn(notes.blocks, id)?.text ?? "");
        return {
            stamp,
            notes: notes === null ? null : {id: notes.item.id, words: notes.words, blocks: notes.blocks},
            ruleBlocks,
            pact: notes === null ? null : {premise: notes.item.summary, tone: splitTone(line("tone")), hero: line("hero"), foe: line("foe"), stakes: line("stakes"), rules},
        };
    }

    // 事件来得比读得快时只补读一次：正读着又来了，读完再读一遍。
    let reading: Promise<void> | null = null;
    let again = false;
    function refresh(): Promise<void> {
        if (reading !== null) {
            again = true;
            return reading;
        }
        const run = async (): Promise<void> => {
            do {
                again = false;
                try {
                    const {pact} = await read();
                    if (!disposed) state.value = pact === null ? {kind: "missing"} : {kind: "ready", pact};
                } catch (error) {
                    if (disposed) return;
                    options.report("book-opening.pact-not-read", error instanceof Error ? error.message : String(error));
                    // 读过一次的留着：连接断一下不该把眼前的契约抹掉。
                    if (state.value.kind === "loading") state.value = {kind: "failed"};
                }
            } while (again && !disposed);
        };
        reading = run().finally(() => {
            reading = null;
        });
        return reading;
    }

    /** 读一份最新的、算出要做的操作、写进去；读与写之间世界动过就重来。`plan` 返回空表示不用写。 */
    async function write(action: "start" | "edit", plan: (now: Reading) => readonly EditOp[] | PactRefusal): Promise<PactRefusal | null> {
        busy.value = true;
        try {
            for (let attempt = 1; ; attempt += 1) {
                const now = await read();
                const ops = plan(now);
                if (typeof ops === "string") {
                    await refresh();
                    return ops;
                }
                if (ops.length === 0) return null;
                if (canon === null) return "failed";
                const result = await canon.call("editEntries", {input: {
                    requestId: options.requestId(), by: {kind: "author"}, what: "edit", title: options.title(action), intent: "creative",
                    baseVersion: now.stamp.version, readStamp: now.stamp, ops: [...ops],
                }});
                if (result.ok) {
                    if (action === "start") fresh = true;
                    await refresh();
                    return null;
                }
                if (result.failure.code !== "stale-read" || attempt === ATTEMPTS) {
                    options.report("book-opening.pact-not-saved", JSON.stringify(result.failure));
                    return "failed";
                }
            }
        } catch (error) {
            options.report("book-opening.pact-not-saved", error instanceof Error ? error.message : String(error));
            return "failed";
        } finally {
            busy.value = false;
        }
    }

    /** 把一行写成 `text`：已有的改掉，没有的按契约的次序插进去，清空的去掉。 */
    function lineOps(entry: string, {words, blocks}: {readonly words: PactWords; readonly blocks: Blocks}, line: LineId, text: string): EditOp[] {
        const found = lineIn(blocks, line);
        const at = found === null ? null : {entry, path: `text[${found.block.id}]`};
        const next = oneBlock(text);
        if (next === "") {
            if (found === null || at === null) return [];
            // 剧情碰过的块删不掉，只能留一个空行头。
            return [found.block.fixed.length === 0 ? {op: "removeBlock", at} : {op: "set", at, value: prefix(words, line)}];
        }
        if (at !== null) return [{op: "set", at, value: written(words, line, next)}];
        const order = (LINE_ORDER as readonly LineId[]).indexOf(line);
        const before = LINE_ORDER.slice(0, Math.max(order, 0)).map((id) => lineIn(blocks, id)?.block.anchor).filter((anchor) => anchor !== undefined).at(-1);
        return [{op: "addBlock", entry, source: written(words, line, next), after: before ?? null}];
    }

    const words = (): PactWords => (options.locale() === "zh-CN" ? WORDS["zh-CN"] : WORDS["en-US"]);
    /** 规矩里有一格是空的也存得下：没有名字的给一个“规矩 N”。 */
    const ruleName = (rule: Omit<PactRule, "id">, spoken: PactWords, index: number): string => (rule.name.trim() === "" ? spoken.rule.replace("{{index}}", String(index)) : rule.name.trim());

    return {
        state,
        busy,
        want: () => {
            if (disposed || wanted) return;
            wanted = true;
            void refresh();
            if (canon === null) return;
            void canon.subscribe((event) => {
                if (event.kind === "changed" || event.kind === "resync") void refresh();
            }).then((result) => {
                if (!result.ok) options.report("book-opening.pact-not-followed", result.failure.code);
                else if (disposed) result.value.release();
                else release = () => result.value.release();
            });
        },
        retry: () => {
            state.value = {kind: "loading"};
            void refresh();
        },
        start: (premise) => write("start", ({pact}) => {
            if (pact !== null) return [];
            const spoken = words();
            const summary = oneBlock(premise);
            return [{op: "create", id: "tmp:pact", entry: {name: spoken.notes, kind: spoken.notesKind, ...(summary === "" ? {} : {summary})}}];
        }),
        save: (field, value, base) => write("edit", ({pact, notes}) => {
            if (pact === null || notes === null || !same(pact[field], base)) return "conflict";
            if (same(pact[field], value)) return [];
            if (field === "premise") return [{op: "set", at: {entry: notes.id, path: "entry.summary"}, value: oneBlock(value as string)}];
            return lineOps(notes.id, notes, field, Array.isArray(value) ? value.join(notes.words.join) : value as string);
        }),
        takeFresh: () => {
            const was = fresh;
            fresh = false;
            return was;
        },
        addRule: (rule) => write("edit", ({pact}) => {
            const spoken = words();
            const [text, cost] = [oneBlock(rule.text), oneBlock(rule.cost)];
            return [{op: "create", id: "tmp:rule", entry: {
                name: ruleName(rule, spoken, (pact?.rules.length ?? 0) + 1), kind: spoken.ruleKind,
                ...(text === "" ? {} : {summary: text}), ...(cost === "" ? {} : {text: [written(spoken, "cost", cost)]}),
            }}];
        }),
        saveRule: (rule, base) => write("edit", ({pact, ruleBlocks}) => {
            const index = pact?.rules.findIndex(({id}) => id === base.id) ?? -1;
            const now = pact?.rules[index];
            const stored = ruleBlocks.get(base.id);
            if (now === undefined || stored === undefined || !same(now, base)) return "conflict";
            const [name, text] = [ruleName(rule, stored.words, index + 1), oneBlock(rule.text)];
            return [
                ...(name === now.name ? [] : [{op: "set" as const, at: {entry: base.id, path: "entry.name"}, value: name}]),
                ...(text === now.text ? [] : [{op: "set" as const, at: {entry: base.id, path: "entry.summary"}, value: text}]),
                ...(oneBlock(rule.cost) === now.cost ? [] : lineOps(base.id, stored, "cost", rule.cost)),
            ];
        }),
        removeRule: (base) => write("edit", ({pact}) => {
            const now = pact?.rules.find(({id}) => id === base.id);
            if (now === undefined) return [];
            return same(now, base) ? [{op: "delete", entry: base.id}] : "conflict";
        }),
        dispose: () => {
            disposed = true;
            release?.();
            release = null;
        },
    };
}
