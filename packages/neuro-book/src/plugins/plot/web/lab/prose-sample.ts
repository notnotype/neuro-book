/**
 * “稿子”页的样本：一份在内存里的 `ChapterDraft`，照真的那份的合同走——翻看、再写、停下、用、问一句、撤回都点得动，写的时候字一段段冒出来。
 * 几个场景从不同的起点开始；测试也用它，不另写替身。
 */

import {computed, shallowRef} from "vue";
import type {Ref} from "vue";

import type {ChapterDraft, ChapterDraftApplied, ChapterDraftAsking, ChapterDraftFailure, ChapterDraftState, ChapterDraftUsed, ChapterDraftVersion, ChapterMatched} from "nbook/plugins/inline-ai/shared/contracts";

const TEXTS = [
    "雨是从傍晚开始大起来的。星瑕赶到旧钟楼下的时候，二层的木窗透着一点手电的光，一晃，又一晃。\n\n他没有喊她的名字。滤镜已经撑了十一个小时，再多说一句话，都像是从自己身上往外抽线。\n\n箱盖掀开时，灰里躺着一本账。星瑾蹲在樟木箱前，雨衣还在往下滴水，她把手电咬在嘴里，一页一页往后翻。\n\n“三年前，东区。”她含混地念，“每个月十五号……哥，这是爸妈的字。”",
    "“你跟了我一路。”星瑾没有回头，手电的光停在箱底。\n\n星瑕站在楼梯口，鞋里全是水。他想说路过，话到嘴边，看见她手里那本账的封皮，又咽了回去。\n\n“三年前，东区。”她把那一页转过来，“每个月十五号。你说爸妈那时候没钱。”\n\n雨声一下子很近。他往柱子后面让了半步。",
    "钟楼的木梯少了两级，星瑕是扶着墙上去的。墙皮潮得能按出手印，二层飘着旧书和铁锈混在一起的味道。\n\n星瑾已经把樟木箱撬开了。她把账本摊在膝上，手指停在一行字旁边，很久没有动。\n\n“是妈的字。”她说。\n\n他站在原地，听见自己滤镜裂开一道细缝的声音。",
];
const ASKS = ["", "对话硬一点，星瑾别太快松口", "气氛压冷一点"];

/** 从哪个样子开始。 */
export type ProseSampleKind = "none" | "writing" | "polishing" | "cut" | "review" | "many" | "used" | "edited" | "whole" | "missing" | "fail-first" | "fail-keep" | "no-model" | "withheld";

export interface ProseSample {
    readonly draft: ChapterDraft;
    /** 稿纸此刻该画的字；正文里的那一版、没有稿时为 null。 */
    readonly paper: Readonly<Ref<string | null>>;
    readonly dispose: () => void;
}

const words = (text: string): number => [...text.replace(/\s+/gu, "")].length;
/** 写作插件说的那几句；样本自己带着，不引用写作插件的目录（`plot-text.ts` 登记它）。 */
export const PROSE_SAMPLE_NS = "sample.writing";
export const PROSE_SAMPLE_WORDS = {
    "zh-CN": {network: "连不上模型服务", busy: "请求太频繁，过一会儿再试", unbound: "还没有选好写作用的模型", matched: "对上 {{count}} 条节拍"},
    "en-US": {network: "Can’t reach the model service", busy: "Too many requests; try again shortly", unbound: "No writing model selected", matched: "Matched {{count}} beats"},
} as const;
const say = (key: keyof (typeof PROSE_SAMPLE_WORDS)["zh-CN"], params: Readonly<Record<string, string | number>> = {}) => ({kind: "text" as const, ns: PROSE_SAMPLE_NS, key, params});
const failure = (key: Parameters<typeof say>[0], settings: ChapterDraftFailure["settings"] = null, more: Partial<ChapterDraftFailure> = {}): ChapterDraftFailure => ({text: say(key), settings, copy: false, ...more});

