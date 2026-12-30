/**
 * 因果网图与章节编排各场景共用的样本（docs/specs/plot/causal-net.md、chapter-arrange.md）：一本四章的短篇《雾港》，给的是世界服务
 * 会给的原始读取结果，产品自己的 `createPlotBeatsSharedStore` 照常读它、照常投影成拍；零件要的派生数据（卡片、泳道、全书轨）也由
 * 产品的模型函数从同一份样本算出来，不在这里手写第二份形状。
 *
 * 样本里特意有：写了与没写的拍、设想、没先后的拍、讲过两次的拍、补叙、日常拍、写了没下文的拍、一处时间和先后对不上、一条回溯的
 * 世界线与跨线的前因。Lab 没有世界可写，写入一律拒绝，界面上能看到拒绝的样子。
 */
import {computed, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {PluginRecord, StoryChange} from "@notnotype/nb-canon/schema";
import {calendarSummary, DEFAULT_FUZZY, GREGORIAN} from "@notnotype/nb-time";

import type {CanonFailure, CanonResult} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads, ExternalFetch, ReadState, WorldConnection} from "nbook/plugins/canon/shared/reads";
import type {PlotAuthorClient} from "nbook/plugins/plot/web/author";
import {createPlotBeatsSharedStore} from "nbook/plugins/plot/web/beats/shared-store";
import type {PlotBeatsSharedStore} from "nbook/plugins/plot/web/beats/shared-store";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {emptyCanvasPlacement} from "../../shared/beats";

/** 回溯出来的那条世界线。 */
export const REWIND_LINE = "line-rewind";

const PEOPLE: Readonly<Record<string, string>> = {shen: "沈砚", lu: "陆停", zhou: "老周", wu: "阿芜"};
const PLACES: Readonly<Record<string, string>> = {dock: "旧码头", tower: "钟楼", archive: "档案馆", attic: "阿芜家阁楼"};

export type Told = {
    readonly chapter: string;
    readonly order: number;
    readonly pov?: string;
    /** 写进正文的那一句；没有时是细纲。 */
    readonly quote?: string;
    readonly flashback?: boolean;
    readonly breakBefore?: boolean;
};

export type SampleBeat = {
    readonly id: string;
    readonly text: string;
    readonly description?: string;
    /** 先后键；没有是还没排先后。 */
    readonly at?: string;
    readonly line?: string;
    readonly scene?: string;
    /** 故事里第几天（第 1 天是 1934 年 11 月 3 日）。 */
    readonly day?: number;
    readonly when?: StoryChange["when"];
    readonly causes?: readonly (readonly [string, string?])[];
    readonly cast?: readonly string[];
    readonly labels?: readonly string[];
    readonly told?: readonly Told[];
    readonly flags?: readonly ("opening" | "ending" | "standalone" | "idea" | "booked")[];
};

