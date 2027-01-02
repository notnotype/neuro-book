/**
 * “剧情”分节的统计（docs/specs/plot/author-ui.md 输出 1）：什么时候读、口径、一张读不出来时别的照常、晚到的旧结果不盖新的，
 * 与每一行写什么。读取层与客户端是替身：这里测的是读的时机与失败，数从真实世界里算出来的那一段在 `plot-nav.dom.test.ts`。
 */

import {afterEach, describe, expect, it} from "bun:test";
import {computed, nextTick, ref} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import {PLOT_TEXT_NAMESPACE} from "../shared/text";
import {createAuditStats} from "./audit-stats";
import type {PlotAuthorClient} from "./author";
import {auditLine} from "./nav-items";
import type {AuditStats} from "./nav-items";
import {plotCatalogs} from "./text";

const text = boundText<typeof zhCN>(testTextPort("zh-CN", {[PLOT_TEXT_NAMESPACE]: plotCatalogs}), PLOT_TEXT_NAMESPACE);
const NOTHING: AuditStats = {timeline: null, ledger: null, secrets: null, decisions: null, goals: null};

const controllers: AbortController[] = [];
afterEach(() => {
    for (const controller of controllers.splice(0)) controller.abort();
});

type Answer = (input: {readonly cursor?: string}) => unknown;
const ok = (value: object) => ({ok: true, value: {version: 1, inputDigest: "d", line: "main", names: {}, ...value}});
const dated = {start: {state: "ok", anchored: true, lo: 1, hi: 2}};
const undated = {start: {state: "ok", anchored: false, lo: null, hi: null}};

function harness(answers: Partial<Record<"timeline" | "ledger" | "secrets" | "goals", Answer>> = {}, shown = true) {
    const connection = ref("online");
    const version = ref<number | null>(1);
    const visible = ref(shown);
    const counting = ref(true);
    const calls: string[] = [];
    const table: Record<string, Answer> = {
        timeline: () => ok({items: [dated, undated], problems: {items: [], statements: {}}}),
        ledger: () => ok({items: [], counts: {unpaid: 2, silent: 1, all: 3}}),
        secrets: () => ok({items: [], counts: {all: 4}}),
        goals: () => ok({items: [{holder: "a", goals: [{}, {}]}]}),
        ...answers,
    };
    const call = async (method: string, input: {readonly cursor?: string}): Promise<unknown> => {
        calls.push(method);
        return table[method]!(input);
    };
    const reads = {
        connection,
        version: computed(() => version.value),
        usePosition: () => computed(() => (connection.value === "no-project" ? null : {position: {kind: "latest"}, line: "main"})),
        // 待定的读取经读取层：这里只看它有没有被要求读（输入是不是 null）。
        useExternal: (_method: string, input: () => unknown) => computed(() => (input() === null ? null : {data: {counts: {pending: 3, decided: 1}, items: [{overdue: true}, {overdue: false}, {overdue: false}]}})),
    } as unknown as CanonReads;
    const controller = new AbortController();
    controllers.push(controller);
    const source = createAuditStats({reads, client: {call, canonRead: call} as unknown as PlotAuthorClient, counting: () => counting.value, visible: () => visible.value, signal: controller.signal});
    return {source, calls, connection, version, visible, counting};
}

describe("什么时候读", () => {
    it("看不见时四张表都不读，待定照样数；看见才读，世界没变时再看见不重读，变了才读", async () => {
        const hidden = harness({}, false);
        hidden.version.value = 2;
        await nextTick();
        expect(hidden.calls).toEqual([]);
        expect(hidden.source.pending.value).toBe(3);

        hidden.visible.value = true;
        await waitUntil("读出来", () => hidden.source.stats.value.ledger !== null && hidden.source.stats.value.goals !== null);
        expect(hidden.source.stats.value).toEqual({timeline: {nodes: 1, beats: 2, conflicts: 0}, ledger: {unpaid: 2, silent: 1, all: 3}, secrets: {all: 4, misbelieves: 0}, goals: {active: 2}, decisions: {pending: 3, overdue: 1, decided: 1}});
        const read = hidden.calls.length;
        hidden.visible.value = false;
        await nextTick();
        hidden.visible.value = true;
        await nextTick();
        expect(hidden.calls).toHaveLength(read);
        hidden.version.value = 3;
        await nextTick();
        expect(hidden.calls.length).toBeGreaterThan(read);
    });

    it("场景模式里不数待定；没有作品时什么都没有", async () => {
        const h = harness();
        await waitUntil("读出来", () => h.source.stats.value.ledger !== null);
        h.counting.value = false;
        expect(h.source.pending.value).toBeNull();
        h.counting.value = true;
        h.connection.value = "no-project";
        await nextTick();
        expect(h.source.stats.value).toEqual(NOTHING);
        expect(h.source.pending.value).toBeNull();
    });
});

