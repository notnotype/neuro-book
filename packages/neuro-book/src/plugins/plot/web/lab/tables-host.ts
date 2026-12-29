/**
 * 「谁知道什么」（`SecretsPage`）与「待定与约束」（`DecisionsPage`）的 Lab 局部宿主：
 * 复用星瑕样本（`tables-sample.ts`），提供与真实 `CanonReads` / `PlotAuthorClient` 同形状的内存读取层与页头，
 * 使单行筛选、搜索、角色知情格浮层、计划揭示/挂接待定子层钻入、待定拍板/放弃/取代子层钻入都能在整页画布中直接交互。
 */
import {computed, defineComponent, h} from "vue";
import type {Component} from "vue";

import type {ChapterItem, Entry} from "@notnotype/nb-canon/schema";

import type {CanonReads, ExternalPage, ExternalPageFetch, PageHeadProps} from "nbook/plugins/canon/shared/reads";
import type {AuthorDecisionCounts, AuthorDecisionItem} from "nbook/plugins/plot/core/author/decisions";
import type {SecretRow, SecretSegment} from "nbook/plugins/plot/core/author/secrets";
import type {PlotAuthorClient} from "nbook/plugins/plot/web/author";

import {sampleReads} from "./beat-sample";
import {candidates, names, people, rows} from "./tables-sample";

export const SAMPLE_TABLE_CHAPTERS: readonly ChapterItem[] = [
    {id: "1", index: 1, title: "好哥哥真难当", lines: []},
    {id: "2", index: 2, title: "草莓蛋糕与打工", lines: []},
    {id: "3", index: 3, title: "雨夜的钟声", lines: []},
    {id: "4", index: 4, title: "双王归来前夕", lines: []},
];

/** 包含全部四段（含“只有读者知道”）的扩展秘密样本，用于窄屏“更多”溢出场景。 */
export const rowsWithReaderOnly: readonly SecretRow[] = [
    ...rows,
    {
        point: "k5",
        question: "停摆的怀表里藏着哪一年的车票？",
        secrecy: "secret",
        subject: "xia",
        people: {hui: {degree: "none", belief: null}, xia: {degree: "none", belief: null}, jin: {degree: "none", belief: null}},
        others: [],
        othersTotal: 0,
        reader: {degree: "knows", suspects: {chapter: "2", paragraph: 4}, knows: {chapter: "2", paragraph: 4}},
        reveals: [],
        decisions: [],
        guards: [],
    },
];

export const extendedNames = {
    ...names,
    k5: {name: "怀表夹层里的旧车票", type: "知识点"},
};

export const sampleDecisions: readonly AuthorDecisionItem[] = [
    {
        id: "d1",
        text: "什么时候让星瑾知道哥哥那几年是被软禁？",
        status: "pending",
        due: "3",
        overdue: true,
        scope: null,
        candidates: ["第 3 章雨夜摊牌", "第 4 章从彗口中意外得知"],
        groups: [],
        chosen: null,
        suggestion: {conclusion: "第 3 章先由魔偶露出破绽，第 4 章再正面说明", reason: "保留第三章情绪递进", by: "agent"},
        conclusion: null,
        reason: null,
        risks: null,
        constraints: [],
        supersededBy: null,
        quote: null,
        about: [{kind: "entry", id: "k3"}, {kind: "entry", id: "jin"}],
        marksCount: 0,
        guardPoints: ["k3"],
        hintsCount: 0,
    },
    {
        id: "d2",
        text: "彗的魔法契约代价在第一卷是否向读者明示？",
        status: "pending",
        due: "4",
        overdue: false,
        scope: null,
        candidates: ["只写每次施法后失去味觉", "直接借精灵之口说明契约条款"],
        groups: [
            {id: "g-subtle", label: "暗写代价", changes: ["c-taste-1", "c-taste-2"]},
            {id: "g-open", label: "正面点破", changes: ["c-contract"]},
        ],
        chosen: "g-subtle",
        suggestion: null,
        conclusion: null,
        reason: null,
        risks: null,
        constraints: [],
        supersededBy: null,
        quote: null,
        about: [{kind: "entry", id: "hui"}],
        marksCount: 0,
        guardPoints: [],
        hintsCount: 0,
    },
    {
        id: "d3",
        text: "父母重逢时以什么身份回到星城？",
        status: "decided",
        due: null,
        overdue: false,
        scope: null,
        candidates: [],
        groups: [],
        chosen: null,
        suggestion: null,
        conclusion: "双王微服归来，先不公开王室身份",
        reason: "避免在第二卷过早打破兄妹日常主线",
        risks: "需提前铺垫星城议会对双王失踪的公开说法",
        constraints: ["第 4 章前不出现王室仪仗", "星瑾在第三卷前不知双王真身"],
        supersededBy: null,
        quote: null,
        about: [{kind: "entry", id: "k4"}, {kind: "entry", id: "parents"}],
        marksCount: 1,
        guardPoints: ["k4"],
        hintsCount: 0,
    },
    {
        id: "d4",
        text: "是否在第 2 章插入前线回忆杀专章？",
        status: "dropped",
        due: "2",
        overdue: false,
        scope: null,
        candidates: [],
        groups: [],
        chosen: null,
        suggestion: null,
        conclusion: null,
        reason: "打断打工与蛋糕主线节奏，拆成零星对话带出",
        risks: null,
        constraints: [],
        supersededBy: null,
        quote: null,
        about: [{kind: "entry", id: "k2"}],
        marksCount: 0,
        guardPoints: [],
        hintsCount: 0,
    },
];