const BEATS: readonly SampleBeat[] = [
    {
        id: "b-box", at: "a0", text: "两个孩子在堤上埋下一只铁盒", description: "十二年前的夏天。盒里是一张画错了潮位的潮汐图和半截红头绳。",
        when: [{kind: "date", year: 1922, month: "m8", approx: true, basis: {kind: "author"}, quote: "十二年前的夏天"}], cast: ["lu", "wu"], labels: ["l-old"], flags: ["booked"],
        told: [{chapter: "c3", order: 2, pov: "p-lu", quote: "那年夏天，他们把铁盒埋在第三根系船柱下面。", flashback: true, breakBefore: true}],
    },
    {
        id: "b-fog", at: "a1", text: "浓雾封港，渡轮晚了三个钟头", description: "汽笛每隔一刻钟响一次，像在问有没有人。", scene: "s-dock", day: 1, cast: ["shen", "zhou"], labels: ["l-case"], flags: ["opening", "booked"],
        told: [{chapter: "c1", order: 1, pov: "p-shen", quote: "雾从傍晚起就没有散过。"}],
    },
    {
        id: "b-case", at: "a2", text: "沈砚在舱底找到一只湿透的皮箱", scene: "s-dock", day: 1, causes: [["b-fog", "船靠不了岸，她先下了底舱"]], cast: ["shen"], labels: ["l-case"], flags: ["booked"],
        told: [{chapter: "c1", order: 2, pov: "p-shen", quote: "箱子很轻，轻得像里面只装了水。"}],
    },
    {
        id: "b-seal", at: "a3", text: "老周认出箱上的火漆", description: "火漆是档案馆旧章，十二年前就该销毁。", scene: "s-dock", day: 1, causes: [["b-case"], ["b-box", "火漆盖的就是那年的旧章"]], cast: ["shen", "zhou"], labels: ["l-case", "l-old"], flags: ["booked"],
        told: [{chapter: "c1", order: 3, pov: "p-shen", quote: "“这章早该烧了。”老周说。"}],
    },
    {id: "b-salt", at: "a4", text: "阿芜照旧在窗台上放一杯盐", day: 2, cast: ["wu"], flags: ["standalone"], told: [{chapter: "c2", order: 1, pov: "p-wu"}]},
    {
        id: "b-warn", at: "a5", text: "陆停劝沈砚别再查下去", scene: "s-tower", day: 2, causes: [["b-seal", "他也认得那枚火漆"]], cast: ["shen", "lu"], labels: ["l-old"], flags: ["booked"],
        told: [{chapter: "c2", order: 2, pov: "p-lu", quote: "“有些船，晚到总比到了好。”"}],
    },
    {
        id: "b-clock", at: "a6", text: "钟楼的钟停在三点零七分", scene: "s-tower", when: [{kind: "date", year: 1934, month: "m11", day: 4, hour: 3, minute: 7, basis: {kind: "author"}}], cast: ["shen", "lu"], labels: ["l-tide"], flags: ["booked"],
        told: [{chapter: "c2", order: 3, pov: "p-lu", quote: "钟没有敲第四下。"}],
    },
    {
        id: "b-chart", at: "a7", text: "沈砚在钟面背后找到一张潮汐图", scene: "s-tower", day: 2, causes: [["b-clock", "停下来的指针指着夹层"]], cast: ["shen"], labels: ["l-tide", "l-case"], flags: ["booked"],
        told: [{chapter: "c2", order: 4, pov: "p-shen", quote: "图上的潮位比今夜高出一尺。"}, {chapter: "c4", order: 1, pov: "p-shen"}],
    },
    {
        id: "b-fire", at: "a8", text: "档案馆深夜起火", scene: "s-fire", day: 4, causes: [["b-warn", "劝不住，就先烧掉证据"], ["b-chart"]], cast: ["zhou"], labels: ["l-case"], flags: ["booked"],
        told: [{chapter: "c3", order: 1, pov: "p-archive", quote: "火是从登记室烧起来的。"}],
    },
    {
        id: "b-pass", at: "a9", text: "巡警收走了沈砚的通行证", day: 4, causes: [["b-fire"]], cast: ["shen"], labels: ["l-case"], flags: ["booked"],
        told: [{chapter: "c3", order: 5, pov: "p-shen", quote: "从今天起，她出不了港了。"}],
    },
    {
        id: "b-ledger", at: "aA", text: "老周冲进火里抢出半本登记簿", scene: "s-fire", day: 4, causes: [["b-fire"]], cast: ["zhou", "shen"], labels: ["l-case"], flags: ["booked"],
        told: [{chapter: "c3", order: 3, pov: "p-archive", quote: "他怀里那本册子还冒着烟。"}],
    },
    {
        id: "b-name", at: "aB", text: "登记簿上独独少了陆停的名字", scene: "s-fire", day: 5, causes: [["b-ledger"]], cast: ["shen"], labels: ["l-case", "l-old"],
        told: [{chapter: "c3", order: 4, pov: "p-archive"}],
    },
    {id: "b-meet", at: "aC", text: "沈砚约陆停到旧码头见面", scene: "s-letter", day: 9, causes: [["b-name", "她只想听他自己说"]], cast: ["shen", "lu"], labels: ["l-old"], told: [{chapter: "c4", order: 2, pov: "p-shen"}]},
    {
        // 写成第 8 天，却排在第 9 天的后面：时间与先后对不上，检查里报一处。
        id: "b-confess", at: "aD", text: "陆停承认那封信是他藏的", description: "他把信折成很小的一块，十二年来一直放在怀表后盖里。", scene: "s-letter", day: 8, causes: [["b-meet"], ["b-box", "信里问的就是那只铁盒"]], cast: ["shen", "lu"], labels: ["l-old"],
        told: [{chapter: "c4", order: 3, pov: "p-lu"}],
    },
    {id: "b-date", at: "aE", text: "信里写着下一次停钟的日子", scene: "s-letter", causes: [["b-confess"]], cast: ["shen", "lu", "wu"], labels: ["l-tide"]},
    {id: "b-child", text: "阿芜就是当年走失的那个孩子", causes: [["b-box"]], cast: ["wu"], labels: ["l-old"], flags: ["idea"]},
    {id: "b-return", line: REWIND_LINE, at: "a8V", text: "沈砚赶在起火前推开档案馆的门", day: 3, causes: [["b-chart", "这一次她先算了潮位"]], cast: ["shen"], labels: ["l-tide"]},
    {id: "b-whole", line: REWIND_LINE, at: "a9V", text: "登记簿完好，陆停的名字在最后一页", day: 4, causes: [["b-return"], ["b-name", "上一次她记住了少的是谁"]], cast: ["shen", "lu"], labels: ["l-case"]},
];