describe("读不出来", () => {
    it("一张报错、一张调用途中断了：别的照常，下次看见时再读一次", async () => {
        let broken = true;
        const h = harness({
            ledger: () => (broken ? {ok: false, failure: {code: "world-busy"}} : ok({items: [], counts: {unpaid: 5, silent: 0, all: 5}})),
            goals: () => {
                if (broken) throw new Error("断了");
                return ok({items: []});
            },
        });
        await waitUntil("别的读出来", () => h.source.stats.value.secrets !== null);
        expect(h.source.stats.value).toMatchObject({ledger: null, goals: null, timeline: {nodes: 1}, secrets: {all: 4}});
        broken = false;
        h.visible.value = false;
        await nextTick();
        h.visible.value = true;
        await waitUntil("补上", () => h.source.stats.value.ledger?.unpaid === 5);
        expect(h.source.stats.value.goals).toEqual({active: 0});
    });

    it("晚到的旧结果不盖新的", async () => {
        const waiting: Array<(value: unknown) => void> = [];
        const h = harness({ledger: () => new Promise((resolve) => waiting.push(resolve))});
        await waitUntil("第一轮发出", () => waiting.length === 1);
        h.version.value = 2;
        await waitUntil("第二轮发出", () => waiting.length === 2);
        waiting[1]!(ok({items: [], counts: {unpaid: 9, silent: 0, all: 9}}));
        await waitUntil("新的到了", () => h.source.stats.value.ledger?.unpaid === 9);
        waiting[0]!(ok({items: [], counts: {unpaid: 1, silent: 0, all: 1}}));
        await nextTick();
        await nextTick();
        expect(h.source.stats.value.ledger?.unpaid).toBe(9);
    });

    it("秘密与目标不止一页：翻完再数", async () => {
        const wrong = {people: {a: {degree: "misbelieves"}, b: {degree: "knows"}}, others: [{person: "c", degree: "misbelieves"}]};
        const paged = (item: object, extra: object = {}): Answer => ({cursor}) => ok({items: [item], ...extra, ...(cursor === undefined ? {cursor: "next"} : {})});
        const h = harness({secrets: paged(wrong, {counts: {all: 2}}), goals: paged({holder: "a", goals: [{}]})});
        await waitUntil("读出来", () => h.source.stats.value.secrets !== null);
        expect(h.source.stats.value).toMatchObject({secrets: {all: 2, misbelieves: 4}, goals: {active: 2}});
    });
});

describe("每一行写什么", () => {
    const line = (stats: Partial<AuditStats>) => {
        const id = Object.keys(stats)[0] as keyof AuditStats;
        const {note, count, warning, countWarning} = auditLine(id, {...NOTHING, ...stats}, text);
        return [note, count, warning, countWarning];
    };

    it("时间轴：有落了格的报节点，一拍都没落格报待落格，没有拍时写说明；冲突用警告色但数还是普通色", () => {
        expect(line({timeline: {nodes: 36, beats: 39, conflicts: 0}})).toEqual(["36 节点", 36, false, false]);
        expect(line({timeline: {nodes: 0, beats: 39, conflicts: 0}})).toEqual(["39 条节拍待落格", 39, false, false]);
        expect(line({timeline: {nodes: 36, beats: 39, conflicts: 2}})).toEqual(["36 节点 · 2 处时间冲突", 36, true, false]);
        expect(line({timeline: {nodes: 0, beats: 0, conflicts: 0}})).toEqual(["按历法核对事件先后", null, false, false]);
    });

    it("待定超期：那一句与行尾的数都用警告色；都定了只写定了几条", () => {
        expect(line({decisions: {pending: 3, overdue: 1, decided: 0}})).toEqual(["3 条待定 · 1 条已超期", 3, true, true]);
        expect(line({decisions: {pending: 0, overdue: 0, decided: 2}})).toEqual(["2 条已拍板约束", null, false, false]);
    });

    it("伏笔、秘密、目标：有数写现状，全收了不写 0", () => {
        expect(line({ledger: {unpaid: 3, silent: 1, all: 5}})).toEqual(["3 条未回收 · 1 条久未提", 3, false, false]);
        expect(line({ledger: {unpaid: 0, silent: 0, all: 5}})).toEqual(["没有未回收的伏笔", null, false, false]);
        expect(line({secrets: {all: 4, misbelieves: 0}})).toEqual(["4 个秘密", 4, false, false]);
        expect(line({goals: {active: 2}})).toEqual(["2 项人物阶段目标", 2, false, false]);
    });

    it("新书一条都没有、与还没读到，写同一句说明，不出现 0", () => {
        const empty: AuditStats = {timeline: {nodes: 0, beats: 0, conflicts: 0}, ledger: {unpaid: 0, silent: 0, all: 0}, secrets: {all: 0, misbelieves: 0}, decisions: {pending: 0, overdue: 0, decided: 0}, goals: {active: 0}};
        for (const id of Object.keys(empty) as Array<keyof AuditStats>) {
            expect(auditLine(id, empty, text)).toEqual(auditLine(id, NOTHING, text));
            expect(auditLine(id, empty, text)).toMatchObject({count: null, warning: false});
            expect(auditLine(id, empty, text).note).not.toMatch(/\d/u);
        }
    });
});