/** `tick`：写出下一小截隔多久（毫秒）；为 0 时停在半路不动，截图用。 */
export function createProseSample(kind: ProseSampleKind, {tick = 60, now = () => Date.now()}: {readonly tick?: number; readonly now?: () => number} = {}): ProseSample {
    const texts = new Map<string, string>();
    const made = (version: number, more: Partial<ChapterDraftVersion> = {}): ChapterDraftVersion => {
        const text = TEXTS[(version - 1) % TEXTS.length]!;
        const run = `run-${String(version)}`;
        texts.set(run, text);
        return {
            run, version, opening: text.split("\n")[0]!, words: words(text), createdAt: now() - (20 - version) * 7 * 60_000,
            origin: ASKS[(version - 1) % ASKS.length] === "" ? {kind: "beats"} : {kind: "revise", version: version - 1}, request: ASKS[(version - 1) % ASKS.length]!, requestWithheld: false,
            cut: false, polished: version % 3 === 0, unchecked: false, used: false, active: false, edited: false, lands: null, ...more,
        };
    };
    const count = {none: 0, writing: 1, polishing: 1, cut: 1, review: 2, many: 8, used: 3, edited: 3, whole: 2, missing: 2, "fail-first": 0, "fail-keep": 2, "no-model": 0, withheld: 1}[kind];
    const inUse = ["used", "edited", "writing", "polishing", "missing"].includes(kind) ? 1 : 0;
    const versions = shallowRef<readonly ChapterDraftVersion[]>(Array.from({length: count}, (_, at) => made(at + 1, {
        ...(kind === "cut" ? {cut: true} : {}),
        ...(kind === "withheld" ? {request: "把星瑕是魔法少女的事点破", requestWithheld: true} : {}),
        ...(at + 1 === inUse ? {active: true, used: true, edited: kind === "edited"} : {}),
    })));
    const proseEmpty = shallowRef(inUse === 0 && kind !== "whole");
    const picked = shallowRef<string | null>(null);
    const undecided = shallowRef(["cut", "review", "many", "whole", "fail-keep", "withheld"].includes(kind));
    const live = shallowRef<{readonly run: string; readonly version: number; readonly request: string; readonly text: string; readonly phase: "writing" | "reviewing"} | null>(null);
    const failed = shallowRef<{readonly failure: ChapterDraftFailure; readonly request: string} | null>(
        kind === "fail-first" ? {failure: failure("network"), request: "对话硬一点，星瑾别太快松口"} : kind === "no-model" ? {failure: failure("unbound", "roles", {focus: "main", unbound: true}), request: ""} : kind === "fail-keep" ? {failure: failure("busy"), request: "把账本提前露出来"} : null);
    const asking = shallowRef<ChapterDraftAsking | null>(null);
    const applied = shallowRef<ChapterDraftApplied | null>(null);
    const matched = shallowRef<ChapterMatched | null>(null);

    const active = (): ChapterDraftVersion | undefined => versions.value.findLast((version) => version.active);
    const nextVersion = (): number => (versions.value.at(-1)?.version ?? 0) + 1;
    /** 各版此刻用了会怎么落，跟着哪一版在用变。 */
    const listed = computed(() => {
        const now = versions.value.findLast((version) => version.active);
        return versions.value.map((version): ChapterDraftVersion => ({...version, lands: version.active ? null : kind === "whole" ? {kind: "whole"} : now !== undefined ? {kind: "swap", version: now.version} : {kind: "append"}}));
    });
    const viewing = computed(() => (live.value !== null ? null : picked.value ?? (undecided.value ? versions.value.at(-1)?.run ?? null : versions.value.findLast((version) => version.active)?.run ?? null)));

    let timer: ReturnType<typeof setInterval> | undefined;
    const finish = (cut: boolean): void => {
        clearInterval(timer);
        const now = live.value;
        live.value = null;
        if (now === null || now.text === "") return;
        texts.set(now.run, now.text);
        versions.value = [...versions.value, {...made(now.version), opening: now.text.split("\n")[0]!, words: words(now.text), createdAt: Date.now(), request: now.request, origin: now.request === "" ? {kind: "beats"} : {kind: "revise", version: now.version - 1}, cut, polished: now.phase === "reviewing" && !cut}];
        texts.set(now.run, now.text);
        undecided.value = true;
    };
    const write = (request: string, from = ""): void => {
        clearInterval(timer);
        failed.value = null;
        asking.value = null;
        applied.value = null;
        picked.value = null;
        const version = nextVersion();
        const whole = TEXTS[(version - 1) % TEXTS.length]!;
        live.value = {run: `run-${String(version)}`, version, request, text: from, phase: "writing"};
        if (tick === 0) return;
        timer = setInterval(() => {
            const now = live.value;
            if (now === null) return;
            if (now.text.length >= whole.length) finish(false);
            else live.value = {...now, text: whole.slice(0, now.text.length + 4)};
        }, tick);
    };
    if (kind === "writing") write("对话硬一点", tick === 0 ? TEXTS[1]!.slice(0, 96) : "");
    if (kind === "polishing") live.value = {run: "run-2", version: 2, request: "对话硬一点", text: TEXTS[1]!, phase: "reviewing"};

    const land = (run: string): ChapterDraftUsed => {
        const before = {versions: versions.value, empty: proseEmpty.value, undecided: undecided.value};
        versions.value = versions.value.map((version) => ({...version, active: version.run === run, used: version.used || version.run === run, edited: false}));
        proseEmpty.value = false;
        undecided.value = false;
        picked.value = null;
        const version = versions.value.find((item) => item.run === run)?.version ?? 0;
        applied.value = {run, version, undoing: false, failure: null, undo: async () => {
            versions.value = before.versions;
            proseEmpty.value = before.empty;
            undecided.value = before.undecided;
            applied.value = null;
            matched.value = null;
        }};
        matched.value = {run: "match", text: say("matched", {count: 4}), stuck: false, undoing: false, undo: null};
        return {status: "used", run};
    };
    const use = async (run: string): Promise<ChapterDraftUsed> => {
        const now = active();
        if (kind === "whole" && !proseEmpty.value && now === undefined) asking.value = {kind: "edited", run, removed: TEXTS[0]!, authored: [], whole: true};
        else if (kind === "missing") asking.value = {kind: "missing", run};
        else if (now?.edited === true) asking.value = {kind: "edited", run, removed: TEXTS[0]!, authored: ["他没有喊她的名字，只是把伞收了，立在门边。", "灰里躺着一本账，封皮上有他认得的茶渍。"], whole: false};
        else return land(run);
        return {status: "asking"};
    };

    const state = computed((): ChapterDraftState | null => {
        const blank = {cut: false, unchecked: false, covers: null, joinsAfter: null, requestWithheld: false, busy: false, failure: null} as const;
        if (live.value !== null) return {...blank, id: live.value.run, phase: live.value.phase, text: live.value.text, request: live.value.request, version: live.value.version, requestWithheld: false};
        const shown = versions.value.find((version) => version.run === viewing.value);
        const missed = failed.value;
        if (missed !== null) return {...blank, id: "missed", phase: "ready", text: "", request: missed.request, version: nextVersion(), failure: missed.failure};
        if (shown === undefined || shown.active) return null;
        return {...blank, id: shown.run, phase: "ready", text: texts.get(shown.run) ?? "", cut: shown.cut, request: shown.request, requestWithheld: shown.requestWithheld, version: shown.version};
    });

    const draft: ChapterDraft = {
        state, versions: listed, touched: () => undefined, viewing, undecided, matched, asking, applied,
        prose: computed(() => ({empty: proseEmpty.value})),
        using: shallowRef(null),
        read: async (run) => texts.get(run) ?? null,
        view: (run) => {
            if (live.value !== null) return;
            picked.value = run;
            asking.value = null;
        },
        matching: () => null,
        match: async () => undefined,
        start: async ({instruction}) => write(instruction ?? ""),
        stop: async () => finish(true),
        again: async (instruction) => write(instruction === "" ? failed.value?.request ?? "" : instruction),
        use,
        answer: async (go) => {
            const asked = asking.value;
            asking.value = null;
            return asked === null || !go ? null : land(asked.run);
        },
        reject: async () => {
            undecided.value = false;
            picked.value = null;
        },
        dismiss: async () => void (failed.value = null),
        details: () => undefined,
    };
    return {
        draft,
        paper: computed(() => live.value?.text ?? texts.get(viewing.value ?? "") ?? null),
        dispose: () => clearInterval(timer),
    };
}