const BY = {kind: "author"} as const;
const dateOfDay = (day: number): NonNullable<StoryChange["when"]>[number] => ({kind: "date", year: 1934, month: "m11", day: 2 + day, basis: {kind: "author"}});

export function toChange(beat: SampleBeat): StoryChange {
    const has = (flag: NonNullable<SampleBeat["flags"]>[number]): boolean => beat.flags?.includes(flag) === true;
    const when = beat.when ?? (beat.day === undefined ? undefined : [dateOfDay(beat.day)]);
    return {
        id: beat.id,
        text: beat.text,
        ...(beat.description === undefined ? {} : {description: beat.description}),
        ...(has("idea") ? {certainty: "idea" as const} : {}),
        ...(has("booked") ? {booked: true as const} : {}),
        ...(beat.at === undefined ? {} : {at: beat.at}),
        ...(beat.line === undefined ? {} : {line: beat.line}),
        told: (beat.told ?? []).map((told, index) => ({
            id: `${beat.id}-t${String(index + 1)}`,
            source: told.quote === undefined ? "outline" as const : "chapter" as const,
            chapter: told.chapter,
            order: told.order,
            ...(told.quote === undefined ? {} : {quote: told.quote}),
            marks: [
                ...(told.pov === undefined ? [] : [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: told.pov}]),
                ...(told.breakBefore === true ? [{kind: MARK_IDS.sceneBreak, version: 1, before: true}] : []),
            ],
        })),
        involves: [],
        patches: [],
        status: "active",
        by: BY,
        marks: [
            ...(beat.scene === undefined ? [] : [{kind: MARK_IDS.inScene, version: 1, scene: beat.scene}]),
            ...(beat.labels === undefined ? [] : [{kind: MARK_IDS.labels, version: 1, labels: [...beat.labels]}]),
            ...(has("opening") ? [{kind: MARK_IDS.opening, version: 1}] : []),
            ...(has("ending") ? [{kind: MARK_IDS.ending, version: 1}] : []),
        ],
        cast: (beat.cast ?? []).map((who) => ({who, role: "present" as const})),
        ...(when === undefined ? {} : {when}),
        causedBy: (beat.causes ?? []).map(([change, note]) => ({change, ...(note === undefined ? {} : {note})})),
        ...(has("standalone") ? {standalone: true} : {}),
    };
}

const record = (kind: string, id: string, data: PluginRecord["data"]): PluginRecord => ({id, kind, version: 1, data});

const RECORDS: Readonly<Record<string, readonly PluginRecord[]>> = {
    [RECORD_IDS.beatScene]: [
        record(RECORD_IDS.beatScene, "s-dock", {title: "码头接船", place: {entry: "dock"}}),
        record(RECORD_IDS.beatScene, "s-tower", {title: "钟楼夜谈", place: {entry: "tower"}}),
        record(RECORD_IDS.beatScene, "s-fire", {title: "档案馆起火", place: {entry: "archive"}}),
        record(RECORD_IDS.beatScene, "s-letter", {title: "没有寄出的信", place: {label: "旧码头的雨棚下"}}),
    ],
    [RECORD_IDS.perspective]: [
        record(RECORD_IDS.perspective, "p-shen", {name: "沈砚", color: "indigo", order: 1, link: {kind: "person", entry: "shen"}}),
        record(RECORD_IDS.perspective, "p-lu", {name: "陆停", color: "ochre", order: 2, link: {kind: "person", entry: "lu"}}),
        record(RECORD_IDS.perspective, "p-archive", {name: "档案馆", color: "teal", order: 3, link: {kind: "place", entry: "archive"}, start: "c3", retired: "c3"}),
        record(RECORD_IDS.perspective, "p-wu", {name: "阿芜", color: "rose", order: 4, link: {kind: "person", entry: "wu"}}),
    ],
    [RECORD_IDS.label]: [
        record(RECORD_IDS.label, "l-case", {name: "失踪案", color: "indigo", hidden: false}),
        record(RECORD_IDS.label, "l-old", {name: "旧情", color: "rose", hidden: false}),
        record(RECORD_IDS.label, "l-tide", {name: "潮汐图", color: "jade", hidden: false}),
    ],
};