export function matchSecretSegment(row: SecretRow, segment: SecretSegment): boolean {
    if (segment === "all") return true;
    const anyCharacterKnows =
        Object.values(row.people).some((cell) => cell.degree === "knows") ||
        row.others.some((other) => other.degree === "knows");
    if (segment === "readerOnly") return row.reader.degree === "knows" && !anyCharacterKnows;
    if (segment === "readerUnaware") return row.reader.degree === "unaware";
    return row.reveals.length === 0 && row.decisions.length === 0;
}

export function countSecretSegments(list: readonly SecretRow[]): Readonly<Record<SecretSegment, number>> {
    return {
        all: list.length,
        readerOnly: list.filter((row) => matchSecretSegment(row, "readerOnly")).length,
        readerUnaware: list.filter((row) => matchSecretSegment(row, "readerUnaware")).length,
        noPlan: list.filter((row) => matchSecretSegment(row, "noPlan")).length,
    };
}

export function countDecisionSegments(list: readonly AuthorDecisionItem[]): AuthorDecisionCounts {
    const pending = list.filter((item) => item.status === "pending").length;
    const decided = list.filter((item) => item.status === "decided").length;
    const superseded = list.filter((item) => item.status === "superseded").length;
    const dropped = list.filter((item) => item.status === "dropped").length;
    return {pending, decided, superseded, dropped, closed: superseded + dropped, all: list.length};
}

function createSamplePageHead(english: boolean): Component<PageHeadProps> {
    return defineComponent({
        name: "LabSamplePageHead",
        props: {
            title: {type: String, required: true},
            position: {type: String, default: ""},
            planned: {type: Boolean, default: false},
            wide: {type: Boolean, default: false},
            fluid: {type: Boolean, default: false},
            bare: {type: Boolean, default: false},
        },
        setup(props, {slots}) {
            const viewing = () => (english ? "Viewing: End of Ch. 3" : "在看：第 3 章末尾");
            return () => {
                if (props.bare) {
                    return h("span", {class: "text-[length:var(--text-xs)] text-[var(--text-muted)]", "data-page-head-bare": ""}, viewing());
                }
                const col = props.fluid ? "" : props.wide ? "mx-auto max-w-[1100px]" : "mx-auto max-w-[760px]";
                return h("header", {class: "border-b border-[var(--divider)] bg-[var(--panel-surface)] px-8 pb-4 pt-3.5 max-[480px]:px-4", "data-page-head": ""}, [
                    h("div", {class: `${col} flex flex-wrap items-center justify-between gap-x-4 gap-y-2`}, [
                        h("h1", {class: "text-[length:var(--text-xl)] font-semibold text-[var(--text-main)]"}, props.title),
                        h("span", {class: "rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]"}, viewing()),
                    ]),
                    slots.toolbar === undefined ? null : h("div", {class: `${col} mt-3`, "data-page-head-toolbar": ""}, slots.toolbar()),
                ]);
            };
        },
    }) as unknown as Component<PageHeadProps>;
}