const CHAPTERS = [["c1", "雾里的船"], ["c2", "停摆的钟"], ["c3", "少了一个名字"], ["c4", "没有寄出的信"]] as const;

/** `sample` 是整本；`empty` 是一本刚建好的空书；`failed` 读不到世界；`pending` 一直读不完；`stale` 读到一次以后就再也读不到。 */
export type BeatSampleKind = "sample" | "empty" | "failed" | "pending" | "stale";

const STAMP = {version: 1, textDigest: "lab", inputDigest: "lab"} as const;
const REFUSED: CanonFailure = {code: "external-failed", detail: "Lab 里没有世界可写"};
export const SAMPLE_CALENDAR_ANSWER = {
    kind: "calendar" as const,
    ...calendarSummary(GREGORIAN, DEFAULT_FUZZY),
    source: "builtin" as const,
    dayOne: {year: 1934, month: "m11", day: 3},
};

/** 世界服务的读取结果；只实现共享 store 与“本章剧情”会调的方法，别的一律拒绝。`extra` 补上别的页面要的读取。 */
export function sampleClient(kind: BeatSampleKind, extra: (changes: readonly StoryChange[], stamp: typeof STAMP) => Readonly<Record<string, (input: Record<string, unknown>) => unknown>> = () => ({})): PlotAuthorClient {
    const changes = kind === "empty" ? [] : BEATS.map(toChange);
    // 内容不同摘要就不同，同真实服务：图的排版缓存按它区分两份数据。
    const stamp = {...STAMP, inputDigest: `lab-${kind}`};
    const page = (items: readonly unknown[]) => ({...stamp, items});
    const quotes = new Map(BEATS.flatMap((beat) => (beat.told ?? []).map((told, index) => [`${beat.id}-t${String(index + 1)}` as string, told] as const)));
    const answers: Readonly<Record<string, (input: Record<string, unknown>) => unknown>> = {
        status: () => stamp,
        lines: () => ({
            ...stamp,
            lines: kind === "empty" ? [] : [{id: REWIND_LINE, name: "重来的那一晚", parent: MAIN_LINE, fork: "fork-rewind", type: "rollback", cut: "b-chart", trigger: "b-name", who: "shen", back: {min: 2, max: 2, unit: "day"}, carry: [], exists: true, unbuildable: null, built: true, resident: false}],
        }),
        chapters: () => ({
            ...page(kind === "empty" ? [] : CHAPTERS.map(([id, title], index) => ({id, index: index + 1, title, lines: []}))),
            groups: kind === "empty" ? [] : [
                {kind: "group", title: "涨潮", children: [{kind: "chapter", id: "c1"}, {kind: "chapter", id: "c2"}]},
                {kind: "group", title: "退潮", children: [{kind: "chapter", id: "c3"}, {kind: "chapter", id: "c4"}]},
            ],
        }),
        changes: () => page(changes.map((change) => ({change, written: change.told.some((telling) => telling.source === "chapter")}))),
        tellings: () => page(changes.flatMap((change) => change.told.map((telling) => ({
            telling,
            owner: {kind: "change", id: change.id},
            path: "told",
            located: telling.source === "chapter" ? {kind: "found", occurrence: {chapter: telling.chapter, paragraph: telling.order, offset: 0}, count: 1} : {kind: "elsewhere"},
            class: quotes.get(telling.id)?.flashback === true ? "flashback" : "main",
        })))),
        records: (input) => page((kind === "empty" ? [] : RECORDS[String(input.kind)] ?? []).map((item) => ({record: item}))),
        decisions: () => page([]),
        ledger: () => ({...page([]), names: {}}),
        secrets: () => ({...page([]), counts: {all: 0, readerOnly: 0, readerUnaware: 0, noPlan: 0}, candidates: [], main: [], people: [], names: {}}),
        entries: () => page([...Object.entries(PEOPLE).map(([id, name]) => ({id, name, kind: "人物", aliases: []})), ...Object.entries(PLACES).map(([id, name]) => ({id, name, kind: "地点", aliases: []}))]),
        time: () => ({...stamp, answer: SAMPLE_CALENDAR_ANSWER}),
        getPlacement: () => ({placement: kind === "empty" ? emptyCanvasPlacement() : {shape: 1, lines: {[MAIN_LINE]: {crossOrder: [], freePositions: {"b-child": {nearBeatId: "b-seal", dCol: 1, dy: 40}}}}}}),
        ...extra(changes, STAMP),
    };
    const asked = new Set<string>();
    const answer = (method: string, input: unknown): Promise<CanonResult<never>> => {
        if (kind === "pending") return new Promise(() => undefined);
        const call = `${method}:${JSON.stringify(input)}`;
        const again = asked.has(call);
        asked.add(call);
        if (kind === "failed" || (kind === "stale" && again)) return Promise.resolve({ok: false, failure: {code: "external-failed", detail: "世界服务还没启动"}});
        const read = answers[method];
        return Promise.resolve(read === undefined ? {ok: false, failure: REFUSED} : {ok: true, value: read((input ?? {}) as Record<string, unknown>) as never});
    };
    return {call: (method, input) => answer(method, input), canonRead: (method, input) => answer(method, input), beats: (method, input) => answer(method, input)};
}