export function createTablesLabWorld(options: {
    readonly english: boolean;
    readonly secretRows?: readonly SecretRow[];
    readonly decisionRows?: readonly AuthorDecisionItem[];
}): {readonly reads: CanonReads; readonly client: PlotAuthorClient} {
    const secretList = options.secretRows ?? rows;
    const decisionList = options.decisionRows ?? sampleDecisions;
    const stamp = {version: 1, inputDigest: "lab", line: "main"} as const;

    const client: PlotAuthorClient = {
        call: async (method, rawInput) => {
            if (method === "secrets") {
                const seg = ((rawInput as {readonly segment?: SecretSegment} | undefined)?.segment ?? "all");
                const items = secretList.filter((row) => matchSecretSegment(row, seg));
                return {
                    ok: true,
                    value: {
                        ...stamp,
                        items,
                        counts: countSecretSegments(secretList),
                        candidates: candidates.map((item) => item.id),
                        main: people,
                        people,
                        names: extendedNames,
                    } as never,
                };
            }
            if (method === "decisions") {
                return {
                    ok: true,
                    value: {
                        ...stamp,
                        items: decisionList,
                        counts: countDecisionSegments(decisionList),
                        names: extendedNames,
                    } as never,
                };
            }
            return {ok: false, failure: {code: "read-only"}};
        },
        canonRead: async (method, rawInput) => {
            if (method === "findEntries") {
                const items = Object.entries(extendedNames).map(([id, item]) => ({id, name: item.name, kind: item.type}));
                return {ok: true, value: {...stamp, items} as never};
            }
            if (method === "object") {
                const ref = (rawInput as {readonly ref?: {readonly kind?: string; readonly id?: string}} | undefined)?.ref;
                const id = ref?.id ?? "xia";
                if (ref?.kind === "decision") {
                    const found = decisionList.find((d) => d.id === id);
                    return {ok: true, value: {...stamp, object: found ?? null} as never};
                }
                const entry: Partial<Entry> = {
                    id,
                    type: extendedNames[id as keyof typeof extendedNames]?.type ?? "人物",
                    parent: null,
                    folder: "",
                    order: 1,
                    init: {
                        name: extendedNames[id as keyof typeof extendedNames]?.name ?? id,
                        aliases: [],
                        summary: "",
                        text: [],
                        data: {
                            know: {
                                type: "nbook.plot.knowing",
                                version: 1,
                                enabled: true,
                                fields: {知情: [{id: "k3", 程度: "misbelieves", 他以为的: "哥哥那几年不想回家，也不想管她", 怎么知道: "inferred"}], 听过的说法: null},
                            },
                        },
                    },
                };
                return {ok: true, value: {...stamp, object: entry} as never};
            }
            if (method === "entry") {
                const id = (rawInput as {readonly id?: string} | undefined)?.id ?? "jin";
                const cellRows = secretList
                    .map((row) => {
                        const cell = row.people[id];
                        if (cell === undefined || cell.degree === "none") return null;
                        return {
                            id: row.point,
                            程度: cell.degree,
                            ...(cell.belief !== null ? {他以为的: cell.belief} : {}),
                            ...(cell.how !== undefined ? {怎么知道: cell.how} : {}),
                        };
                    })
                    .filter((item): item is NonNullable<typeof item> => item !== null);
                return {
                    ok: true,
                    value: {
                        ...stamp,
                        view: {namespaces: {know: {fields: {知情: {value: cellRows}}}}},
                    } as never,
                };
            }
            return {ok: false, failure: {code: "read-only"}};
        },
        beats: async () => ({ok: false, failure: {code: "read-only"}}),
    };

    const {reads} = sampleReads("online", null, {
        PageHead: createSamplePageHead(options.english),
        usePosition: () => computed(() => ({position: {kind: "chapter" as const, chapter: "3", edge: "end" as const}, line: "main"})),
        useRead: ((method: string) => {
            if (method === "chapters") {
                return computed(() => ({data: {...stamp, items: SAMPLE_TABLE_CHAPTERS}, error: null, loading: false, stale: false}));
            }
            return computed(() => ({data: undefined, error: null, loading: false, stale: false}));
        }) as CanonReads["useRead"],
        useExternalList: (<I, P extends ExternalPage<unknown>>(_method: string, input: () => I | null, fetch: ExternalPageFetch<I, P>) => {
            const state = computed(() => {
                const current = input();
                if (current === null) return null;
                return current;
            });
            // 同步以响应式计算映射内存样本，切换筛选段即刻更新，无闪烁。
            const resolved = computed(() => {
                const current = state.value;
                if (current === null) return null;
                const seg = ((current as {readonly segment?: SecretSegment}).segment ?? "all");
                if (_method === "secrets") {
                    const items = secretList.filter((row) => matchSecretSegment(row, seg));
                    const page = {
                        ...stamp,
                        items,
                        counts: countSecretSegments(secretList),
                        candidates: candidates.map((item) => item.id),
                        main: people,
                        people,
                        names: extendedNames,
                    } as unknown as P;
                    return {data: page, items: items as readonly unknown[], error: null, loading: false, stale: false, more: false, pages: [page]};
                }
                const page = {
                    ...stamp,
                    items: decisionList,
                    counts: countDecisionSegments(decisionList),
                    names: extendedNames,
                } as unknown as P;
                return {data: page, items: decisionList as readonly unknown[], error: null, loading: false, stale: false, more: false, pages: [page]};
            });
            void fetch;
            return {state: resolved, more: () => undefined};
        }) as CanonReads["useExternalList"],
    });

    return {reads, client};
}