export interface BeatSampleReads {
    readonly reads: CanonReads;
    readonly connection: Ref<WorldConnection>;
}

/** 共享 store 与两张页面用到的那几项读取状态；页面不经它读世界（读取走 `sampleClient`），别的方法由用到它的夹具经 `extra` 给，没给就报错。 */
export function sampleReads(connection: WorldConnection = "online", blocked: CanonReads["writeBlocked"]["value"] = null, extra: Partial<CanonReads> = {}): BeatSampleReads {
    const state = ref<WorldConnection>(connection);
    const line = shallowRef("");
    const provided: Partial<CanonReads> = {
        connection: state,
        version: computed(() => (state.value === "no-project" ? null : STAMP.version)),
        writeBlocked: computed(() => blocked),
        line,
        setLine: (next) => (line.value = next),
        lineOptions: computed(() => []),
        useRead: ((method: string, input: () => unknown) => {
            if (method === "time") {
                return computed(() =>
                    state.value === "no-project" || input() === null
                        ? null
                        : {data: {...STAMP, answer: SAMPLE_CALENDAR_ANSWER}, error: null, loading: false, stale: false},
                );
            }
            throw new Error(`剧情样本的读取层 useRead 没有 ${method}：场景用到了新的读取，到 beat-sample.ts 补上`);
        }) as CanonReads["useRead"],
        // 场景里世界不变：输入变了才再读，读到之前留着旧的，同真的读取层。
        useExternal: <I, T>(_method: string, input: () => I | null, fetch: ExternalFetch<I, T>) => {
            const read = shallowRef<ReadState<T>>({data: undefined, error: null, loading: true, stale: true});
            const wanted = computed(() => JSON.stringify(input()));
            watch(wanted, async (asked) => {
                const given = input();
                if (given === null) return;
                const result = await fetch(given);
                if (wanted.value !== asked) return;
                read.value = result.ok ? {data: result.value, error: null, loading: false, stale: false} : {data: read.value.data, error: result.failure, loading: false, stale: true};
            }, {immediate: true});
            return computed(() => (input() === null ? null : read.value));
        },
        retry: async () => undefined,
        write: async () => ({ok: false, failure: REFUSED}),
        ...extra,
    };
    const reads = new Proxy(provided as CanonReads, {
        get: (target, key) => {
            if (key in target || typeof key === "symbol" || key.startsWith("__v_")) return Reflect.get(target, key) as unknown;
            throw new Error(`剧情样本的读取层没有 ${key}：场景用到了新的读取，到 beat-sample.ts 补上`);
        },
    });
    return {reads, connection: state};
}

/** 接在样本上的共享 store；`dispose` 由使用它的夹具在卸载时调。 */
export function sampleBeatsStore(kind: BeatSampleKind = "sample", reads: CanonReads = sampleReads().reads, client: PlotAuthorClient = sampleClient(kind)): PlotBeatsSharedStore {
    return createPlotBeatsSharedStore(reads, client);
}
